# Central Printing Facility Management System

A complete, production-ready, **offline-first** system for a desktop / laptop PC.
Operators log print jobs in seconds, paper stock is tracked automatically, and
supervisors get Wing-wise daily / monthly reports — with no server, no
installation, and no internet connection required.

Built with plain **HTML, CSS and vanilla JavaScript**. The visual design
uses Plus Jakarta Sans / Inter / JetBrains Mono from Google Fonts when
online (Vercel), with an instant system-font fallback offline, so the
layout, spacing and colours never break without internet — only the
typeface changes. There are no other external libraries or CDN links.
Data is stored on the computer itself (IndexedDB, with a localStorage
fallback) and survives closing the browser.

## Files

```
central-printing-facility/
├── index.html          Main screen: job entry, stock, analytics, register
├── assets/
│   └── logo.png        Institution logo (red disc emblem, transparent background)
├── vercel.json         Vercel static-hosting config (no build step)
├── css/
│   └── style.css       All styling, responsive layout and print styles
├── js/
│   ├── db.js           Persistence layer (IndexedDB + localStorage fallback)
│   └── app.js          All business logic: jobs, stock, reports, roles
└── README.md           This file
```

## Deploy on Vercel — yes, it works

Yes. This is a **static site** (plain HTML/CSS/JS, no server, no build
step, no database), so Vercel hosts it directly. `vercel.json` is already
included — Vercel needs no build command and no framework setting.

**Important, please read:** Vercel hosts the *app*, but the *data* still
lives in each computer's browser (IndexedDB / localStorage, as required
for offline use). So the same Vercel link opened on two different PCs
shows two separate local datasets — it does **not** sync jobs between
PCs. Use **Backup JSON / Restore JSON** (Supervisor) to move data from
one PC to another. If you later need shared, synced data across PCs,
that needs a small server/database — this build deliberately has none,
so it keeps working offline.

### Method 1 — Drag & drop (fastest, no Git, no terminal)

