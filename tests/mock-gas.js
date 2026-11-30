/* Mock ของ Google Apps Script services สำหรับทดสอบ/เดโม (ทำงานได้ทั้ง Node และเบราว์เซอร์) */
(function (G) {
  var LS = null;
  try { if (G.localStorage && G.__MOCK_PERSIST__) LS = G.localStorage; } catch (e) {}
  var KEY = 'mockgas_db_v3';
  var DB = { sheets: {}, order: [], props: {} };
  if (LS) { try { var raw = LS.getItem(KEY); if (raw) DB = JSON.parse(raw); } catch (e) {} }
  function save() { if (LS) try { LS.setItem(KEY, JSON.stringify(DB)); } catch (e) {} }
  G.__mockReset = function () { DB = { sheets: {}, order: [], props: {} }; save(); };
  G.__mockDB = function () { return DB; };

  function Range(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
  Range.prototype.getValues = function () {
    var out = [], data = DB.sheets[this.sh.name].data;
    for (var i = 0; i < this.nr; i++) {
      var row = [], src = data[this.r - 1 + i] || [];
      for (var j = 0; j < this.nc; j++) { var v = src[this.c - 1 + j]; row.push(v === undefined ? '' : v); }
      out.push(row);
    }
    return out;
  };
  Range.prototype.setValues = function (vals) {
    if (vals.length !== this.nr || vals[0].length !== this.nc) throw new Error('Range dimension mismatch');
    var s = DB.sheets[this.sh.name];
    if (this.r - 1 + this.nr > s.maxRows) throw new Error('Range out of bounds');
    for (var i = 0; i < this.nr; i++) {
      var row = s.data[this.r - 1 + i] = s.data[this.r - 1 + i] || [];
      for (var j = 0; j < this.nc; j++) row[this.c - 1 + j] = vals[i][j];
    }
    save(); return this;
  };
  Range.prototype.clearContent = function () {
    var s = DB.sheets[this.sh.name];
    for (var i = 0; i < this.nr; i++) { var row = s.data[this.r - 1 + i]; if (row) for (var j = 0; j < this.nc; j++) row[this.c - 1 + j] = ''; }
    save(); return this;
  };
  ['setNumberFormat', 'setFontWeight', 'setBackground'].forEach(function (m) { Range.prototype[m] = function () { return this; }; });

  function Sheet(name) { this.name = name; }
  Sheet.prototype.getRange = function (r, c, nr, nc) {
    nr = nr || 1; nc = nc || 1;
    if (r < 1 || r - 1 + nr > DB.sheets[this.name].maxRows) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    return new Range(this, r, c, nr, nc);
  };
  Sheet.prototype.getLastRow = function () {
    var d = DB.sheets[this.name].data;
    for (var i = d.length - 1; i >= 0; i--) if (d[i] && d[i].some(function (v) { return v !== '' && v !== undefined; })) return i + 1;
    return 0;
  };
  Sheet.prototype.getMaxRows = function () { return DB.sheets[this.name].maxRows; };
  Sheet.prototype.insertRowsAfter = function (after, n) { DB.sheets[this.name].maxRows += n; save(); };
  Sheet.prototype.setFrozenRows = function () {};

  var SS = {
    getId: function () { return 'mock-sheet'; }, getUrl: function () { return 'https://docs.google.com/spreadsheets/d/mock-sheet'; },
    getSheetByName: function (n) { return DB.sheets[n] ? new Sheet(n) : null; },
    insertSheet: function (n) { DB.sheets[n] = { data: [], maxRows: 1000 }; DB.order.push(n); save(); return new Sheet(n); }
  };
  G.SpreadsheetApp = { getActiveSpreadsheet: function () { return G.__MOCK_STANDALONE__ ? null : SS; }, openById: function () { return SS; }, create: function () { return SS; }, flush: function () {} };

  var Props = {
    getProperty: function (k) { return DB.props[k] === undefined ? null : DB.props[k]; },
    setProperty: function (k, v) { DB.props[k] = String(v); save(); return Props; },
    deleteProperty: function (k) { delete DB.props[k]; save(); return Props; },
    getProperties: function () { return JSON.parse(JSON.stringify(DB.props)); }
  };
  G.PropertiesService = { getScriptProperties: function () { return Props; } };

  var cache = {};
  G.CacheService = { getScriptCache: function () { return {
    get: function (k) { var c = cache[k]; return c && c.exp > Date.now() ? c.v : null; },
    put: function (k, v, sec) { cache[k] = { v: String(v), exp: Date.now() + (sec || 600) * 1000 }; },
    remove: function (k) { delete cache[k]; }
  }; } };
  G.LockService = { getScriptLock: function () { return { tryLock: function () { return true; }, waitLock: function () {}, releaseLock: function () {} }; } };
  G.Session = { getScriptTimeZone: function () { return 'Asia/Bangkok'; } };
  G.Logger = { log: function () { if (G.console) console.log.apply(console, arguments); } };

  function utf8(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { c = 0x10000 + ((c - 0xd800) << 10) + (str.charCodeAt(++i) - 0xdc00); }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return out;
  }
  var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  function sha256(bytes) {
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var l = bytes.length, m = bytes.slice(); m.push(0x80);
    while (m.length % 64 !== 56) m.push(0);
    var bits = l * 8; for (var i = 7; i >= 0; i--) m.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 255);
    var w = new Array(64);
    for (var o = 0; o < m.length; o += 64) {
      for (i = 0; i < 16; i++) w[i] = (m[o + i * 4] << 24) | (m[o + i * 4 + 1] << 16) | (m[o + i * 4 + 2] << 8) | m[o + i * 4 + 3];
      for (i = 16; i < 64; i++) {
        var s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        var t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = [];
    H.forEach(function (x) { for (var s = 24; s >= 0; s -= 8) { var v = (x >>> s) & 255; out.push(v > 127 ? v - 256 : v); } });
    return out;
  }
  function ror(x, n) { return (x >>> n) | (x << (32 - n)); }
  G.__sha256hex = function (s) { return sha256(utf8(s)).map(function (b) { return ((b + 256) & 255).toString(16).padStart(2, '0'); }).join(''); };

  G.Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    computeDigest: function (alg, str) { return sha256(utf8(String(str))); },
    getUuid: function () {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
    },
    formatDate: function (d) { return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  };
  G.HtmlService = { XFrameOptionsMode: { ALLOWALL: 1 }, createHtmlOutputFromFile: function () { throw new Error('No HTML file named Index was found.'); } };
  G.ContentService = {
    MimeType: { JSON: 'application/json', TEXT: 'text/plain' },
    createTextOutput: function (t) { var o = { _t: String(t || ''), _m: 'text/plain' };
      o.setMimeType = function (m) { o._m = m; return o; }; o.getContent = function () { return o._t; }; o.setContent = function (x) { o._t = x; return o; }; return o; }
  };

  /* google.script.run shim */
  function runner(ok, bad) {
    return new Proxy({}, { get: function (_, name) {
      if (name === 'withSuccessHandler') return function (f) { return runner(f, bad); };
      if (name === 'withFailureHandler') return function (f) { return runner(ok, f); };
      return function () {
        var args = JSON.parse(JSON.stringify(Array.prototype.slice.call(arguments)));
        setTimeout(function () {
          try {
            G._memo = {};
            if (typeof G[name] !== 'function') throw new Error('Unknown function ' + name);
            var r = G[name].apply(null, args);
            r = r === undefined ? null : JSON.parse(JSON.stringify(r));
            ok && ok(r);
          } catch (e) { bad && bad(e); }
        }, G.__MOCK_DELAY__ || 60);
      };
    } });
  }
  G.google = { script: { run: runner(null, null) } };
})(typeof window !== 'undefined' ? window : globalThis);
