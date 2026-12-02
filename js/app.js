/* ==========================================================================
   app.js — Central Printing Facility Management System
   Vanilla JavaScript, no dependencies, fully offline.
   Sections:
     1. Constants & state        5. Stock deduction / restore
     2. Helpers                  6. Rendering (stats, stock, wings, register)
     3. Persistence (load/save)  7. Filters & search
     4. Job form & calculations  8. Export / print / backup / restore
                                 9. Roles, printers, settings, sample data
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------- 1. Constants & state ---------------- */
  var WINGS = ['Comsec & IT Wing', 'Tac Wing', 'Telecomm Wing', 'OA Wing', 'Other'];
  var PAPER_SIZES = ['A4', 'A3', 'Legal', 'Letter', 'Card/Photo', 'Large Format'];
  var DEFAULT_STOCK = {
    'A4':           { available: 5000, threshold: 500, reamSize: 500 },
    'A3':           { available: 1000, threshold: 200, reamSize: 250 },
    'Legal':        { available: 1000, threshold: 200, reamSize: 500 },
    'Letter':       { available: 1000, threshold: 200, reamSize: 500 },
    'Card/Photo':   { available: 500,  threshold: 100, reamSize: 100 },
    'Large Format': { available: 200,  threshold: 50,  reamSize: 50 }
  };
  var DEFAULT_PRINTERS = ['Heavy Photocopier 1', 'Heavy Photocopier 2', 'Color Laser', 'Plotter'];
  var DEFAULT_QUOTAS = { 'Comsec & IT Wing': 10000, 'Tac Wing': 8000, 'Telecomm Wing': 8000, 'OA Wing': 6000, 'Other': 4000 };
  var STATUSES = ['Pending', 'Printing', 'Completed', 'Rejected'];
  var ROLE_KEY = 'cpf:role';

  var state = {
    jobs: [],
    stock: {},          // paperSize -> {available, threshold, reamSize}
    printers: [],
    settings: { supervisorPin: '1234', quotas: {}, jobCounters: {} },
    role: 'Operator',
    filters: { preset: 'all', from: '', to: '', wing: '', status: '', search: '' },
    editingId: null,
    attachmentName: ''
  };

  /* ---------------- 2. Helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function el(id) { return $(id); }
  function num(v, fallback) { var n = parseInt(v, 10); return Number.isFinite(n) ? n : (fallback || 0); }
  function fmt(n) { return Number(n || 0).toLocaleString('en-US'); }
  function escapeHtml(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad3(n) { return String(n).padStart(3, '0'); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function toLocalInputValue(date) {
    var d = date instanceof Date ? date : new Date(date);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function formatDateTime(iso) {
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso || '';
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function formatDateShort(iso) {
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso || '';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function startOfDay(isoDate) { return new Date(isoDate + 'T00:00:00'); }
  function endOfDay(isoDate) { return new Date(isoDate + 'T23:59:59'); }

  function toast(message, type) {
    var wrap = $('toastWrap');
    var t = document.createElement('div');
    t.className = 'toast' + (type ? ' ' + type : '');
    t.textContent = message;
    wrap.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 4200);
  }
  function download(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* Business calculations — the single source of truth, used everywhere. */
  function calcImpressions(pagesPerCopy, copies) { return num(pagesPerCopy) * num(copies); }
  function calcSheets(impressions, sidesMode) {
    return sidesMode === 'Duplex' ? Math.ceil(impressions / 2) : impressions;
  }
  function wingLabel(job) {
    if (job.wing === 'Other') return job.otherWing ? 'Other — ' + job.otherWing : 'Other';
    return job.wing || 'Other';
  }
  function wingGroup(job) { return WINGS.indexOf(job.wing) !== -1 ? job.wing : 'Other'; }
  function nextJobId() {
    var year = new Date().getFullYear();
    var seq = (state.settings.jobCounters[String(year)] || 0) + 1;
    return 'PRT-' + year + '-' + pad3(seq);
  }
  function consumeJobId(year) {
    var key = String(year);
    state.settings.jobCounters[key] = (state.settings.jobCounters[key] || 0) + 1;
    return 'PRT-' + year + '-' + pad3(state.settings.jobCounters[key]);
  }

  /* ---------------- 3. Persistence ---------------- */
  function saveJobs() { return CPFDB.putAll('jobs', state.jobs); }
  function saveStock() {
    var rows = PAPER_SIZES.map(function (size) {
      var s = state.stock[size] || DEFAULT_STOCK[size];
      return { id: size, available: s.available, threshold: s.threshold, reamSize: s.reamSize };
    });
    return CPFDB.putAll('stock', rows);
  }
  function savePrinters() {
    return CPFDB.putAll('printers', state.printers.map(function (name, i) { return { id: 'printer-' + i, name: name }; }));
  }
  function saveSettings() {
    return CPFDB.put('meta', { id: 'settings', supervisorPin: state.settings.supervisorPin, quotas: state.settings.quotas, jobCounters: state.settings.jobCounters });
  }
  function saveAll() { return Promise.all([saveJobs(), saveStock(), savePrinters(), saveSettings()]); }

  function loadAll() {
    return CPFDB.ready().then(function () {
      return Promise.all([
        CPFDB.getAll('jobs'), CPFDB.getAll('stock'),
        CPFDB.getAll('printers'), CPFDB.get('meta', 'settings')
      ]);
    }).then(function (parts) {
      var jobs = parts[0] || [], stockRows = parts[1] || [], printerRows = parts[2] || [], settings = parts[3];
      state.jobs = jobs.sort(function (a, b) { return new Date(b.dateTime) - new Date(a.dateTime); });
      state.stock = {};
      PAPER_SIZES.forEach(function (size) {
        var row = stockRows.find(function (r) { return r.id === size; });
        state.stock[size] = row
          ? { available: Math.max(0, num(row.available, 0)), threshold: Math.max(0, num(row.threshold, 0)), reamSize: Math.max(1, num(row.reamSize, 500)) }
          : { available: DEFAULT_STOCK[size].available, threshold: DEFAULT_STOCK[size].threshold, reamSize: DEFAULT_STOCK[size].reamSize };
      });
      state.printers = printerRows.length ? printerRows.map(function (r) { return r.name; }) : DEFAULT_PRINTERS.slice();
      if (settings) {
        state.settings.supervisorPin = settings.supervisorPin || '1234';
        state.settings.quotas = Object.assign({}, DEFAULT_QUOTAS, settings.quotas || {});
        state.settings.jobCounters = settings.jobCounters || {};
      } else {
        state.settings.quotas = Object.assign({}, DEFAULT_QUOTAS);
        state.settings.jobCounters = {};
      }
      // Rebuild the counter from existing jobs so IDs never collide after a restore.
      state.jobs.forEach(function (job) {
        var m = /^PRT-(\d{4})-(\d+)$/.exec(job.id || '');
        if (m) {
          var y = m[1], n = parseInt(m[2], 10);
          if ((state.settings.jobCounters[y] || 0) < n) state.settings.jobCounters[y] = n;
        }
      });
      try { state.role = localStorage.getItem(ROLE_KEY) || 'Operator'; } catch (e) { state.role = 'Operator'; }
    });
  }

  /* ---------------- 4. Job form & live calculation ---------------- */
  function readForm() {
    var wing = $('wing').value;
    var colour = document.querySelector('input[name="colourMode"]:checked');
    var sides = document.querySelector('input[name="sidesMode"]:checked');
    return {
      dateTime: $('jobDate').value ? new Date($('jobDate').value).toISOString() : new Date().toISOString(),
      wing: wing,
      otherWing: wing === 'Other' ? $('otherWing').value.trim() : '',
      requestedBy: $('requestedBy').value.trim(),
      docTitle: $('docTitle').value.trim(),
      attachmentName: state.attachmentName || '',
      purpose: $('purpose').value,
      paperSize: $('paperSize').value,
      colourMode: colour ? colour.value : 'B/W',
      sidesMode: sides ? sides.value : 'Duplex',
      pagesPerCopy: num($('pagesPerCopy').value, 0),
      copies: num($('copies').value, 0),
      priority: $('priority').value,
      classification: $('classification').value,
      printer: $('printer').value,
      status: $('status').value,
      operatorName: $('operatorName').value.trim(),
      notes: $('notes').value.trim()
    };
  }

  function validateForm(data) {
    if (!data.dateTime) return 'Please choose a date and time.';
    if (!data.wing) return 'Please choose a Wing / Branch / Dept.';
    if (data.wing === 'Other' && !data.otherWing) return '“Other” is selected — please specify the wing / department name.';
    if (!data.requestedBy) return 'Please enter who requested the job (Rank / Designation & Name).';
    if (!data.docTitle) return 'Please enter the Document Title / File Name.';
    if (!data.purpose) return 'Please choose a Purpose.';
    if (!data.paperSize) return 'Please choose a Paper Size.';
    if (!(data.pagesPerCopy >= 1)) return 'Pages per Copy must be a positive whole number (1 or more).';
    if (!(data.copies >= 1)) return 'No. of Copies must be a positive whole number (1 or more).';
    if (!data.printer) return 'Please choose the Machine / Printer Used.';
    if (!data.operatorName) return 'Please enter the Operator Name.';
    return '';
  }

  function updateCalcPreview() {
    var pages = num($('pagesPerCopy').value, 0);
    var copies = num($('copies').value, 0);
    var sides = (document.querySelector('input[name="sidesMode"]:checked') || {}).value || 'Duplex';
    var impressions = calcImpressions(pages, copies);
    var sheets = calcSheets(impressions, sides);
    $('calcImpressions').textContent = fmt(impressions);
    $('calcSheets').textContent = fmt(sheets);
    $('calcSheetsNote').textContent = sides === 'Duplex' ? 'Duplex: ceil(impressions / 2)' : 'Single-sided: 1 sheet per impression';
    var paper = $('paperSize').value;
    $('calcPaper').textContent = paper;
    // 0 means exactly 0 — truly out of stock, never a blank, a dash or a default.
    var avail = state.stock[paper] ? Math.max(0, num(state.stock[paper].available, 0)) : 0;
    if (avail === 0) {
      $('calcStockNote').textContent = 'Stock available: 0 sheets — OUT OF STOCK, restock required before completing this job.';
    } else {
      $('calcStockNote').textContent = 'Stock available: ' + fmt(avail) + ' sheets' + (sheets > avail ? ' — not enough for this job' : '');
    }
    $('calcStockNote').style.color = sheets > avail ? '#fca5a5' : '';
  }

  function resetForm() {
    state.editingId = null;
    state.attachmentName = '';
    $('jobForm').reset();
    $('editingId').value = '';
    $('jobDate').value = toLocalInputValue(new Date());
    $('otherWingWrap').hidden = true;
    $('otherWing').value = '';
    $('attachment').value = '';
    $('attachmentName').textContent = 'No file chosen — only the file name is stored, for the audit trail.';
    $('formError').textContent = '';
    $('saveJobBtn').textContent = 'Save Job';
    $('cancelEditBtn').hidden = true;
    $('formTitle').textContent = 'Quick Job Entry';
    $('nextJobId').textContent = nextJobId();
    updateCalcPreview();
  }

  function fillForm(job) {
    state.editingId = job.id;
    state.attachmentName = job.attachmentName || '';
    $('editingId').value = job.id;
    $('jobDate').value = toLocalInputValue(job.dateTime);
    $('wing').value = job.wing;
    $('otherWingWrap').hidden = job.wing !== 'Other';
    $('otherWing').value = job.otherWing || '';
    $('requestedBy').value = job.requestedBy;
    $('operatorName').value = job.operatorName;
    $('docTitle').value = job.docTitle;
    $('attachment').value = '';
    $('attachmentName').textContent = job.attachmentName ? 'Attached: ' + job.attachmentName : 'No file chosen — only the file name is stored, for the audit trail.';
    $('purpose').value = job.purpose;
    $('paperSize').value = job.paperSize;
    var colour = document.querySelector('input[name="colourMode"][value="' + job.colourMode + '"]');
    if (colour) colour.checked = true;
    var sides = document.querySelector('input[name="sidesMode"][value="' + job.sidesMode + '"]');
    if (sides) sides.checked = true;
    $('pagesPerCopy').value = job.pagesPerCopy;
    $('copies').value = job.copies;
    $('priority').value = job.priority;
    $('classification').value = job.classification;
    $('printer').value = job.printer;
    $('status').value = job.status;
    $('notes').value = job.notes || '';
    $('saveJobBtn').textContent = 'Update Job ' + job.id;
    $('cancelEditBtn').hidden = false;
    $('formTitle').textContent = 'Edit Job ' + job.id;
    $('nextJobId').textContent = job.id;
    updateCalcPreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    $('requestedBy').focus();
  }

  /* ---------------- 5. Stock deduction / restore ----------------
     Rule: stock moves only for Completed jobs, and only once per job.
     job.stockDeducted (bool) + job.sheetsDeducted (number) are the ledger.
     - New Completed job: deduct its sheets (blocked if not enough stock).
     - Completed job edited: deduct/return only the difference.
     - Completed -> any other status: return the deducted sheets.
     - Any other status -> Completed: deduct.
     - Deleting a Completed job: return its sheets. */
  function reconcileStock(job, oldJob) {
    // Snapshot first: if any check below fails, stock is restored exactly —
    // a failed save must never change stock in memory, even by 1 sheet.
    var snapshot = {};
    PAPER_SIZES.forEach(function (size) { snapshot[size] = state.stock[size] ? state.stock[size].available : 0; });
    function restoreSnapshot() { PAPER_SIZES.forEach(function (size) { if (state.stock[size]) state.stock[size].available = snapshot[size]; }); }
    function fail(error) { restoreSnapshot(); return { ok: false, error: error }; }
    var newSheets = calcSheets(calcImpressions(job.pagesPerCopy, job.copies), job.sidesMode);
    var wasDeducted = !!(oldJob && oldJob.stockDeducted);
    var oldSheets = wasDeducted ? num(oldJob.sheetsDeducted, 0) : 0;
    var shouldDeduct = job.status === 'Completed';
    var stock = state.stock[job.paperSize];
    if (!stock) return fail('Unknown paper size: ' + job.paperSize);
    // Paper size changed on a job that had already deducted stock: return the
    // old deduction to the old size first, then deduct from the new size.
    if (wasDeducted && oldJob && oldJob.paperSize !== job.paperSize) {
      var oldStock = state.stock[oldJob.paperSize];
      if (oldStock) oldStock.available += oldSheets;
      wasDeducted = false; oldSheets = 0;
    }
    if (wasDeducted && !shouldDeduct) {
      stock.available += oldSheets;
      job.stockDeducted = false; job.sheetsDeducted = 0;
      return { ok: true };
    }
    if (!wasDeducted && shouldDeduct) {
      if (stock.available === 0) {
        return fail('OUT OF STOCK: ' + job.paperSize + ' has 0 sheets available. Restock it first, or save this job as Pending — it cannot be Completed with 0 sheets.');
      }
      if (stock.available < newSheets) {
        return fail('Not enough ' + job.paperSize + ' stock: need ' + fmt(newSheets) + ' sheets, only ' + fmt(stock.available) + ' available. Restock first, or save as Pending.');
      }
      stock.available = Math.max(0, stock.available - newSheets);
      job.stockDeducted = true; job.sheetsDeducted = newSheets;
      return { ok: true };
    }
    if (wasDeducted && shouldDeduct) {
      var diff = newSheets - oldSheets;
      if (diff > 0 && stock.available < diff) {
        return fail('Not enough ' + job.paperSize + ' stock for the edited job: need ' + fmt(diff) + ' more sheets, only ' + fmt(stock.available) + ' available.');
      }
      stock.available = Math.max(0, stock.available - diff);
      job.stockDeducted = true; job.sheetsDeducted = newSheets;
      return { ok: true };
    }
    job.stockDeducted = false; job.sheetsDeducted = 0;
    return { ok: true };
  }

  function saveJobFromForm(event) {
    if (event) event.preventDefault();
    var data = readForm();
    var error = validateForm(data);
    if (error) { $('formError').textContent = error; return; }
    $('formError').textContent = '';
    data.totalImpressions = calcImpressions(data.pagesPerCopy, data.copies);
    data.sheetsUsed = calcSheets(data.totalImpressions, data.sidesMode);

    if (state.editingId) {
      var idx = state.jobs.findIndex(function (j) { return j.id === state.editingId; });
      if (idx === -1) { toast('That job no longer exists.', 'error'); resetForm(); return; }
      var oldJob = Object.assign({}, state.jobs[idx]);
      var updated = Object.assign({}, oldJob, data);
      var res = reconcileStock(updated, oldJob);
      if (!res.ok) { $('formError').textContent = res.error; toast(res.error, 'error'); return; }
      state.jobs[idx] = updated;
      saveAll().then(function () {
        toast('Job ' + updated.id + ' updated.', 'success');
        resetForm(); renderAll();
      });
      return;
    }

    var year = new Date(data.dateTime).getFullYear();
    var job = Object.assign({ id: consumeJobId(year), createdAt: new Date().toISOString(), stockDeducted: false, sheetsDeducted: 0 }, data);
    var res2 = reconcileStock(job, null);
    if (!res2.ok) {
      // The ID was consumed above; roll the counter back so IDs stay clean.
      state.settings.jobCounters[String(year)] -= 1;
      $('formError').textContent = res2.error; toast(res2.error, 'error'); return;
    }
    state.jobs.unshift(job);
    saveAll().then(function () {
      toast('Job ' + job.id + ' saved' + (job.status === 'Completed' ? ' — ' + fmt(job.sheetsUsed) + ' ' + job.paperSize + ' sheets deducted.' : '.'), 'success');
      resetForm(); renderAll();
    });
  }

  function changeJobStatus(jobId, newStatus) {
    var job = state.jobs.find(function (j) { return j.id === jobId; });
    if (!job) return;
    if (job.status === newStatus) return;
    var oldJob = Object.assign({}, job);
    var updated = Object.assign({}, job, { status: newStatus });
    var res = reconcileStock(updated, oldJob);
    if (!res.ok) { toast(res.error, 'error'); renderAll(); return; }
    Object.assign(job, updated);
    saveAll().then(function () {
      toast('Job ' + jobId + ' → ' + newStatus + (newStatus === 'Completed' ? ' (' + fmt(job.sheetsUsed) + ' sheets deducted).' : newStatus === 'Rejected' || oldJob.status === 'Completed' ? ' (stock adjusted).' : '.'), 'success');
      renderAll();
    });
  }

  function deleteJob(jobId) {
    if (!isSupervisor()) { toast('Deleting records needs the Supervisor / Admin role.', 'error'); return; }
    var idx = state.jobs.findIndex(function (j) { return j.id === jobId; });
    if (idx === -1) return;
    var job = state.jobs[idx];
    if (!window.confirm('Delete job ' + jobId + ' (' + job.docTitle + ')? This cannot be undone.')) return;
    if (job.stockDeducted && state.stock[job.paperSize]) {
      state.stock[job.paperSize].available += num(job.sheetsDeducted, 0);
    }
    state.jobs.splice(idx, 1);
    if (state.editingId === jobId) resetForm();
    saveAll().then(function () { toast('Job ' + jobId + ' deleted. Stock returned where it had been deducted.', 'success'); renderAll(); });
  }

  /* ---------------- 6. Rendering ---------------- */
  function isSupervisor() { return state.role === 'Supervisor'; }

  function applyRoleGating() {
    var sup = isSupervisor();
    $('roleBadge').textContent = sup ? 'Supervisor / Admin' : 'Operator';
    $('roleBadge').classList.toggle('supervisor', sup);
    document.querySelectorAll('[data-requires="supervisor"]').forEach(function (node) {
      node.disabled = !sup;
      if (node.tagName === 'LABEL') node.style.opacity = sup ? '' : '.55';
    });
    $('stockLockNote').hidden = sup;
  }

  function renderStats(jobs) {
    var impressions = 0, sheets = 0, bw = 0, colour = 0, completed = 0, pending = 0, printing = 0;
    jobs.forEach(function (j) {
      impressions += num(j.totalImpressions, 0);
      sheets += num(j.sheetsUsed, 0);
      if (j.colourMode === 'Color') colour += num(j.totalImpressions, 0); else bw += num(j.totalImpressions, 0);
      if (j.status === 'Completed') completed++;
      if (j.status === 'Pending') pending++;
      if (j.status === 'Printing') printing++;
    });
    $('statJobs').textContent = fmt(jobs.length);
    if ($('heroJobs')) $('heroJobs').textContent = fmt(jobs.length);
    if ($('heroSheets')) $('heroSheets').textContent = fmt(sheets);
    $('statImpressions').textContent = fmt(impressions);
    $('statSheets').textContent = fmt(sheets);
    $('statColourSplit').textContent = fmt(bw) + ' / ' + fmt(colour);
    $('statCompleted').textContent = fmt(completed);
    $('statPendingSub').textContent = fmt(pending) + ' pending · ' + fmt(printing) + ' printing';
    var label = { today: 'Today', '7days': 'Last 7 days', month: 'This month', all: 'All time', custom: 'Custom range' }[state.filters.preset];
    $('statJobsSub').textContent = label;
  }

  function renderStock() {
    var body = $('stockBody');
    body.innerHTML = '';
    var low = [];
    PAPER_SIZES.forEach(function (size) {
      var s = state.stock[size] || DEFAULT_STOCK[size];
      // 0 is a real state, not a missing value: it means OUT OF STOCK.
      var isOut = s.available === 0;
      var isLow = !isOut && s.available < s.threshold;
      if (isOut) low.push(size + ' — OUT OF STOCK (0 sheets)');
      else if (isLow) low.push(size + ' (' + fmt(s.available) + ' left, threshold ' + fmt(s.threshold) + ')');
      var tr = document.createElement('tr');
      if (isOut) tr.className = 'out';
      else if (isLow) tr.className = 'low';
      tr.innerHTML =
        '<td><strong>' + escapeHtml(size) + '</strong><span class="cell-sub">Ream = ' + fmt(s.reamSize) + ' sheets</span></td>' +
        '<td class="stock-num">' + fmt(s.available) + '</td>' +
        '<td><input type="number" class="threshold-input" min="0" step="1" value="' + s.threshold + '" data-threshold-for="' + escapeHtml(size) + '" ' + (isSupervisor() ? '' : 'disabled') + ' aria-label="Low-stock threshold for ' + escapeHtml(size) + '"></td>' +
        '<td>' + (isOut ? '<span class="badge badge-out">OUT OF STOCK</span>' : isLow ? '<span class="badge badge-low">LOW STOCK</span>' : '<span class="badge badge-ok">OK</span>') + '</td>' +
        '<td><div class="stock-actions">' +
          '<button type="button" class="btn btn-small" data-restocksheets="' + s.reamSize + '" data-size="' + escapeHtml(size) + '" ' + (isSupervisor() ? '' : 'disabled') + '>+ ' + fmt(s.reamSize) + ' (1 ream)</button>' +
          '<input type="number" min="1" step="1" placeholder="Sheets" data-add-for="' + escapeHtml(size) + '" ' + (isSupervisor() ? '' : 'disabled') + ' aria-label="Sheets to add for ' + escapeHtml(size) + '">' +
          '<button type="button" class="btn btn-small btn-outline" data-add-btn="' + escapeHtml(size) + '" ' + (isSupervisor() ? '' : 'disabled') + '>Add</button>' +
        '</div>' +
        '<div class="stock-actions stock-set-row">' +
          '<input type="number" min="0" step="1" value="' + s.available + '" data-set-for="' + escapeHtml(size) + '" ' + (isSupervisor() ? '' : 'disabled') + ' aria-label="Set exact stock for ' + escapeHtml(size) + ' (0 = out of stock)">' +
          '<button type="button" class="btn btn-small btn-outline" data-set-btn="' + escapeHtml(size) + '" ' + (isSupervisor() ? '' : 'disabled') + '>Set Stock</button>' +
          '<span class="cell-sub">Set exact stock — enter 0 when there is no stock.</span>' +
        '</div></td>';
      body.appendChild(tr);
    });
    var banner = $('lowStockBanner');
    if (low.length) {
      banner.hidden = false;
      $('lowStockText').textContent = low.join('; ') + '. Restock from the Stock panel (Supervisor).';
    } else { banner.hidden = true; }
  }

  function renderWingBreakdown(jobs) {
    var body = $('wingBody');
    body.innerHTML = '';
    var totals = { jobs: 0, impr: 0, sheets: 0, bw: 0, colour: 0 };
    WINGS.forEach(function (wing) {
      var list = jobs.filter(function (j) { return wingGroup(j) === wing; });
      var impr = 0, sheets = 0, bw = 0, colour = 0;
      list.forEach(function (j) {
        impr += num(j.totalImpressions, 0); sheets += num(j.sheetsUsed, 0);
        if (j.colourMode === 'Color') colour += num(j.totalImpressions, 0); else bw += num(j.totalImpressions, 0);
      });
      totals.jobs += list.length; totals.impr += impr; totals.sheets += sheets; totals.bw += bw; totals.colour += colour;
      var quota = num(state.settings.quotas[wing], 0);
      var pct = quota > 0 ? Math.round((impr / quota) * 100) : 0;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td><strong>' + escapeHtml(wing) + '</strong>' + (wing === 'Other' ? '<span class="cell-sub">Custom names shown in the register</span>' : '') + '</td>' +
        '<td>' + fmt(list.length) + '</td><td>' + fmt(impr) + '</td><td>' + fmt(sheets) + '</td>' +
        '<td>' + fmt(bw) + '</td><td>' + fmt(colour) + '</td>' +
        '<td><span class="quota-text">' + fmt(impr) + ' / ' + fmt(quota) + ' (' + pct + '%)</span><div class="quota-bar"><div class="quota-fill' + (pct > 100 ? ' over' : '') + '" style="width:' + Math.min(pct, 100) + '%"></div></div></td>';
      body.appendChild(tr);
    });
    $('wingTotalJobs').textContent = fmt(totals.jobs);
    $('wingTotalImpr').textContent = fmt(totals.impr);
    $('wingTotalSheets').textContent = fmt(totals.sheets);
    $('wingTotalBw').textContent = fmt(totals.bw);
    $('wingTotalColor').textContent = fmt(totals.colour);
  }

  function statusBadge(status) {
    return '<span class="badge badge-' + status.toLowerCase() + '">' + escapeHtml(status) + '</span>';
  }

  function renderRegister(jobs) {
    var body = $('registerBody');
    body.innerHTML = '';
    $('emptyState').hidden = state.jobs.length > 0;
    $('resultCount').textContent = fmt(jobs.length) + ' of ' + fmt(state.jobs.length) + ' jobs shown';
    jobs.forEach(function (job) {
      var tr = document.createElement('tr');
      var nextStatus = job.status === 'Pending' ? 'Printing' : job.status === 'Printing' ? 'Completed' : null;
      tr.innerHTML =
        '<td><span class="job-id">' + escapeHtml(job.id) + '</span><span class="cell-sub">' + escapeHtml(formatDateTime(job.dateTime)) + '</span></td>' +
        '<td>' + escapeHtml(wingLabel(job)) + '</td>' +
        '<td>' + escapeHtml(job.requestedBy) + '</td>' +
        '<td><strong>' + escapeHtml(job.docTitle) + '</strong>' +
          (job.attachmentName ? '<span class="cell-sub">📎 ' + escapeHtml(job.attachmentName) + '</span>' : '') +
          '<span class="cell-sub">' + escapeHtml(job.purpose) + (job.notes ? ' — ' + escapeHtml(job.notes) : '') + '</span></td>' +
        '<td>' + escapeHtml(job.paperSize) + '<span class="cell-sub">' +
          (job.colourMode === 'Color' ? '<span class="badge badge-color">Colour</span>' : '<span class="badge badge-bw">B/W</span>') + ' ' + escapeHtml(job.sidesMode) + '</span></td>' +
        '<td class="num">' + fmt(job.pagesPerCopy) + ' × ' + fmt(job.copies) + '</td>' +
        '<td class="num">' + fmt(job.totalImpressions) + '</td>' +
        '<td class="num">' + fmt(job.sheetsUsed) + '</td>' +
        '<td>' + (job.priority === 'Urgent' ? '<span class="badge badge-urgent">Urgent</span>' : '<span class="badge badge-routine">Routine</span>') + ' ' +
          (job.classification === 'Restricted' ? '<span class="badge badge-restricted">Restricted</span>' : '<span class="badge badge-unclassified">Unclassified</span>') + '</td>' +
        '<td>' + escapeHtml(job.printer) + '</td>' +
        '<td>' + statusBadge(job.status) + '</td>' +
        '<td>' + escapeHtml(job.operatorName) + '</td>' +
        '<td class="no-print"><div class="row-actions">' +
          (nextStatus ? '<button type="button" class="icon-btn" data-advance="' + escapeHtml(job.id) + '" data-to="' + nextStatus + '">→ ' + nextStatus + '</button>' : '') +
          (job.status !== 'Completed' ? '<button type="button" class="icon-btn" data-advance="' + escapeHtml(job.id) + '" data-to="Completed">✓ Complete</button>' : '') +
          (job.status !== 'Rejected' ? '<button type="button" class="icon-btn" data-advance="' + escapeHtml(job.id) + '" data-to="Rejected">Reject</button>' : '') +
          '<button type="button" class="icon-btn" data-edit="' + escapeHtml(job.id) + '">Edit</button>' +
          '<button type="button" class="icon-btn danger" data-delete="' + escapeHtml(job.id) + '" ' + (isSupervisor() ? '' : 'disabled') + '>Delete</button>' +
        '</div></td>';
      body.appendChild(tr);
    });
  }

  function renderPrinters() {
    var sel = $('printer');
    var current = sel.value;
    sel.innerHTML = '';
    state.printers.forEach(function (name) {
      var opt = document.createElement('option');
      opt.value = name; opt.textContent = name;
      sel.appendChild(opt);
    });
    if (current && state.printers.indexOf(current) !== -1) sel.value = current;
    var list = $('printerList');
    list.innerHTML = '';
    state.printers.forEach(function (name) {
      var li = document.createElement('li');
      li.innerHTML = '<span>' + escapeHtml(name) + '</span>' +
        '<button type="button" class="icon-btn danger" data-remove-printer="' + escapeHtml(name) + '" ' + (isSupervisor() ? '' : 'disabled') + '>Remove</button>';
      list.appendChild(li);
    });
  }

  function renderQuotas() {
    var grid = $('quotaGrid');
    grid.innerHTML = '';
    WINGS.forEach(function (wing, i) {
      var div = document.createElement('div');
      div.className = 'field';
      div.innerHTML = '<label for="quota-' + i + '">' + escapeHtml(wing) + '</label>' +
        '<input type="number" id="quota-' + i + '" min="0" step="100" value="' + num(state.settings.quotas[wing], 0) + '" data-quota-for="' + escapeHtml(wing) + '" ' + (isSupervisor() ? '' : 'disabled') + '>';
      grid.appendChild(div);
    });
  }

  function renderOperatorList() {
    var names = [];
    state.jobs.forEach(function (j) { if (j.operatorName && names.indexOf(j.operatorName) === -1) names.push(j.operatorName); });
    var dl = $('operatorList');
    dl.innerHTML = '';
    names.forEach(function (n) { var o = document.createElement('option'); o.value = n; dl.appendChild(o); });
  }

  /* ---------------- 7. Filters & search ---------------- */
  function filteredJobs() {
    var f = state.filters;
    var from = null, to = null;
    if (f.preset === 'today') { from = startOfDay(todayISO()); to = endOfDay(todayISO()); }
    else if (f.preset === '7days') { var d = new Date(); d.setDate(d.getDate() - 6); from = startOfDay(d.toISOString().slice(0, 10)); to = endOfDay(todayISO()); }
    else if (f.preset === 'month') { from = startOfDay(todayISO().slice(0, 7) + '-01'); to = endOfDay(todayISO()); }
    else if (f.preset === 'custom') {
      if (f.from) from = startOfDay(f.from);
      if (f.to) to = endOfDay(f.to);
    }
    var q = (f.search || '').trim().toLowerCase();
    return state.jobs.filter(function (job) {
      var dt = new Date(job.dateTime);
      if (from && dt < from) return false;
      if (to && dt > to) return false;
      if (f.wing && wingGroup(job) !== f.wing) return false;
      if (f.status && job.status !== f.status) return false;
      if (q) {
        var hay = [job.id, job.requestedBy, job.docTitle, job.purpose, job.operatorName, wingLabel(job)].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  /* ---------------- 6b. Interactive charts (pure SVG / CSS, no libraries) ---- */
  var WING_COLORS = { 'Comsec & IT Wing': '#0e7490', 'Tac Wing': '#7c3aed', 'Telecomm Wing': '#059669', 'OA Wing': '#d97706', 'Other': '#db2777' };

  function renderCharts(jobs) {
    // --- Impressions by wing: clickable bars that filter the register ---
    var wingChart = $('wingChart');
    wingChart.innerHTML = '';
    var wingData = WINGS.map(function (wing) {
      var impr = 0;
      jobs.forEach(function (j) { if (wingGroup(j) === wing) impr += num(j.totalImpressions, 0); });
      return { wing: wing, impressions: impr };
    });
    var maxImpr = Math.max.apply(null, wingData.map(function (d) { return d.impressions; }).concat([1]));
    $('wingChartHint').textContent = jobs.length === 0
      ? 'No data yet — load sample data or log a job.'
      : 'Click a bar to filter the register to that wing.';
    wingData.forEach(function (d) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'bar-row' + (state.filters.wing === d.wing ? ' active' : '');
      row.title = d.wing + ': ' + fmt(d.impressions) + ' impressions — click to filter';
      row.innerHTML =
        '<span class="bar-label">' + escapeHtml(d.wing) + '</span>' +
        '<span class="bar-track"><span class="bar-fill" style="display:block;width:' + Math.max(d.impressions / maxImpr * 100, d.impressions ? 2 : 0) + '%;background:' + WING_COLORS[d.wing] + '"></span></span>' +
        '<span class="bar-value">' + fmt(d.impressions) + '</span>';
      row.addEventListener('click', function () {
        state.filters.wing = state.filters.wing === d.wing ? '' : d.wing;
        $('wingFilter').value = state.filters.wing;
        renderAll();
        if ($('registerCard') && typeof $('registerCard').scrollIntoView === 'function') $('registerCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      wingChart.appendChild(row);
    });

    // --- B/W vs Colour donut ---
    var bw = 0, colour = 0;
    jobs.forEach(function (j) {
      if (j.colourMode === 'Color') colour += num(j.totalImpressions, 0); else bw += num(j.totalImpressions, 0);
    });
    var total = bw + colour;
    var box = $('colourChart');
    if (total === 0) {
      box.innerHTML = '<svg width="132" height="132" viewBox="0 0 132 132"><circle cx="66" cy="66" r="52" fill="none" stroke="#e5e7eb" stroke-width="20"/><text x="66" y="70" text-anchor="middle" class="donut-centre">No data</text></svg><div><strong style="font-size:1.1rem">0 impressions</strong><br><span style="color:var(--muted);font-size:.85rem">Log a job to see the split.</span></div>';
      $('colourLegend').innerHTML = '';
    } else {
      var r = 52, circ = 2 * Math.PI * r;
      var bwLen = (bw / total) * circ;
      box.innerHTML =
        '<svg width="132" height="132" viewBox="0 0 132 132">' +
        '<circle cx="66" cy="66" r="' + r + '" fill="none" stroke="#e5e7eb" stroke-width="20"/>' +
        '<circle cx="66" cy="66" r="' + r + '" fill="none" stroke="#1f2937" stroke-width="20" stroke-dasharray="' + bwLen + ' ' + circ + '"/>' +
        '<circle cx="66" cy="66" r="' + r + '" fill="none" stroke="#ec4899" stroke-width="20" stroke-dasharray="' + (circ - bwLen) + ' ' + circ + '" stroke-dashoffset="' + (-bwLen) + '"/>' +
        '<text x="66" y="62" text-anchor="middle" class="donut-centre" transform="rotate(90 66 66)">' + Math.round((bw / total) * 100) + '% B/W</text>' +
        '<text x="66" y="80" text-anchor="middle" class="donut-sub" transform="rotate(90 66 66)">' + fmt(total) + ' impressions</text>' +
        '</svg>' +
        '<div><strong style="font-size:1.1rem">' + fmt(bw) + ' B/W</strong><br><strong style="font-size:1.1rem;color:#be185d">' + fmt(colour) + ' Colour</strong><br><span style="color:var(--muted);font-size:.85rem">Colour share: ' + Math.round((colour / total) * 100) + '%</span></div>';
      $('colourLegend').innerHTML =
        '<span><span class="swatch" style="background:#1f2937"></span>B/W — ' + fmt(bw) + '</span>' +
        '<span><span class="swatch" style="background:#ec4899"></span>Colour — ' + fmt(colour) + '</span>';
    }

    // --- Jobs by day (up to 14 days in the filtered set) ---
    var byDay = {};
    jobs.forEach(function (j) { var d = (j.dateTime || '').slice(0, 10); if (d) byDay[d] = (byDay[d] || 0) + 1; });
    var days = Object.keys(byDay).sort().slice(-14);
    var trend = $('trendChart');
    trend.innerHTML = '';
    if (days.length === 0) {
      trend.innerHTML = '<p class="chart-empty">No jobs in this period.</p>';
    } else {
      var maxDay = Math.max.apply(null, days.map(function (d) { return byDay[d]; }));
      days.forEach(function (d) {
        var col = document.createElement('div');
        col.className = 'trend-col';
        col.title = formatDateShort(d) + ': ' + byDay[d] + ' job(s)';
        col.innerHTML = '<span class="trend-num">' + byDay[d] + '</span>' +
          '<div class="trend-bar" style="height:' + Math.max(byDay[d] / maxDay * 88, 4) + '%"></div>' +
          '<span class="trend-day">' + d.slice(5) + '</span>';
        trend.appendChild(col);
      });
    }

    // --- Paper stock level vs opening stock ---
    var stockChart = $('stockChart');
    stockChart.innerHTML = '';
    PAPER_SIZES.forEach(function (size) {
      var s = state.stock[size] || DEFAULT_STOCK[size];
      var opening = DEFAULT_STOCK[size].available || 1;
      var pct = Math.min(100, Math.round((Math.max(0, s.available) / opening) * 100));
      var low = s.available < s.threshold;
      var row = document.createElement('div');
      row.className = 'bar-row';
      row.style.cursor = 'default';
      row.title = s.available === 0 ? size + ': OUT OF STOCK (0 sheets)' : size + ': ' + fmt(s.available) + ' sheets left (' + pct + '% of opening stock)';
      row.innerHTML =
        '<span class="bar-label">' + escapeHtml(size) + '</span>' +
        '<span class="bar-track"><span class="bar-fill" style="display:block;width:' + pct + '%;background:' + (low ? '#dc2626' : pct < 50 ? '#d97706' : '#059669') + '"></span></span>' +
        '<span class="bar-value">' + fmt(s.available) + '</span>';
      stockChart.appendChild(row);
    });
  }

  function renderAll() {
    var filtered = filteredJobs();
    renderStats(filtered);
    renderCharts(filtered);
    renderStock();
    renderWingBreakdown(filtered);
    renderRegister(filtered);
    renderPrinters();
    renderQuotas();
    renderOperatorList();
    $('nextJobId').textContent = state.editingId || nextJobId();
    updateCalcPreview();
  }

  /* ---------------- 8. Export / print / backup / restore ---------------- */
  function csvEscape(value) {
    var s = String(value === undefined || value === null ? '' : value);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function exportCsv() {
    if (!isSupervisor()) { toast('Exporting reports needs the Supervisor / Admin role.', 'error'); return; }
    var jobs = filteredJobs();
    var headers = ['Job ID', 'Date/Time', 'Wing / Branch / Dept', 'Requested By', 'Document Title / File Name', 'Attachment', 'Purpose', 'Notes', 'Paper Size', 'Colour Mode', 'Sides Mode', 'Pages per Copy', 'No. of Copies', 'Total Impressions', 'Estimated Sheets Used', 'Priority', 'Classification', 'Machine / Printer Used', 'Job Status', 'Operator Name', 'Stock Deducted'];
    var lines = [headers.map(csvEscape).join(',')];
    var tImpr = 0, tSheets = 0;
    jobs.forEach(function (j) {
      tImpr += num(j.totalImpressions, 0); tSheets += num(j.sheetsUsed, 0);
      lines.push([
        j.id, formatDateTime(j.dateTime), wingLabel(j), j.requestedBy, j.docTitle, j.attachmentName || '',
        j.purpose, j.notes || '', j.paperSize, j.colourMode, j.sidesMode, j.pagesPerCopy, j.copies,
        j.totalImpressions, j.sheetsUsed, j.priority, j.classification, j.printer, j.status,
        j.operatorName, j.stockDeducted ? 'Yes' : 'No'
      ].map(csvEscape).join(','));
    });
    lines.push('');
    lines.push(['SUMMARY TOTALS (filtered jobs shown above)', '', '', '', '', '', '', '', '', '', '', '', '', tImpr, tSheets, '', '', '', '', '', ''].map(csvEscape).join(','));
    lines.push(['Total Jobs', jobs.length].map(csvEscape).join(','));
    lines.push(['Total Impressions', tImpr].map(csvEscape).join(','));
    lines.push(['Total Sheets Used', tSheets].map(csvEscape).join(','));
    lines.push(['Exported', new Date().toLocaleString('en-GB')].map(csvEscape).join(','));
    // UTF-8 BOM so Microsoft Excel opens the file with correct characters.
    download('CPF_Register_' + todayISO() + '.csv', '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    toast('Exported ' + jobs.length + ' jobs to CSV.', 'success');
  }

  function printRegister() {
    // The Daily Register prints today's jobs by default.
    if (state.filters.preset !== 'today') {
      setPreset('today');
      toast('Register filtered to Today for printing.', 'success');
    }
    var jobs = filteredJobs();
    var tImpr = 0, tSheets = 0;
    jobs.forEach(function (j) { tImpr += num(j.totalImpressions, 0); tSheets += num(j.sheetsUsed, 0); });
    $('printMeta').textContent = 'Date: ' + formatDateShort(todayISO()) + '  •  Jobs: ' + jobs.length + '  •  Total Impressions: ' + fmt(tImpr) + '  •  Sheets Used: ' + fmt(tSheets) + '  •  Generated: ' + new Date().toLocaleString('en-GB');
    setTimeout(function () { window.print(); }, 80);
  }

  function backupJson() {
    if (!isSupervisor()) { toast('Backup needs the Supervisor / Admin role.', 'error'); return; }
    var payload = {
      app: 'Central Printing Facility Management System', version: 1,
      exportedAt: new Date().toISOString(),
      jobs: state.jobs, stock: state.stock, printers: state.printers, settings: state.settings
    };
    download('CPF_Backup_' + todayISO() + '.json', JSON.stringify(payload, null, 2), 'application/json');
    toast('Backup downloaded.', 'success');
  }

  function restoreJson(file) {
    if (!isSupervisor()) { toast('Restore needs the Supervisor / Admin role.', 'error'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result));
        if (!data || !Array.isArray(data.jobs)) throw new Error('Not a Central Printing Facility backup: jobs list missing.');
        state.jobs = data.jobs;
        if (data.stock) state.stock = data.stock;
        if (Array.isArray(data.printers) && data.printers.length) state.printers = data.printers;
        if (data.settings) {
          state.settings.supervisorPin = data.settings.supervisorPin || '1234';
          state.settings.quotas = Object.assign({}, DEFAULT_QUOTAS, data.settings.quotas || {});
          state.settings.jobCounters = data.settings.jobCounters || {};
        }
        PAPER_SIZES.forEach(function (size) {
          if (!state.stock[size]) state.stock[size] = Object.assign({}, DEFAULT_STOCK[size]);
          else state.stock[size].available = Math.max(0, num(state.stock[size].available, 0));
        });
        state.jobs.forEach(function (job) {
          var m = /^PRT-(\d{4})-(\d+)$/.exec(job.id || '');
          if (m && (state.settings.jobCounters[m[1]] || 0) < parseInt(m[2], 10)) state.settings.jobCounters[m[1]] = parseInt(m[2], 10);
        });
        resetForm();
        saveAll().then(function () { renderAll(); toast('Backup restored: ' + state.jobs.length + ' jobs.', 'success'); });
      } catch (e) {
        toast('Restore failed: ' + e.message, 'error');
      }
    };
    reader.onerror = function () { toast('Could not read that file.', 'error'); };
    reader.readAsText(file);
  }

  /* ---------------- 9. Sample data ---------------- */
  function loadSampleData() {
    if (state.jobs.length > 0 && !window.confirm('Load sample data? ' + state.jobs.length + ' existing job(s) will be kept, and 12 sample jobs will be added.')) return;
    var now = new Date();
    function daysAgo(days, hour, minute) {
      var d = new Date(now); d.setDate(d.getDate() - days); d.setHours(hour, minute, 0, 0); return d.toISOString();
    }
    var samples = [
      { wing: 'Comsec & IT Wing', requestedBy: 'Maj Ahmed Khan', docTitle: 'Weekly Cyber Security Brief', purpose: 'Briefing', paperSize: 'A4', colourMode: 'Color', sidesMode: 'Duplex', pagesPerCopy: 12, copies: 15, priority: 'Urgent', classification: 'Restricted', printer: 'Color Laser', status: 'Completed', operatorName: 'Bilal', dateTime: daysAgo(0, 9, 5) },
      { wing: 'Comsec & IT Wing', requestedBy: 'Capt Sara Malik', docTitle: 'Network SOP — v3', purpose: 'SOP/Manual', paperSize: 'A4', colourMode: 'B/W', sidesMode: 'Duplex', pagesPerCopy: 48, copies: 6, priority: 'Routine', classification: 'Unclassified', printer: 'Heavy Photocopier 1', status: 'Completed', operatorName: 'Bilal', dateTime: daysAgo(0, 10, 20) },
      { wing: 'Tac Wing', requestedBy: 'Lt Col Usman Tariq', docTitle: 'Exercise Planning Order', purpose: 'Official Correspondence', paperSize: 'A4', colourMode: 'B/W', sidesMode: 'Single-sided', pagesPerCopy: 8, copies: 40, priority: 'Urgent', classification: 'Restricted', printer: 'Heavy Photocopier 2', status: 'Completed', operatorName: 'Ayesha', dateTime: daysAgo(0, 11, 40) },
      { wing: 'Tac Wing', requestedBy: 'Maj Hina Raza', docTitle: 'Field Training Handout — Map Reading', purpose: 'Training Material', paperSize: 'A3', colourMode: 'Color', sidesMode: 'Single-sided', pagesPerCopy: 4, copies: 25, priority: 'Routine', classification: 'Unclassified', printer: 'Color Laser', status: 'Printing', operatorName: 'Ayesha', dateTime: daysAgo(0, 12, 15) },
      { wing: 'Telecomm Wing', requestedBy: 'Capt Daniyal Shah', docTitle: 'Radio Procedure Card', purpose: 'Training Material', paperSize: 'Card/Photo', colourMode: 'Color', sidesMode: 'Single-sided', pagesPerCopy: 2, copies: 60, priority: 'Routine', classification: 'Unclassified', printer: 'Color Laser', status: 'Completed', operatorName: 'Bilal', dateTime: daysAgo(1, 9, 30) },
      { wing: 'Telecomm Wing', requestedBy: 'Maj Ahmed Khan', docTitle: 'Comms Equipment Manual Extract', purpose: 'SOP/Manual', paperSize: 'A4', colourMode: 'B/W', sidesMode: 'Duplex', pagesPerCopy: 30, copies: 8, priority: 'Routine', classification: 'Restricted', printer: 'Heavy Photocopier 1', status: 'Pending', operatorName: 'Bilal', dateTime: daysAgo(1, 14, 10) },
      { wing: 'OA Wing', requestedBy: 'Lt Ayesha Noor', docTitle: 'Office Order — Duty Roster December', purpose: 'Official Correspondence', paperSize: 'A4', colourMode: 'B/W', sidesMode: 'Duplex', pagesPerCopy: 3, copies: 50, priority: 'Routine', classification: 'Unclassified', printer: 'Heavy Photocopier 2', status: 'Completed', operatorName: 'Ayesha', dateTime: daysAgo(2, 10, 0) },
      { wing: 'OA Wing', requestedBy: 'Maj Hina Raza', docTitle: 'Monthly Admin Returns', purpose: 'Routine', paperSize: 'Legal', colourMode: 'B/W', sidesMode: 'Duplex', pagesPerCopy: 10, copies: 12, priority: 'Routine', classification: 'Unclassified', printer: 'Heavy Photocopier 1', status: 'Completed', operatorName: 'Bilal', dateTime: daysAgo(3, 11, 25) },
      { wing: 'Other', otherWing: 'Admin Wing', requestedBy: 'Capt Sara Malik', docTitle: 'Welfare Fund Notice', purpose: 'Routine', paperSize: 'A4', colourMode: 'B/W', sidesMode: 'Single-sided', pagesPerCopy: 2, copies: 30, priority: 'Routine', classification: 'Unclassified', printer: 'Heavy Photocopier 2', status: 'Rejected', operatorName: 'Ayesha', dateTime: daysAgo(4, 9, 45), notes: 'Duplicate of an earlier notice.' },
      { wing: 'Comsec & IT Wing', requestedBy: 'Lt Col Usman Tariq', docTitle: 'IT Security Awareness Poster', purpose: 'Briefing', paperSize: 'Large Format', colourMode: 'Color', sidesMode: 'Single-sided', pagesPerCopy: 1, copies: 10, priority: 'Urgent', classification: 'Unclassified', printer: 'Plotter', status: 'Completed', operatorName: 'Bilal', dateTime: daysAgo(5, 15, 0) },
      { wing: 'Tac Wing', requestedBy: 'Capt Daniyal Shah', docTitle: 'Briefing Slides — Handout Pack', purpose: 'Briefing', paperSize: 'A4', colourMode: 'B/W', sidesMode: 'Duplex', pagesPerCopy: 22, copies: 20, priority: 'Routine', classification: 'Unclassified', printer: 'Heavy Photocopier 1', status: 'Completed', operatorName: 'Ayesha', dateTime: daysAgo(6, 10, 30) },
      { wing: 'Telecomm Wing', requestedBy: 'Lt Ayesha Noor', docTitle: 'Signal Log Sheets', purpose: 'Routine', paperSize: 'Letter', colourMode: 'B/W', sidesMode: 'Single-sided', pagesPerCopy: 5, copies: 18, priority: 'Routine', classification: 'Unclassified', printer: 'Heavy Photocopier 2', status: 'Pending', operatorName: 'Bilal', dateTime: daysAgo(6, 16, 20) }
    ];
    var added = 0;
    samples.forEach(function (s) {
      var year = new Date(s.dateTime).getFullYear();
      var job = {
        id: consumeJobId(year), createdAt: new Date().toISOString(),
        attachmentName: '', notes: s.notes || '',
        totalImpressions: calcImpressions(s.pagesPerCopy, s.copies),
        sheetsUsed: calcSheets(calcImpressions(s.pagesPerCopy, s.copies), s.sidesMode),
        stockDeducted: false, sheetsDeducted: 0,
        otherWing: s.otherWing || ''
      };
      Object.assign(job, s);
      var res = reconcileStock(job, null);
      if (res.ok) { state.jobs.push(job); added++; }
    });
    state.jobs.sort(function (a, b) { return new Date(b.dateTime) - new Date(a.dateTime); });
    saveAll().then(function () { renderAll(); toast('Sample data loaded: ' + added + ' jobs added (Completed jobs already deducted from stock).', 'success'); });
  }

  function clearAllRecords() {
    if (!isSupervisor()) { toast('Clearing records needs the Supervisor / Admin role.', 'error'); return; }
    if (state.jobs.length === 0) { toast('There are no records to clear.', 'warning'); return; }
    if (!window.confirm('Delete ALL ' + state.jobs.length + ' job records? Stock that was deducted for Completed jobs will be returned. This cannot be undone — export a backup first if you need the data.')) return;
    state.jobs.forEach(function (job) {
      if (job.stockDeducted && state.stock[job.paperSize]) state.stock[job.paperSize].available += num(job.sheetsDeducted, 0);
    });
    state.jobs = [];
    resetForm();
    saveAll().then(function () { renderAll(); toast('All job records cleared. Stock returned.', 'success'); });
  }

  /* ---------------- 10. Roles, printers, settings ---------------- */
  function setRole(role) {
    state.role = role;
    try { localStorage.setItem(ROLE_KEY, role); } catch (e) { /* private mode: role lasts for this session */ }
    applyRoleGating();
    renderAll();
    toast('Role: ' + (role === 'Supervisor' ? 'Supervisor / Admin' : 'Operator') + '.', 'success');
  }

  function setPreset(preset) {
    state.filters.preset = preset;
    document.querySelectorAll('#presetRow .preset-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.preset === preset); });
    var custom = preset === 'custom';
    $('fromDate').disabled = !custom;
    $('toDate').disabled = !custom;
    if (custom && !$('fromDate').value) $('fromDate').value = todayISO();
    if (custom && !$('toDate').value) $('toDate').value = todayISO();
    state.filters.from = $('fromDate').value;
    state.filters.to = $('toDate').value;
    renderAll();
  }

  /* ---------------- 11. Event wiring ---------------- */
  function bindEvents() {
    $('jobForm').addEventListener('submit', saveJobFromForm);
    $('resetFormBtn').addEventListener('click', resetForm);
    $('cancelEditBtn').addEventListener('click', resetForm);
    ['pagesPerCopy', 'copies', 'paperSize'].forEach(function (id) {
      $(id).addEventListener('input', updateCalcPreview);
      $(id).addEventListener('change', updateCalcPreview);
    });
    document.querySelectorAll('input[name="sidesMode"]').forEach(function (r) { r.addEventListener('change', updateCalcPreview); });
    $('wing').addEventListener('change', function () {
      var other = this.value === 'Other';
      $('otherWingWrap').hidden = !other;
      if (other) $('otherWing').focus();
    });
    $('attachment').addEventListener('change', function () {
      state.attachmentName = this.files && this.files[0] ? this.files[0].name : '';
      $('attachmentName').textContent = state.attachmentName ? 'Attached: ' + state.attachmentName + ' (name stored only)' : 'No file chosen — only the file name is stored, for the audit trail.';
    });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && document.activeElement && $('jobForm').contains(document.activeElement)) {
        e.preventDefault(); saveJobFromForm();
      }
      if (e.key === '/' && document.activeElement && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        e.preventDefault(); $('searchInput').focus();
      }
    });

    // Filters
    document.querySelectorAll('#presetRow .preset-btn').forEach(function (b) {
      b.addEventListener('click', function () { setPreset(b.dataset.preset); });
    });
    $('fromDate').addEventListener('change', function () { state.filters.from = this.value; renderAll(); });
    $('toDate').addEventListener('change', function () { state.filters.to = this.value; renderAll(); });
    $('wingFilter').addEventListener('change', function () { state.filters.wing = this.value; renderAll(); });
    $('statusFilter').addEventListener('change', function () { state.filters.status = this.value; renderAll(); });
    $('searchInput').addEventListener('input', function () { state.filters.search = this.value; renderAll(); });

    // Register actions (event delegation — rows are re-rendered)
    $('registerBody').addEventListener('click', function (e) {
      var adv = e.target.closest('[data-advance]');
      if (adv) { changeJobStatus(adv.dataset.advance, adv.dataset.to); return; }
      var ed = e.target.closest('[data-edit]');
      if (ed) { var job = state.jobs.find(function (j) { return j.id === ed.dataset.edit; }); if (job) fillForm(job); return; }
      var del = e.target.closest('[data-delete]');
      if (del) deleteJob(del.dataset.delete);
    });

    // Stock actions (delegation)
    $('stockBody').addEventListener('click', function (e) {
      if (!isSupervisor()) { toast('Restocking needs the Supervisor / Admin role.', 'error'); return; }
      var ream = e.target.closest('[data-restocksheets]');
      if (ream) {
        var size = ream.dataset.size;
        state.stock[size].available += num(ream.dataset.restocksheets, 0);
        saveStock().then(renderAll);
        toast(fmt(num(ream.dataset.restocksheets, 0)) + ' ' + size + ' sheets added.', 'success');
        return;
      }
      var addBtn = e.target.closest('[data-add-btn]');
      if (addBtn) {
        var size2 = addBtn.dataset.addBtn;
        var input = document.querySelector('[data-add-for="' + size2 + '"]');
        var amount = num(input ? input.value : 0, 0);
        if (amount < 1) { toast('Enter a positive number of sheets to add.', 'error'); return; }
        state.stock[size2].available += amount;
        saveStock().then(renderAll);
        toast(fmt(amount) + ' ' + size2 + ' sheets added.', 'success');
        return;
      }
      var setBtn = e.target.closest('[data-set-btn]');
      if (setBtn) {
        var size3 = setBtn.dataset.setBtn;
        var setInput = document.querySelector('[data-set-for="' + size3 + '"]');
        if (!setInput || setInput.value === '' || setInput.value === null) { toast('Enter the exact stock for ' + size3 + ' — 0 means no stock.', 'error'); return; }
        var exact = num(setInput.value, -1);
        if (exact < 0) { toast('Stock cannot be negative. Enter 0 or more.', 'error'); return; }
        state.stock[size3].available = exact;
        saveStock().then(renderAll);
        toast(exact === 0 ? size3 + ' stock set to 0 — OUT OF STOCK. Jobs on ' + size3 + ' cannot be Completed until it is restocked.' : size3 + ' stock set to ' + fmt(exact) + ' sheets.', exact === 0 ? 'warning' : 'success');
      }
    });
    $('stockBody').addEventListener('change', function (e) {
      var th = e.target.closest('[data-threshold-for]');
      if (!th) return;
      if (!isSupervisor()) { toast('Changing thresholds needs the Supervisor / Admin role.', 'error'); renderAll(); return; }
      var size = th.dataset.thresholdFor;
      state.stock[size].threshold = Math.max(0, num(th.value, 0));
      saveStock().then(renderAll);
      toast('Low-stock threshold for ' + size + ' set to ' + fmt(state.stock[size].threshold) + '.', 'success');
    });
    $('lowStockGoBtn').addEventListener('click', function () {
      if ($('stockCard') && typeof $('stockCard').scrollIntoView === 'function') $('stockCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Dashboard: clear the wing filter applied by clicking a chart bar
    $('clearWingFilterBtn').addEventListener('click', function () {
      state.filters.wing = '';
      $('wingFilter').value = '';
      renderAll();
    });

    // Export / print / sample / clear / backup / restore
    $('exportCsvBtn').addEventListener('click', exportCsv);
    $('printRegisterBtn').addEventListener('click', printRegister);
    $('loadSampleBtn').addEventListener('click', loadSampleData);
    $('clearAllBtn').addEventListener('click', clearAllRecords);
    $('backupBtn').addEventListener('click', backupJson);
    $('restoreFile').addEventListener('change', function () {
      if (this.files && this.files[0]) restoreJson(this.files[0]);
      this.value = '';
    });

    // Printers
    $('addPrinterForm').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!isSupervisor()) { toast('Managing printers needs the Supervisor / Admin role.', 'error'); return; }
      var name = $('newPrinterName').value.trim();
      if (!name) { toast('Enter a printer name.', 'error'); return; }
      if (state.printers.indexOf(name) !== -1) { toast('That printer already exists.', 'warning'); return; }
      state.printers.push(name);
      $('newPrinterName').value = '';
      savePrinters().then(function () { renderPrinters(); toast('Printer added: ' + name, 'success'); });
    });
    $('printerList').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-remove-printer]');
      if (!btn) return;
      if (!isSupervisor()) { toast('Managing printers needs the Supervisor / Admin role.', 'error'); return; }
      var name = btn.dataset.removePrinter;
      if (state.jobs.some(function (j) { return j.printer === name; })) {
        toast('Cannot remove “' + name + '” — it is used by existing jobs.', 'error'); return;
      }
      if (state.printers.length <= 1) { toast('Keep at least one printer.', 'error'); return; }
      if (!window.confirm('Remove printer “' + name + '”?')) return;
      state.printers = state.printers.filter(function (p) { return p !== name; });
      savePrinters().then(function () { renderPrinters(); toast('Printer removed.', 'success'); });
    });

    // Quotas & PIN
    $('saveQuotasBtn').addEventListener('click', function () {
      if (!isSupervisor()) { toast('Changing quotas needs the Supervisor / Admin role.', 'error'); return; }
      document.querySelectorAll('[data-quota-for]').forEach(function (input) {
        state.settings.quotas[input.dataset.quotaFor] = Math.max(0, num(input.value, 0));
      });
      saveSettings().then(function () { renderAll(); toast('Monthly quotas saved.', 'success'); });
    });
    $('changePinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!isSupervisor()) { toast('Changing the PIN needs the Supervisor / Admin role.', 'error'); return; }
      var pin = $('newPin').value.trim();
      if (!/^\d{4,8}$/.test(pin)) { toast('PIN must be 4–8 digits.', 'error'); return; }
      state.settings.supervisorPin = pin;
      $('newPin').value = '';
      saveSettings().then(function () { toast('Supervisor PIN changed.', 'success'); });
    });

    // Role modal
    $('switchRoleBtn').addEventListener('click', function () {
      $('roleModal').hidden = false;
      $('roleError').textContent = '';
      $('supervisorPin').value = '';
      $('pinWrap').hidden = true;
      document.querySelector('input[name="roleChoice"][value="' + state.role + '"]').checked = true;
    });
    document.querySelectorAll('input[name="roleChoice"]').forEach(function (r) {
      r.addEventListener('change', function () { $('pinWrap').hidden = this.value !== 'Supervisor'; });
    });
    $('roleCancelBtn').addEventListener('click', function () { $('roleModal').hidden = true; });
    $('roleModal').addEventListener('click', function (e) { if (e.target === this) this.hidden = true; });
    $('roleConfirmBtn').addEventListener('click', function () {
      var choice = (document.querySelector('input[name="roleChoice"]:checked') || {}).value || 'Operator';
      if (choice === 'Supervisor') {
        if ($('supervisorPin').value !== state.settings.supervisorPin) {
          $('roleError').textContent = 'Incorrect Supervisor PIN.';
          return;
        }
      }
      $('roleModal').hidden = true;
      setRole(choice);
    });
  }

  /* ---------------- 12. Init ---------------- */
  function init() {
    $('todayChip').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    bindEvents();
    loadAll().then(function () {
      applyRoleGating();
      resetForm();
      renderAll();
    }).catch(function (err) {
      // Storage failed entirely: the app still runs in memory for this session.
      console.error(err);
      toast('Local storage is unavailable — data will not be saved after this session.', 'warning');
      applyRoleGating();
      resetForm();
      renderAll();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