1. Go to [vercel.com](https://vercel.com) and sign in (free Hobby plan is enough).
2. On the dashboard click **Add New → Project**.
3. Instead of importing Git, use the deploy area / **Vercel CLI** link, or
   simply drag the whole `central-printing-facility` folder onto the
   Vercel dashboard import page — Vercel detects it as a static site.
   (If the dashboard asks for a Git repository, use Method 2 instead.)
4. Leave **Framework Preset** as **Other**, leave **Build Command**
   and **Output Directory** empty, click **Deploy**.
5. You get a live link like `https://central-printing-facility.vercel.app`.
   Open it, click **Load Sample Data**, and check the charts, stock and
   register — everything works the same as locally.

### Method 2 — From GitHub (best for updates)

1. Create a GitHub repository and push this folder into it.
2. In Vercel: **Add New → Project → Import** your repository.
3. Framework Preset: **Other**. Build Command: *(empty)*.
   Output Directory: *(empty / root)*. Click **Deploy**.
4. Every later `git push` redeploys automatically.

### Method 3 — Vercel CLI (terminal)

```bash
npm install -g vercel
cd central-printing-facility
vercel        # answer the prompts; accept the defaults for a static site
vercel --prod # deploy the live production link
```

### After deploying — check these 5 things

1. The page loads with the header, stats and **Live Visual Dashboard**
   (wing bars, B/W vs Colour donut, jobs-by-day, stock bars).
2. **Load Sample Data** → charts and the Wing-wise table fill in.
3. Click a wing bar → the register filters to that wing.
4. Log a job as **Completed** → stock drops by the right number of sheets.
5. Switch to **Supervisor (PIN 1234)** → Export to Excel / CSV downloads.

If any of those fail on Vercel but work locally, the deploy is serving
a stale copy — redeploy from the dashboard and hard-refresh the page
(Ctrl+Shift+R).

## How to run it

### Option A — VS Code Live Server (recommended)

1. Open **VS Code**.
2. Open this folder: **File → Open Folder… → `central-printing-facility`**.
3. If you do not have it yet, install the **Live Server** extension
   (by Ritwick Dey): Extensions panel → search `Live Server` → Install.
4. Right-click `index.html` → **Open with Live Server**
   (or click **Go Live** in the bottom-right status bar).
5. The app opens in your browser, usually at `http://127.0.0.1:5500/`.

### Option B — open the file directly

Double-click `index.html`, or drag it into any modern browser
(Chrome, Edge, Firefox). Everything works — no server is needed.

### Option C — any static host

Copy the whole folder to any static web host. No build step and no
server-side code exist, so there is nothing to deploy.

## First use (2 minutes)

1. The app starts empty, in the **Operator** role.
2. Click **Load Sample Data** in the Job Register section to try it with
   12 realistic jobs across all five wings. Completed sample jobs are
   already deducted from stock, exactly like real ones.
3. Log a job in **Quick Job Entry**: pick a wing, requester, document,
   pages and copies — the Total Impressions and Estimated Sheets update
   live as you type. Press **Ctrl + Enter** to save.
4. Click **Switch Role** (top right) → **Supervisor / Admin** → PIN
   **`1234`** to unlock restocking, printers, export and record management.
   Change the PIN afterwards in **Printers & Settings**.

## The 14 job fields

Every job captures all of these:

| # | Field | How it works |
|---|-------|--------------|
| 1 | Job ID & Date/Time | Auto-generated, e.g. `PRT-2026-001`, incrementing cleanly per year; timestamp defaults to now and is editable |
| 2 | Wing / Branch / Dept | `Comsec & IT Wing`, `Tac Wing`, `Telecomm Wing`, `OA Wing`, `Other` — choosing Other reveals a required text box for the custom name |
| 3 | Requested By | Rank / Designation & Name, e.g. `Maj Ahmed Khan` |
| 4 | Document Title / File Name | Title plus an optional attachment — only the file name is stored, for the audit trail |
| 5 | Purpose | `Official Correspondence`, `Training Material`, `Briefing`, `SOP/Manual`, `Routine`, plus an optional Notes field |
| 6 | Paper Size | `A4`, `A3`, `Legal`, `Letter`, `Card/Photo`, `Large Format` |
| 7 | Print Mode | Colour Mode: `Black & White (B/W)` / `Colour`; Sides Mode: `Single-sided` / `Duplex (Back-to-Back)` |
| 8 | Pages per Copy | Positive whole number |
| 9 | No. of Copies | Positive whole number |
| 10 | Total Impressions / Sheets | Auto-calculated live: Impressions = Pages × Copies; Sheets = Impressions (single-sided) or `ceil(Impressions / 2)` (duplex) |
| 11 | Classification / Priority | Priority `Routine` / `Urgent` and Classification `Unclassified` / `Restricted`, with clear badges |
| 12 | Machine / Printer Used | `Heavy Photocopier 1`, `Heavy Photocopier 2`, `Color Laser`, `Plotter` — add/remove printers in Settings (Supervisor) |
| 13 | Job Status | `Pending` → `Printing` → `Completed` / `Rejected`, changeable from the form or with one-click buttons in the register |
| 14 | Operator Name | Free text with suggestions from operators already used |

Sensible defaults are pre-filled: `A4`, `Black & White (B/W)`, `Duplex`,
`Routine`, `Unclassified`, `Pending`.

## Stock — how deduction works

- Opening stock: **A4 5,000** · A3 1,000 · Legal 1,000 · Letter 1,000 ·
  Card/Photo 500 · Large Format 200 sheets.
- Sheets are deducted **only when a job becomes Completed** — never for
  Pending, Printing or Rejected jobs.
- Deduction happens **once per job**. Editing a Completed job deducts or
  returns only the difference; moving a job out of Completed returns its
  sheets; deleting a Completed job returns its sheets; changing the paper
  size of a Completed job returns the old deduction and deducts from the
  new size.
- If there is not enough stock to complete a job, completion is blocked
  with a clear message — restock first, or save the job as Pending.
- Restock per size with **+1 ream** (ream size per paper type) or any
  custom number of sheets, and set a **low-stock threshold** per size.
  When stock falls below the threshold, a warning banner appears at the
  top and the row is highlighted red.
- **Set exact stock (Supervisor):** every size has a “Set Stock” box.
  Enter the true count on hand — **0 means exactly 0: OUT OF STOCK**.
  A size at 0 shows a red OUT OF STOCK badge and a red row, the banner
  names it, the job form says “OUT OF STOCK, restock required”, and a
  job on that size cannot be Completed until it is restocked (it can
  still be saved as Pending). Stock can never go below 0, and a failed
  save never changes stock. Restocking from 0 works with +1 ream or Add.
- Restocking, thresholds, printers and quotas are **Supervisor only**.
- The opening defaults (A4 5,000, etc.) are only a starting point —
  use Set Stock on first use to enter the real count in your store room,
  including 0 for any size you do not have.

## Reports & analytics

- **Live Visual Dashboard** (interactive, updates with the filters):
  clickable Impressions-by-Wing bars (click one to filter the register
  to that wing), a B/W vs Colour donut, a Jobs-by-Day chart, and Paper
  Stock Level bars (green / amber / red).
- **Summary cards** (filtered period): jobs, total impressions, sheets
  used, B/W vs Colour split, completed / pending / printing counts.
- **Wing-wise breakdown** for all five wings: jobs, impressions, sheets
  used, B/W vs Colour, plus a **monthly impression quota** bar per wing
  (default quotas: Comsec & IT 10,000 · Tac 8,000 · Telecomm 8,000 ·
  OA 6,000 · Other 4,000 — editable by a Supervisor in Settings).
- **Filters:** Today / Last 7 Days / This Month / All Time / Custom
  From–To dates, Wing filter, Status filter, and text search across
  Job ID, Requester, Document Title, Purpose, Operator and Wing.
- **Export to Excel / CSV** (Supervisor): one click downloads a
  properly escaped `.csv` with a UTF-8 BOM so it opens cleanly in
  Microsoft Excel, containing all 14+ fields for the filtered jobs
  plus summary totals at the bottom.
- **Print Daily Register** (everyone): filters the register to Today
  and opens a clean print view (`window.print()`) with only the
  register, totals and signature lines — the form and buttons are hidden.

## Roles (lightweight local mode)

| Action | Operator | Supervisor / Admin |
|---|---:|---:|
| Log jobs, update job status, view reports | ✅ | ✅ |
| Print Daily Register | ✅ | ✅ |
| Load sample data | ✅ | ✅ |
| Restock paper, change thresholds | — | ✅ |
| Add / remove printers, change quotas & PIN | — | ✅ |
| Export to Excel / CSV, JSON backup / restore | — | ✅ |
| Delete a job, clear all records | — | ✅ |

Switch roles from the header. Supervisor needs a PIN — the default is
**`1234`**. Change it in **Printers & Settings** after first use.
The role is remembered on this computer only.

## Backup & restore

- **Backup JSON** (header, Supervisor): downloads a complete backup of
  jobs, stock, printers and settings, e.g. `CPF_Backup_2026-12-02.json`.
- **Restore JSON** (header, Supervisor): pick a backup file to replace
  the current data. Job-ID counters are rebuilt from the restored jobs
  so new IDs never collide with restored ones.
- Back up regularly — the data lives only in this browser on this PC.
  Clearing browser site data will delete it, so keep a backup file
  somewhere safe.

## Keyboard shortcuts

- **Ctrl + Enter** — save the job while typing in the form.
- **/** — jump to the register search box (when not typing in a field).

## Troubleshooting

- **The page looks unstyled:** make sure `css/style.css` is in the same
  folder structure as downloaded — open the whole folder, not just the
  HTML file copied elsewhere.
- **Data is gone after clearing browser data:** restore from your latest
  JSON backup (header → Restore JSON, Supervisor role).
- **“Not enough stock” when completing a job:** restock that paper size
  (Supervisor), reduce pages/copies, or save the job as Pending.
- **Forgot the Supervisor PIN:** the PIN is stored in the browser's
  local data; if it is lost, restore from a JSON backup made before the
  change, or clear the site data for this page in the browser and start
  fresh (default PIN `1234` returns).
- **Live Server shows a directory listing:** right-click `index.html`
  itself and choose **Open with Live Server**.

## Privacy

No data leaves this computer. There are no accounts, no tracking, no
external requests, and no server. The only file ever written is the one
you explicitly download (CSV export or JSON backup).
