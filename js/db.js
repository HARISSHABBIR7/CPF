/* ==========================================================================
   db.js — Persistence layer for the Central Printing Facility
   Primary store: IndexedDB (object stores: jobs, stock, printers, meta).
   Fallback: localStorage, used automatically when IndexedDB is unavailable
   (for example in some restricted / private browsing contexts).
   The rest of the app only uses the async CPFDB API below, so the storage
   engine can be swapped without touching any business logic.
   ========================================================================== */
(function (global) {
  'use strict';

  var DB_NAME = 'central-printing-facility';
  var DB_VERSION = 1;
  var STORES = ['jobs', 'stock', 'printers', 'meta'];
  var LS_PREFIX = 'cpf:';

  /* ---------------- localStorage fallback ---------------- */
  function lsRead(store) {
    try {
      var raw = global.localStorage.getItem(LS_PREFIX + store);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function lsWrite(store, data) {
    try { global.localStorage.setItem(LS_PREFIX + store, JSON.stringify(data)); } catch (e) { /* storage full / blocked: keep running in memory */ }
  }
  function lsAll(store) {
    var obj = lsRead(store);
    return Object.keys(obj).map(function (k) { return obj[k]; });
  }

  var fallback = {
    getAll: function (store) { return Promise.resolve(lsAll(store)); },
    get: function (store, key) { return Promise.resolve(lsRead(store)[String(key)] || null); },
    put: function (store, value) {
      var obj = lsRead(store);
      var key = value.id !== undefined ? value.id : value.key;
      obj[String(key)] = value;
      lsWrite(store, obj);
      return Promise.resolve(value);
    },
    remove: function (store, key) {
      var obj = lsRead(store);
      delete obj[String(key)];
      lsWrite(store, obj);
      return Promise.resolve();
    },
    clear: function (store) { lsWrite(store, {}); return Promise.resolve(); }
  };

  /* ---------------- IndexedDB ---------------- */
  var dbPromise = null;

  function openIndexedDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!('indexedDB' in global)) { reject(new Error('IndexedDB not available')); return; }
      var req;
      try { req = global.indexedDB.open(DB_NAME, DB_VERSION); }
      catch (e) { reject(e); return; }
      req.onupgradeneeded = function (event) {
        var db = event.target.result;
        STORES.forEach(function (name) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        });
      };
      req.onsuccess = function (event) { resolve(event.target.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
      req.onblocked = function () { reject(new Error('IndexedDB open blocked')); };
    });
    return dbPromise;
  }

  function idbTx(store, mode, run) {
    return openIndexedDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx, os;
        try {
          tx = db.transaction(store, mode);
          os = tx.objectStore(store);
        } catch (e) { reject(e); return; }
        var result;
        try { result = run(os); } catch (e) { reject(e); return; }
        if (result && typeof result.then === 'function') {
          result.then(resolve, reject);
          return;
        }
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB transaction failed')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB transaction aborted')); };
      });
    });
  }

  function requestToPromise(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB request failed')); };
    });
  }

  var indexed = {
    getAll: function (store) { return idbTx(store, 'readonly', function (os) { return requestToPromise(os.getAll()); }); },
    get: function (store, key) { return idbTx(store, 'readonly', function (os) { return requestToPromise(os.get(key)); }); },
    put: function (store, value) {
      return idbTx(store, 'readwrite', function (os) {
        return requestToPromise(os.put(value)).then(function () { return value; });
      });
    },
    remove: function (store, key) { return idbTx(store, 'readwrite', function (os) { return requestToPromise(os.delete(key)); }); },
    clear: function (store) { return idbTx(store, 'readwrite', function (os) { return requestToPromise(os.clear()); }); }
  };

  /* ---------------- Public API: pick IndexedDB, fall back silently -------- */
  var engine = null;
  var enginePromise = openIndexedDB()
    .then(function () { engine = indexed; return engine; })
    .catch(function () { engine = fallback; return engine; });

  function ready() { return enginePromise; }

  function withEngine(fn) {
    return enginePromise.then(function () { return fn(engine); });
  }

  global.CPFDB = {
    ready: ready,
    getAll: function (store) { return withEngine(function (e) { return e.getAll(store); }); },
    get: function (store, key) { return withEngine(function (e) { return e.get(store, key); }); },
    put: function (store, value) { return withEngine(function (e) { return e.put(store, value); }); },
    remove: function (store, key) { return withEngine(function (e) { return e.remove(store, key); }); },
    clear: function (store) { return withEngine(function (e) { return e.clear(store); }); },
    /* Save a whole collection in one go (used for stock / printers / meta). */
    putAll: function (store, values) {
      return withEngine(function (e) {
        return e.clear(store).then(function () {
          return values.reduce(function (p, v) { return p.then(function () { return e.put(store, v); }); }, Promise.resolve());
        });
      });
    }
  };
})(window);
