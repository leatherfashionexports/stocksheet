/****************************************************************
 * LEATHER FASHION EXPORTS — STOCK IN  (version 2)
 *
 * ONE FILE. In Apps Script: select all, paste this over it, Save.
 * Run SETUP_runOnce once (it explains itself in the log).
 * Then Deploy > Manage deployments > pencil > Version: New version
 * > Deploy. The link stays the same. Paste that link into APP_URL
 * below, Save, and deploy a New version once more.
 *
 * What it can change: ONE size cell per scan, nothing else.
 * Never: article names, TOTAL, photos, your notes, rows or tabs.
 ****************************************************************/

var VERSION   = '2.0.0';
var SHEET_ID  = '10wlQ1tAGUeXcBkj657TUQY3l9V_UKr7p0-IePiM0Ay4';
var OPERATORS = ['Atul', 'Krishna', 'Nitin', 'Saurabh'];  // the only names the app accepts
var APP_URL   = 'https://script.google.com/macros/s/AKfycbxv-3hIFusRyJtzbrkslgo84DkK7PBLm-bWkSRbB21vY9Z48qp8Z0-SUmDuDISZirn0/exec';      // your link under "Web app", ending in /exec (Deploy > Manage deployments > copy). NOT the "Library" link.
var SCANNER_URL = 'https://leatherfashionexports.github.io/stocksheet/';    // the scanner page's address once it is online (SETUP step 2), e.g. 'https://yourname.github.io/stock-in/'
var TZ        = 'Asia/Kolkata';
var MAX_QTY   = 500;     // most pairs one scan may add
var MAX_BATCH = 100;     // scans per request
var BACKUP_KEEP = 14;    // daily backups kept in "LFE Stock Backups"
var LEGACY_REQUIRE_PIN = true;  // only for the old desktop panel

/* Kept as the FIRST function on purpose: Apps Script's Run menu starts on the
   first one, so pressing Run does the setup. Safe to run again at any time. */
function SETUP_runOnce() {
  var ss = ss_();
  mapClear_();
  Logger.log('Stock sheet: ' + ss.getName());
  var book = readBook_(ss), cells = 0, arts = 0, count = {};
  book.forEach(function (t) {
    cells += t.rows.length * t.sizes.length; arts += t.rows.length;
    t.rows.forEach(function (r) { var k = key_(r.article); count[k] = (count[k] || []); count[k].push(t.tab + ' row ' + r.row); });
    Logger.log('  ' + t.tab + ': sizes ' + t.sizes.join(',') + ', ' + t.rows.length + ' articles');
  });
  Logger.log('Articles: ' + arts + '   Stock cells: ' + cells);
  for (var k in count) if (count[k].length > 1) Logger.log('  DUPLICATE (scans refused until fixed): ' + k + ' -> ' + count[k].join(', '));

  var log;
  try { log = logOpen_(true); }
  catch (e) {                                        // log file deleted: start a fresh one, on purpose
    PropertiesService.getScriptProperties().deleteProperty('logId_' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM'));
    log = logOpen_(true);
    Logger.log('Old log file could not be opened, so a new one was started.');
  }
  Logger.log('Stock-in log: ' + log.ss.getUrl());

  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyBackup'; });
  if (!has) ScriptApp.newTrigger('dailyBackup').timeBased().everyDays(1).atHour(6).inTimezone(TZ).create();
  Logger.log('Daily backup at 06:00 India time: ' + (has ? 'already on' : 'turned on'));
  var b = backupIfDue_();
  Logger.log('Backup today: ' + (b ? 'made now' : (PropertiesService.getScriptProperties().getProperty('backupError') || 'already done')));

  if (APP_URL && /^https:\/\/script\.google\.com\/.+\/exec$/.test(APP_URL)) {
    Logger.log('App link: ' + APP_URL);
    if (!SCANNER_URL) Logger.log('NEXT STEP for the live camera: put the scanner page online (SETUP.md step 2), paste its address into SCANNER_URL at the top, Save, run this again.');
    else if (!scannerUrl_()) Logger.log('SCANNER_URL at the top must start with https:// (for example https://yourname.github.io/stock-in/). Fix it, Save, run again.');
    else Logger.log('TEAM LINK (send this to each phone, open it in Chrome): ' + teamLink_());
  }
  else if (APP_URL) Logger.log('APP_URL at the top does not look like a web app link (it must end in /exec; copy the one under "Web app", not "Library"). Fix it, Save, run again.');
  else Logger.log('NEXT STEP: Deploy > Manage deployments, copy the web app link (ends in /exec), paste it into APP_URL at the top, Save, then Deploy a New version. Google\'s own lookup gave: ' + (appUrl_() || 'nothing'));
  Logger.log('Operators: ' + OPERATORS.join(', '));
}

/* ===== SHARED RESOLVER — identical code runs on the server and on the phone ===== */
var SKU_RE = /^([A-Za-z0-9]+)_([A-Za-z][A-Za-z ]*)_([0-9]{1,2})$/;

function norm_(s) { return String(s == null ? '' : s).trim().toUpperCase().replace(/\s+/g, ' '); }
function key_(s) { return norm_(s).replace(/[\s_]+/g, ''); }
function sizeKey_(s) {
  var t = String(s == null ? '' : s).trim();
  return /^\d+$/.test(t) ? String(parseInt(t, 10)) : t.toUpperCase();
}

/* A scan is either the SKU text (barcode, or QR holding the SKU) or older QR JSON. */
function parseSku_(raw) {
  var s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f]/g, '').trim();
  if (s.charAt(0) === '{') {
    try {
      var j = JSON.parse(s);
      s = j.sku ? String(j.sku) : (j.article && j.colour && j.size ? j.article + '_' + j.colour + '_' + j.size : '');
    } catch (e) { return null; }
  }
  var m = SKU_RE.exec(s.replace(/\s+/g, ' ').trim());
  if (!m) return null;
  return { article: m[1].toUpperCase(), colour: m[2].trim().toUpperCase(), size: sizeKey_(m[3]) };
}
function canon_(p) { return p.article + '_' + p.colour + '_' + p.size; }

/* tabs: [{tab, sizes:[...], rows:[{article,row,qty}]}] -> key -> [{t, r}] */
function indexTabs_(tabs) {
  var idx = {};
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    for (var j = 0; j < t.rows.length; j++) {
      var k = key_(t.rows[j].article);
      (idx[k] = idx[k] || []).push({ t: t, r: t.rows[j] });
    }
  }
  return idx;
}

function euHint_(size, sizes) {
  var n = parseInt(size, 10);
  if (isNaN(n) || n < 30) return '';
  var women = sizes.length && parseInt(sizes[0], 10) <= 5 && parseInt(sizes[sizes.length - 1], 10) <= 9;
  var uk = n - (women ? 33 : 34);
  return 'Size ' + n + ' looks like an EU size; this sheet uses UK sizes' +
    (sizes.indexOf(String(uk)) >= 0 ? ' (EU ' + n + ' = UK ' + uk + ')' : '') + '.';
}

/* spec: {sku} from a scan, or {article,size} from a tap in Search.
   Most specific match first (article+colour, then article). Never guesses:
   a size the tab lacks, or an article on two rows, is refused. */
function resolve_(idx, spec) {
  var tries, size, art;
  if (spec && spec.sku != null) {
    var p = parseSku_(spec.sku);
    if (!p) return { ok: false, code: 'BAD_SKU' };
    tries = [{ k: key_(p.article + p.colour), by: 'article+colour' }, { k: key_(p.article), by: 'article' }];
    size = p.size; art = p.article;
  } else if (spec && spec.article != null && spec.size != null) {
    tries = [{ k: key_(spec.article), by: 'exact' }];
    size = sizeKey_(spec.size); art = norm_(spec.article);
  } else {
    return { ok: false, code: 'BAD_SPEC' };
  }
  for (var i = 0; i < tries.length; i++) {
    var hits = idx[tries[i].k];
    if (!hits || !hits.length) continue;
    var withSize = [];
    for (var h = 0; h < hits.length; h++) if (hits[h].t.sizes.indexOf(size) >= 0) withSize.push(hits[h]);
    if (!withSize.length) {
      return { ok: false, code: 'SIZE_NOT_IN_TAB', size: size, tab: hits[0].t.tab,
               sizes: hits[0].t.sizes.slice(), hint: euHint_(size, hits[0].t.sizes) };
    }
    if (withSize.length > 1) {
      var where = [];
      for (var w = 0; w < withSize.length; w++) where.push(withSize[w].t.tab + ' row ' + withSize[w].r.row);
      return { ok: false, code: 'AMBIGUOUS', matches: where };
    }
    var m0 = withSize[0];
    return { ok: true, t: m0.t, r: m0.r, size: size, si: m0.t.sizes.indexOf(size), by: tries[i].by };
  }
  return { ok: false, code: 'NOT_IN_SHEET', article: art };
}
/* ===== END SHARED ===== */

/* ---------------- reading the stock sheet ---------------- */
var SIZE_MIN = 3, SIZE_MAX = 14, HEADER_SCAN_ROWS = 30;

function ss_() { return SpreadsheetApp.openById(SHEET_ID); }

function sizeVal_(v) {
  if (typeof v === 'number') return (v % 1 === 0 && v >= SIZE_MIN && v <= SIZE_MAX) ? v : null;
  var s = String(v == null ? '' : v).trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  var n = parseInt(s, 10);
  return (n >= SIZE_MIN && n <= SIZE_MAX) ? n : null;
}

/* Finds the size header (sizes always rise left to right), the article
   column (cells with digits, left of the sizes) and every article row.
   Works out each tab on its own, so new tabs and rows need no change. */
function layout_(data) {
  var best = null, lim = Math.min(data.length, HEADER_SCAN_ROWS);
  for (var r = 0; r < lim; r++) {
    var cols = [], sizes = [], prev = -1, rising = true;
    for (var c = 0; c < data[r].length; c++) {
      var n = sizeVal_(data[r][c]);
      if (n === null) continue;
      if (n <= prev) { rising = false; break; }
      prev = n; cols.push(c); sizes.push(String(n));
    }
    if (rising && sizes.length >= 3 && (!best || sizes.length > best.sizes.length))
      best = { headerRow: r, sizeCols: cols, sizes: sizes };
  }
  if (!best) return null;
  var artCol = -1, bestCount = 0;
  for (var c2 = 0; c2 < best.sizeCols[0]; c2++) {
    var count = 0;
    for (var r2 = best.headerRow + 1; r2 < data.length; r2++)
      if (/\d/.test(String(data[r2][c2] == null ? '' : data[r2][c2]))) count++;
    if (count > bestCount) { bestCount = count; artCol = c2; }
  }
  if (artCol < 0) return null;
  var rows = [];
  for (var r3 = best.headerRow + 1; r3 < data.length; r3++) {
    var raw = String(data[r3][artCol] == null ? '' : data[r3][artCol]).trim();
    if (!raw || !/\d/.test(raw) || /^total$/i.test(raw)) continue;
    var qty = [];
    for (var i = 0; i < best.sizeCols.length; i++) {
      var cell = data[r3][best.sizeCols[i]];
      var q = typeof cell === 'number' ? cell : parseFloat(String(cell).trim());
      qty.push(isNaN(q) ? 0 : q);
    }
    rows.push({ article: raw, row: r3 + 1, qty: qty });
  }
  return { headerRow: best.headerRow, sizeCols: best.sizeCols, sizes: best.sizes, artCol: artCol, rows: rows };
}

function readBook_(ss) {
  var out = [], sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var sh = sheets[i], data = sh.getDataRange().getValues(), L = layout_(data);
    if (!L || !L.rows.length) continue;           // empty or non-stock tabs are skipped, never touched
    L.tab = sh.getName(); L.sheet = sh;
    out.push(L);
  }
  return out;
}

function colLetter_(c) {           // 0-based column -> A1 letters
  var s = '', n = c + 1;
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
function numOrNull_(v) {
  if (v === '' || v === null || v === undefined) return 0;
  if (typeof v === 'number') return v;
  var t = String(v).trim();
  return /^-?\d+(\.\d+)?$/.test(t) ? parseFloat(t) : null;
}

/* Independent second check on fresh data, separate from resolve_: the
   cell must sit in a size column under the right size, on a real
   article row with the right article, hold a number, and no formula. */
function guardCell_(fresh, freshFormulas, L, target) {
  if (!L) return 'TAB_LAYOUT_UNREADABLE';
  var ci = L.sizeCols.indexOf(target.col);
  if (ci < 0) return 'NOT_A_SIZE_COLUMN';
  if (L.sizes[ci] !== target.size) return 'CONFLICT';
  var rowOk = false;
  for (var i = 0; i < L.rows.length; i++)
    if (L.rows[i].row === target.row && key_(L.rows[i].article) === key_(target.article)) { rowOk = true; break; }
  if (!rowOk) return 'CONFLICT';                   // rows moved since the first read: retry
  var f = freshFormulas[target.row - 1] && freshFormulas[target.row - 1][target.col];
  if (f) return 'CELL_HAS_FORMULA';
  if (numOrNull_(fresh[target.row - 1][target.col]) === null) return 'CELL_NOT_NUMERIC';
  return null;
}

/* ---------------- the batch engine ---------------- */
var RETRYABLE = { BUSY: 1, CONFLICT: 1, SERVER_ERROR: 1 };

function canonOperator_(name) {
  var n = String(name == null ? '' : name).trim().toLowerCase();
  for (var i = 0; i < OPERATORS.length; i++) if (OPERATORS[i].toLowerCase() === n) return OPERATORS[i];
  return null;
}
function specStr_(spec) { return spec.sku != null ? String(spec.sku) : '@' + spec.article + '|' + spec.size; }
function specFrom_(s) {
  s = String(s || '');
  if (s.charAt(0) === '@') { var b = s.indexOf('|'); return { article: s.substring(1, b), size: s.substring(b + 1) }; }
  return { sku: s };
}

/* Where every article sits, kept for a few minutes so most saves read only
   the tab they write to. It is only a hint: every write is checked again on
   a fresh read of its own tab (guardCell_), and anything that does not match
   (a moved row, a new article, a new column) makes the save start over from
   a full read of every tab. */
var MAP_TTL = 300;   // seconds
var STALE_CODES = { NOT_IN_SHEET: 1, SIZE_NOT_IN_TAB: 1, AMBIGUOUS: 1 };
function mapKey_() { return 'map2:' + SHEET_ID; }
function mapPut_(book) {
  try {
    var m = book.map(function (t) {
      return { tab: t.tab, sizes: t.sizes, sizeCols: t.sizeCols, rows: t.rows.map(function (r) { return [r.article, r.row]; }) };
    });
    CacheService.getScriptCache().put(mapKey_(), JSON.stringify(m), MAP_TTL);
  } catch (e) {}
}
function mapGet_() {
  try {
    var c = CacheService.getScriptCache().get(mapKey_());
    if (!c) return null;
    var book = JSON.parse(c).map(function (t) {
      return { tab: t.tab, sizes: t.sizes, sizeCols: t.sizeCols, sheet: null,
               rows: t.rows.map(function (r) { return { article: r[0], row: r[1], qty: [] }; }) };
    });
    book.hint = true;
    return book;
  } catch (e) { return null; }
}
function mapClear_() { try { CacheService.getScriptCache().remove(mapKey_()); } catch (e) {} }

/* nops: [{id, kind:'IN'|'UNDO'|'DELTA'|'SET', spec, qty, delta, set, undoOf}]
   Runs under the script lock. Plans every op (locate, fresh read of the tabs
   it touches, guard, compute in scan order), then writes each changed cell
   once. A plan built on an old map, or spoiled by someone editing the sheet
   at that moment, is thrown away and rebuilt once from a full read. Retries
   of the same op id are never applied twice (cache, then the log). */
function runBatch_(nops, user, device, resend) {
  var now = new Date();
  var backupId = backupIfDue_();
  var ss = ss_();
  var log = null;
  try { log = logOpen_(true); } catch (e) { log = null; }
  var cache = CacheService.getScriptCache();

  var ids = [], undoIds = [];
  for (var a = 0; a < nops.length; a++) {
    if (nops[a].id) ids.push(nops[a].id);
    if (nops[a].undoOf) undoIds.push(nops[a].undoOf);
  }
  var known = cacheRecords_(cache, ids.concat(undoIds));
  var undone0 = cacheUndone_(cache, undoIds);
  var needLog = resend;
  for (var u = 0; u < undoIds.length; u++) if (!known[undoIds[u]]) needLog = true;
  if (needLog && log) mergeFromLog_(log, ids.concat(undoIds), known, undone0);

  var book = mapGet_();
  if (!book) { book = readBook_(ss); mapPut_(book); }
  var plan = plan_(ss, book, nops, known, undone0);
  if (plan.stale) {
    book = readBook_(ss); mapPut_(book);
    plan = plan_(ss, book, nops, known, undone0);
  }
  var res = plan.res;
  for (var sd in plan.sameBatchDup) {
    var first = plan.sameBatchDup[sd];
    res[sd] = dupResult_(nops[sd], recordOf_(nops[first], res[first], user, now));
  }

  /* write each changed cell once */
  for (var dk in plan.dirty) {
    var d = plan.dirty[dk];
    plan.touched[d.tab].sheet.getRange(d.row, d.col + 1).setValue(d.value);
  }
  SpreadsheetApp.flush();

  /* remember outcomes: cache first (fast, guards retries), then the log */
  var putMap = {}, logRows = [];
  for (var x = 0; x < nops.length; x++) {
    var rr = res[x], oo = nops[x];
    if (!rr || rr.dup) continue;
    if (!rr.ok && RETRYABLE[rr.code]) continue;   // will be tried again: remember nothing yet
    var rec = recordOf_(oo, rr, user, now);
    if (oo.id) putMap['op:' + oo.id] = JSON.stringify(rec);
    if (oo.kind === 'UNDO' && rr.ok) putMap['undone:' + oo.undoOf] = '1';
    logRows.push(logRow_(oo, rr, user, device, now));
  }
  try { cache.putAll(putMap, 21600); } catch (e) {}
  var logWarning = null;
  if (logRows.length) {
    try { if (!log) log = logOpen_(true); logAppend_(log, logRows); }
    catch (e) { logWarning = 'Stock saved, but the log sheet could not be written. Tell the supervisor (run SETUP_runOnce).'; }
  }
  return { results: res, backupId: backupId, logWarning: logWarning };
}

function plan_(ss, book, nops, known, undone0) {
  var idx = indexTabs_(book), undone = {}, k;
  for (k in undone0) undone[k] = undone0[k];
  var res = new Array(nops.length), batchIds = {}, targets = new Array(nops.length), touched = {}, sameBatchDup = {}, stale = false;

  /* pass 1: locate */
  for (var i = 0; i < nops.length; i++) {
    var o = nops[i];
    if (o.id && known[o.id]) { res[i] = dupResult_(o, known[o.id]); continue; }
    if (o.id && batchIds[o.id] !== undefined) { sameBatchDup[i] = batchIds[o.id]; continue; }
    if (o.id) batchIds[o.id] = i;
    if (o.kind === 'UNDO') {
      var inBatch = batchIds[o.undoOf] !== undefined && batchIds[o.undoOf] < i ? batchIds[o.undoOf] : -1;
      var orig = inBatch >= 0 ? null : known[o.undoOf];
      if (inBatch < 0 && !orig) { res[i] = failRes_(o, 'UNDO_NOT_FOUND'); continue; }
      if (orig && (orig.kind !== 'IN' || !orig.ok)) { res[i] = failRes_(o, 'UNDO_NOT_ALLOWED'); continue; }
      if (inBatch >= 0 && nops[inBatch].kind !== 'IN') { res[i] = failRes_(o, 'UNDO_NOT_ALLOWED'); continue; }
      if (undone[o.undoOf]) { res[i] = failRes_(o, 'ALREADY_UNDONE'); continue; }
      o.dependsOn = inBatch;
      o.spec = inBatch >= 0 ? nops[inBatch].spec : specFrom_(orig.spec);
      o.qty = inBatch >= 0 ? nops[inBatch].qty : orig.qty;
      undone[o.undoOf] = true;                    // reserved; released below if it fails
    }
    var r = resolve_(idx, o.spec);
    if (!r.ok) {
      if (book.hint && STALE_CODES[r.code]) stale = true;
      res[i] = failRes_(o, r.code, r);
      if (o.kind === 'UNDO') undone[o.undoOf] = false;
      continue;
    }
    targets[i] = { tab: r.t.tab, row: r.r.row, col: r.t.sizeCols[r.si], size: r.size, article: r.r.article, by: r.by };
    touched[r.t.tab] = r.t;
  }

  /* pass 2: fresh read of the touched tabs, guard, compute in scan order */
  var fresh = {}, running = {}, dirty = {};
  for (var tn in touched) {
    var sh = touched[tn].sheet || ss.getSheetByName(tn);
    if (!sh) { fresh[tn] = null; continue; }
    touched[tn].sheet = sh;
    var rng = sh.getDataRange(), fv = rng.getValues();
    fresh[tn] = { v: fv, f: rng.getFormulas(), L: layout_(fv) };
  }
  for (var j = 0; j < nops.length; j++) {
    var tg = targets[j];
    if (!tg) continue;
    var op = nops[j];
    if (op.kind === 'UNDO' && op.dependsOn >= 0 && !(res[op.dependsOn] && res[op.dependsOn].ok)) {
      res[j] = failRes_(op, 'UNDO_NOT_ALLOWED'); undone[op.undoOf] = false; continue;
    }
    var F = fresh[tg.tab], bad = F ? guardCell_(F.v, F.f, F.L, tg) : 'CONFLICT';
    if (!bad && onTwoRows_(F.L, tg.article)) bad = 'CONFLICT';   // a copy of the row appeared: decide on a full read
    if (bad) {
      stale = true;
      res[j] = failRes_(op, bad, { tab: tg.tab });
      if (op.kind === 'UNDO') undone[op.undoOf] = false;
      continue;
    }
    var ck = tg.tab + '|' + tg.row + '|' + tg.col;
    var before = running[ck] !== undefined ? running[ck] : numOrNull_(F.v[tg.row - 1][tg.col]);
    var after;
    if (op.kind === 'IN') after = before + op.qty;
    else if (op.kind === 'UNDO') after = before - op.qty;
    else if (op.kind === 'DELTA') after = before + op.delta;
    else after = op.set;
    if (after < 0) {
      res[j] = failRes_(op, 'WOULD_GO_NEGATIVE', { current: before, tab: tg.tab });
      if (op.kind === 'UNDO') undone[op.undoOf] = false;
      continue;
    }
    running[ck] = after;
    dirty[ck] = { tab: tg.tab, row: tg.row, col: tg.col, value: after };
    res[j] = { id: op.id || null, ok: true, kind: op.kind, tab: tg.tab, cell: colLetter_(tg.col) + tg.row,
               article: tg.article, size: tg.size, qty: op.qty || null, delta: after - before,
               before: before, after: after, by: tg.by };
  }
  return { res: res, dirty: dirty, touched: touched, sameBatchDup: sameBatchDup, stale: stale };
}
function onTwoRows_(L, article) {
  var k = key_(article), n = 0;
  for (var i = 0; i < L.rows.length; i++) if (key_(L.rows[i].article) === k && ++n > 1) return true;
  return false;
}

function recordOf_(o, r, user, now) {
  return { id: o.id || null, kind: o.kind, ok: !!(r && r.ok), code: r && !r.ok ? r.code : null,
           spec: o.spec ? specStr_(o.spec) : '', qty: o.kind === 'IN' || o.kind === 'UNDO' ? o.qty : (r && r.ok ? r.delta : null),
           tab: r ? r.tab || null : null, cell: r ? r.cell || null : null, article: r ? r.article || null : null,
           size: r ? r.size || null : null, before: r && r.ok ? r.before : null, after: r && r.ok ? r.after : null,
           user: user, t: now.getTime() };
}
function dupResult_(o, k) {
  return { id: o.id, ok: k.ok, dup: true, code: k.code || undefined, msg: k.code ? (MESSAGES[k.code] || k.code) : undefined,
           kind: k.kind, tab: k.tab, cell: k.cell, article: k.article, size: k.size, qty: k.qty,
           delta: k.ok && k.before != null ? k.after - k.before : null, before: k.before, after: k.after };
}
var MESSAGES = {
  BAD_SKU: 'Not a stock barcode.',
  BAD_SPEC: 'Nothing to add.',
  BAD_QTY: 'Quantity must be 1 to ' + MAX_QTY + '.',
  NOT_IN_SHEET: 'This article is not in the stock sheet yet.',
  SIZE_NOT_IN_TAB: 'That size does not exist for this article.',
  AMBIGUOUS: 'This article is on more than one row. Fix the sheet so each row is unique.',
  CELL_HAS_FORMULA: 'That size cell has a formula, so it was left alone.',
  CELL_NOT_NUMERIC: 'That size cell holds text, not a number.',
  NOT_A_SIZE_COLUMN: 'Blocked: not a size cell.',
  TAB_LAYOUT_UNREADABLE: 'That tab layout changed. Try again.',
  CONFLICT: 'The sheet changed while saving. Retrying.',
  WOULD_GO_NEGATIVE: 'Stock is already lower than that, so it was not reduced.',
  UNDO_NOT_FOUND: 'That scan is too old to undo here. Fix it in the sheet.',
  UNDO_NOT_ALLOWED: 'Nothing to undo for that scan.',
  ALREADY_UNDONE: 'Already undone.'
};
function failRes_(o, code, extra) {
  var r = { id: o.id || null, ok: false, kind: o.kind, code: code, msg: MESSAGES[code] || code };
  if (extra) {
    if (extra.hint) r.msg += ' ' + extra.hint;
    if (extra.matches) r.matches = extra.matches;
    if (extra.sizes) r.sizes = extra.sizes;
    if (extra.tab) r.tab = extra.tab;
    if (extra.current !== undefined) r.current = extra.current;
  }
  return r;
}

function cacheRecords_(cache, ids) {
  var out = {};
  if (!ids.length) return out;
  var keys = ids.map(function (i) { return 'op:' + i; });
  var got = {};
  try { got = cache.getAll(keys) || {}; } catch (e) {}
  for (var k in got) { try { out[k.substring(3)] = JSON.parse(got[k]); } catch (e) {} }
  return out;
}
function cacheUndone_(cache, ids) {
  var out = {};
  if (!ids.length) return out;
  var got = {};
  try { got = cache.getAll(ids.map(function (i) { return 'undone:' + i; })) || {}; } catch (e) {}
  for (var k in got) out[k.substring(7)] = true;
  return out;
}

/* ---------------- the stock-in log (its own spreadsheet) ---------------- */
var LOG_HEAD = ['Time', 'Operator', 'Action', 'Scanned', 'Sheet article', 'Size', 'Qty', 'Tab', 'Cell',
                'Before', 'After', 'Result', 'Op ID', 'Undo of', 'Device'];
var LOG_TAIL_ROWS = 3000;

/* One log file per month ("LFE Stock-In Log 2026-12") in a folder next to the
   stock sheet: a month of scans stays far below Google's cell limit for one
   spreadsheet, and a day never spans two files. */
function logOpen_(create) {
  var props = PropertiesService.getScriptProperties();
  var month = Utilities.formatDate(new Date(), TZ, 'yyyy-MM'), key = 'logId_' + month;
  var id = props.getProperty(key), lss = null;
  if (id) lss = SpreadsheetApp.openById(id);       // if it can't open, the caller warns; never start a second file for the month
  else {
    if (!create) return null;
    lss = SpreadsheetApp.create('LFE Stock-In Log ' + month);
    try { lss.setSpreadsheetTimeZone(TZ); } catch (e) {}
    try { DriveApp.getFileById(lss.getId()).moveTo(logFolder_()); } catch (e) {}
    var first = lss.getSheets()[0];
    first.setName(month);
    first.getRange(1, 1, 1, LOG_HEAD.length).setValues([LOG_HEAD]).setFontWeight('bold');
    first.setFrozenRows(1);
    try { if (first.getMaxColumns() > LOG_HEAD.length) first.deleteColumns(LOG_HEAD.length + 1, first.getMaxColumns() - LOG_HEAD.length); } catch (e) {}
    props.setProperty(key, lss.getId());
  }
  var sh = lss.getSheetByName(month) || lss.getSheets()[0];
  return { ss: lss, sh: sh };
}
function logFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('logFolderId');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var parents = DriveApp.getFileById(SHEET_ID).getParents(), parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  var folder = parent.createFolder('LFE Stock-In Logs');
  props.setProperty('logFolderId', folder.getId());
  return folder;
}
function logRow_(o, r, user, device, now) {
  var signed = r && r.ok ? r.after - r.before
    : (o.kind === 'UNDO' ? (o.qty ? -o.qty : '') : o.kind === 'IN' ? o.qty : (o.kind === 'DELTA' ? o.delta : ''));
  return [now, user, o.kind, o.spec ? specStr_(o.spec) : '', r && r.article ? r.article : '', r && r.size ? r.size : '',
          signed, r && r.tab ? r.tab : '', r && r.cell ? r.cell : '', r && r.ok ? r.before : '', r && r.ok ? r.after : '',
          r && r.ok ? 'OK' : (r ? r.code : 'ERROR'), o.id || '', o.undoOf || '', device || ''];
}
function logAppend_(log, rows) {
  if (!log || !log.sh || !rows.length) return;
  var sh = log.sh, start = sh.getLastRow() + 1, need = start + rows.length - 1, max = sh.getMaxRows();
  if (need > max) sh.insertRowsAfter(max, Math.max(need - max, 2000));   // Sheets never writes past its last row: grow first
  sh.getRange(start, 1, rows.length, LOG_HEAD.length).setValues(rows);
}
function logTail_(log, n) {
  if (!log || !log.sh) return [];
  var last = log.sh.getLastRow();
  if (last < 2) return [];
  var first = Math.max(2, last - n + 1);
  return log.sh.getRange(first, 1, last - first + 1, LOG_HEAD.length).getValues();
}
function mergeFromLog_(log, ids, known, undone) {
  var want = {};
  for (var i = 0; i < ids.length; i++) if (!known[ids[i]]) want[ids[i]] = 1;
  var rows = logTail_(log, LOG_TAIL_ROWS);
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r], id = String(row[12] || ''), undoOf = String(row[13] || ''), ok = row[11] === 'OK';
    if (undoOf && ok) undone[undoOf] = true;
    if (id && want[id]) {
      known[id] = { id: id, kind: String(row[2]), ok: ok, code: ok ? null : String(row[11]), spec: String(row[3]),
                    qty: Math.abs(Number(row[6]) || 0), tab: String(row[7] || ''), cell: String(row[8] || ''),
                    article: String(row[4] || ''), size: String(row[5] || ''),
                    before: ok ? row[9] : null, after: ok ? row[10] : null };
    }
  }
}

/* ---------------- backups (daily, kept 14) ---------------- */
function backupIfDue_() {
  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  if (props.getProperty('lastBackup') === today || props.getProperty('backupFailedOn') === today) return null;
  try {
    var id = makeBackup_(today);
    props.setProperty('lastBackup', today);
    return id;
  } catch (e) {
    props.setProperty('backupFailedOn', today);   // don't slow every scan retrying; try again tomorrow
    props.setProperty('backupError', String(e && e.message || e));
    return null;
  }
}
function makeBackup_(today) {
  var src = DriveApp.getFileById(SHEET_ID), folder = backupFolder_(src);
  var copy = src.makeCopy('STOCK BACKUP ' + today + ' (auto)', folder);
  pruneBackups_(folder);
  return copy.getId();
}
function backupFolder_(src) {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('backupFolderId');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var parents = src.getParents(), parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  var folder = parent.createFolder('LFE Stock Backups');
  props.setProperty('backupFolderId', folder.getId());
  return folder;
}
function pruneBackups_(folder) {                     // only inside our own folder, only our own names
  var list = [], it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next(), m = /^STOCK BACKUP (\d{4}-\d{2}-\d{2}) \(auto\)$/.exec(f.getName());
    if (m && !f.isTrashed()) list.push({ d: m[1], f: f });
  }
  list.sort(function (a, b) { return a.d < b.d ? 1 : (a.d > b.d ? -1 : 0); });
  for (var i = BACKUP_KEEP; i < list.length; i++) { try { list[i].f.setTrashed(true); } catch (e) {} }
}
function dailyBackup() {                             // runs from the 06:00 trigger
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return;
  try { backupIfDue_(); } finally { lock.releaseLock(); }
}

/* ---------------- what the phone calls ---------------- */
function inventoryPayload_(book) {
  var count = {}, dup = [];
  book.forEach(function (t) { t.rows.forEach(function (r) { var k = key_(r.article); count[k] = (count[k] || 0) + 1; }); });
  for (var k in count) if (count[k] > 1) dup.push(k);
  return {
    ok: true, v: VERSION, ts: Date.now(), operators: OPERATORS, dup: dup,
    tabs: book.map(function (t) {
      return { t: t.tab, s: t.sizes, r: t.rows.map(function (r) { return [r.article, r.row, r.qty]; }) };
    })
  };
}
function apiInventory() {
  try { var book = readBook_(ss_()); mapPut_(book); return inventoryPayload_(book); }
  catch (e) { return { ok: false, code: 'SERVER_ERROR', retry: true, msg: String(e && e.message || e) }; }
}

/* req: {user, device, resend, ops:[{id, sku | article+size, qty, undoOf}]} */
function apiStockIn(req) {
  if (typeof req === 'string') { try { req = JSON.parse(req); } catch (e) { req = {}; } }
  req = req || {};
  var user = canonOperator_(req.user);
  if (!user) return { ok: false, code: 'UNKNOWN_OPERATOR', operators: OPERATORS, msg: 'Pick your name again.' };
  var raw = (req.ops || []).slice(0, MAX_BATCH), nops = [], pre = [];
  for (var i = 0; i < raw.length; i++) {
    var o = raw[i] || {}, id = String(o.id || '').substring(0, 64);
    if (!id) { pre[i] = { id: null, ok: false, code: 'BAD_SPEC', msg: MESSAGES.BAD_SPEC }; continue; }
    if (o.undoOf) { nops.push({ i: i, id: id, kind: 'UNDO', undoOf: String(o.undoOf).substring(0, 64) }); continue; }
    var qty = Number(o.qty);
    if (!(qty % 1 === 0 && qty >= 1 && qty <= MAX_QTY)) { pre[i] = { id: id, ok: false, code: 'BAD_QTY', msg: MESSAGES.BAD_QTY }; continue; }
    var spec = o.sku != null ? { sku: String(o.sku) } : (o.article != null ? { article: String(o.article), size: String(o.size) } : null);
    if (!spec) { pre[i] = { id: id, ok: false, code: 'BAD_SPEC', msg: MESSAGES.BAD_SPEC }; continue; }
    if (spec.sku != null) { var p = parseSku_(spec.sku); if (p) spec.sku = canon_(p); }
    nops.push({ i: i, id: id, kind: 'IN', spec: spec, qty: qty });
  }
  if (!nops.length) return { ok: true, v: VERSION, results: pre };
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); } catch (e) { return { ok: false, code: 'BUSY', retry: true, msg: 'Busy, retrying.' }; }
  var out;
  try { out = runBatch_(nops, user, String(req.device || '').substring(0, 24), !!req.resend); }
  catch (e) { return { ok: false, code: 'SERVER_ERROR', retry: true, msg: String(e && e.message || e) }; }
  finally { lock.releaseLock(); }
  var results = pre.slice();
  for (var j = 0; j < nops.length; j++) results[nops[j].i] = out.results[j];
  for (var k = 0; k < raw.length; k++) if (!results[k]) results[k] = { id: raw[k] && raw[k].id || null, ok: false, code: 'SERVER_ERROR', msg: 'No result.' };
  return { ok: true, v: VERSION, results: results, logWarning: out.logWarning || undefined };
}

function apiToday() {
  try {
    var log = null;
    try { log = logOpen_(false); } catch (e) { return { ok: false, code: 'LOG_UNAVAILABLE', msg: 'The stock-in log could not be opened. Run SETUP_runOnce.' }; }
    var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var by = {}, recent = [], total = 0;
    OPERATORS.forEach(function (n) { by[n] = 0; });
    var rows = log ? logTail_(log, 5000) : [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!(r[0] instanceof Date) || Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd') !== today || r[11] !== 'OK') continue;
      if (r[2] !== 'IN' && r[2] !== 'UNDO') continue;
      var q = Number(r[6]) || 0, who = String(r[1]);
      by[who] = (by[who] || 0) + q; total += q;
      recent.push({ t: Utilities.formatDate(r[0], TZ, 'HH:mm'), who: who, kind: r[2], sku: r[3], tab: r[7], qty: q, after: r[10] });
    }
    return { ok: true, date: today, total: total, by: by, recent: recent.slice(-25).reverse() };
  } catch (e) { return { ok: false, code: 'SERVER_ERROR', msg: String(e && e.message || e) }; }
}

/* ---------------- web endpoints ---------------- */
function appUrl_() {
  if (APP_URL) return APP_URL;
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; }
}
function scannerUrl_() {            // always ends in '/', or '' when not set up
  var u = String(SCANNER_URL || '').trim();
  if (!/^https:\/\/[^\s#?]+$/.test(u)) return '';
  return /\/$/.test(u) || /\.html?$/.test(u) ? u : u + '/';
}
function teamLink_() {               // the one link the team needs: the scanner page with the sheet link inside
  var s = scannerUrl_(), a = appUrl_();
  return s && a ? s + '#api=' + encodeURIComponent(a) : '';
}
function safeJson_(o) { return JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'); }

function serveApp_() {
  var cfg = { operators: OPERATORS, api: appUrl_(), v: VERSION, scanner: scannerUrl_() };
  var inject = 'window.LFE_CFG=' + safeJson_(cfg) + ';';
  var html = APP_HTML.replace('/*__CFG__*/', function () { return inject; });   // function: '$' in the page stays literal
  return HtmlService.createHtmlOutput(html)
    .setTitle('LFE Stock In')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!p.action) return serveApp_();
  if (p.action === 'ping') return json_({ ok: true, v: VERSION });
  if (p.action === 'inv') return json_(apiInventory());
  if (p.action === 'today') return json_(apiToday());
  if (p.action === 'inventory') return json_(legacyInventory_());
  if (p.action === 'resolve') return json_(legacyResolve_(p.sku));
  if (p.action === 'verify') { var err = checkPin_(p.user, p.pin); return json_(err ? { ok: false, err: err } : { ok: true, user: p.user }); }
  return json_({ ok: false, code: 'UNKNOWN_ACTION' });
}

function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, code: 'BAD_BODY' }); }
  if (body.action === 'ping') return json_({ ok: true, app: 'lfe-stock-in', v: VERSION });
  if (body.action === 'in') return json_(apiStockIn(body));
  if (body.action === 'inv') return json_(apiInventory());
  if (body.action === 'today') return json_(apiToday());
  if (body.action === 'apply' || body.action === 'publish') return json_(legacyApply_(body));
  return json_({ ok: false, code: 'UNKNOWN_ACTION' });
}

/* ---------------- setup and checks ---------------- */

function TEST_readOnly() {
  var book = readBook_(ss_()), idx = indexTabs_(book);
  Logger.log('Tabs read: ' + book.length);
  ['145_BROWN_8', '1032_GREY_7', '130_BLACK_6', '2001_BROWN_7', '9109_BROWN_7'].forEach(function (s) {
    var r = resolve_(idx, { sku: s });
    Logger.log(s + ' -> ' + (r.ok ? r.t.tab + ' ' + colLetter_(r.t.sizeCols[r.si]) + r.r.row + ' (stock ' + r.r.qty[r.si] + ')' : r.code));
  });
}

/* ---------------- old desktop panel (kept working, PIN protected) ---------------- */
var PIN_SALT = 'LFE-stock-2026';
function hashPin_(name, pin) {
  var raw = PIN_SALT + '|' + String(name).trim().toLowerCase() + '|' + String(pin).trim();
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
  return bytes.map(function (b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
}
function SETUP_setOperatorPin(name, pin) {
  if (!name || !/^[0-9]{4}$/.test(String(pin))) throw new Error('Use a name and a 4-digit PIN.');
  PropertiesService.getScriptProperties().setProperty('pin_' + String(name).trim().toLowerCase(), hashPin_(name, pin));
  Logger.log('PIN set for ' + name);
}
function SETUP_removeOperator(name) {
  PropertiesService.getScriptProperties().deleteProperty('pin_' + String(name).trim().toLowerCase());
  Logger.log('Removed ' + name);
}
function checkPin_(name, pin) {
  if (!LEGACY_REQUIRE_PIN) return null;
  if (!name) return 'NO_OPERATOR';
  var stored = PropertiesService.getScriptProperties().getProperty('pin_' + String(name).trim().toLowerCase());
  if (!stored) return 'OPERATOR_NOT_REGISTERED';
  if (!pin) return 'PIN_REQUIRED';
  return hashPin_(name, pin) === stored ? null : 'BAD_PIN';
}
function legacyInventory_() {
  var book = readBook_(ss_()), items = [], count = {};
  book.forEach(function (t) { t.rows.forEach(function (r) { var k = key_(r.article); count[k] = (count[k] || 0) + 1; }); });
  book.forEach(function (t) {
    t.rows.forEach(function (r) {
      t.sizes.forEach(function (sz, si) {
        items.push({ tab: t.tab, row: r.row, article: r.article, size: sz, qty: r.qty[si], ambiguous: count[key_(r.article)] > 1 });
      });
    });
  });
  return { ok: true, tabs: book.map(function (t) { return { tab: t.tab, sizes: t.sizes, rows: t.rows.length }; }), items: items };
}
function legacyResolve_(sku) {
  var r = resolve_(indexTabs_(readBook_(ss_())), { sku: sku });
  if (!r.ok) return { ok: false, err: r.code, matches: r.matches, size: r.size, tab: r.tab, sizes: r.sizes };
  return { ok: true, tab: r.t.tab, row: r.r.row, colIndex: r.t.sizeCols[r.si], article: r.r.article,
           size: r.size, current: r.r.qty[r.si], matchedBy: r.by };
}
function legacyApply_(body) {
  var who = String(body.user || '').substring(0, 40), pinErr = checkPin_(who, body.pin);
  if (pinErr) return { ok: false, err: pinErr };
  var ops = (body.ops || [{ sku: body.sku, delta: body.delta }]).slice(0, MAX_BATCH), nops = [];
  for (var i = 0; i < ops.length; i++) {
    var o = ops[i] || {}, isSet = o.set !== undefined && o.set !== null;
    var spec = { sku: String(o.sku || '') }, p = parseSku_(spec.sku);
    if (p) spec.sku = canon_(p);
    if (isSet) nops.push({ id: 'P-' + Utilities.getUuid(), kind: 'SET', spec: spec, set: Math.max(0, Math.round(Number(o.set) || 0)) });
    else nops.push({ id: 'P-' + Utilities.getUuid(), kind: 'DELTA', spec: spec, delta: Math.round(Number(o.delta) || 0) });
  }
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); } catch (e) { return { ok: false, err: 'BUSY' }; }
  var out;
  try { out = runBatch_(nops, who, 'panel', false); }
  catch (e) { return { ok: false, err: 'SERVER_ERROR', msg: String(e && e.message || e) }; }
  finally { lock.releaseLock(); }
  return {
    ok: true, backupCreated: out.backupId,
    results: out.results.map(function (r, i) {
      if (r.ok) return { sku: ops[i].sku, ok: true, tab: r.tab, a1: r.cell, article: r.article, size: r.size,
                         before: r.before, delta: r.after - r.before, after: r.after, mode: nops[i].kind === 'SET' ? 'SET' : 'DELTA',
                         matchedBy: r.by, user: who };
      return { sku: ops[i].sku, ok: false, err: r.code, detail: { matches: r.matches, sizes: r.sizes, tab: r.tab }, current: r.current };
    })
  };
}

/* ================= THE PHONE APP (served by doGet) ================= */
var APP_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2b1a10">
<title>LFE Stock In</title>
<style>
:root{--bg:#f5efe6;--card:#fff;--ink:#1f150e;--muted:#6f6156;--line:#e8dccb;--brown:#2b1a10;--leather:#6b4426;
--ok:#15803d;--okbg:#e7f6ec;--bad:#b91c1c;--badbg:#fdeceb;--warn:#a85b00;--warnbg:#fff3df;--r:16px}
*{box-sizing:border-box;min-width:0;-webkit-tap-highlight-color:transparent}
html,body{overscroll-behavior-y:none;margin:0;background:var(--bg);color:var(--ink);font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
body{min-height:100vh;padding-bottom:env(safe-area-inset-bottom)}
button,input{font:inherit;color:inherit}
button{cursor:pointer;border:0;border-radius:12px;min-height:48px;padding:0 16px;font-weight:700}
button:focus-visible,input:focus-visible{outline:3px solid #f0b35a;outline-offset:2px}
.mono{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace}
.wrap{max-width:560px;margin:0 auto;padding:0 12px}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style>
</head>
<body>

<style>
header{position:sticky;top:0;z-index:20;background:var(--brown);color:#fbf3e8;padding:env(safe-area-inset-top) 0 0}
header .wrap{display:flex;align-items:center;gap:10px;height:56px}
.mark{width:34px;height:34px;border-radius:9px;background:#f0b35a;color:var(--brown);display:grid;place-items:center;font-weight:900;font-size:12px;letter-spacing:-.3px}
.title{font-weight:800;font-size:18px;flex:1;white-space:nowrap}
.who{background:#4a2f1d;color:#fbf3e8;min-height:38px;padding:0 12px;border-radius:999px;font-size:15px}
.pill{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700;white-space:nowrap}
.pill i{width:10px;height:10px;border-radius:50%;background:#4ade80;display:inline-block}
.pill.warn i{background:#fbbf24}.pill.bad i{background:#f87171}
.banner{display:none;padding:12px 16px;font-weight:700;font-size:15px;box-shadow:0 -4px 14px rgba(0,0,0,.12)}
.banner.show{display:block}
#dock{position:fixed;left:0;right:0;bottom:0;z-index:30;padding-bottom:env(safe-area-inset-bottom);pointer-events:none}
#dock .banner{pointer-events:auto}
body.docked{padding-bottom:calc(64px + env(safe-area-inset-bottom))}
body.docked .toast{bottom:calc(84px + env(safe-area-inset-bottom))}
.banner.bad{background:var(--bad);color:#fff}.banner.warn{background:var(--warnbg);color:var(--warn)}
</style>
<header>
  <div class="wrap">
    <div class="mark">LFE</div>
    <div class="title">Stock In</div>
    <div class="pill" id="pill"><i></i><span id="pilltxt">Ready</span></div>
    <button class="who" id="whoBtn" aria-label="Change operator">—</button>
  </div>
</header>

<style>
#whoScreen{position:fixed;inset:0;z-index:50;background:var(--bg);display:none;flex-direction:column}
#whoScreen.show{display:flex}
#whoScreen .wrap{width:100%;padding-top:calc(28px + env(safe-area-inset-top))}
#whoScreen h1{font-size:30px;line-height:1.1;margin:8px 0 6px}
#whoScreen p{color:var(--muted);margin:0 0 20px}
.names{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.names button{min-height:96px;font-size:22px;background:var(--card);border:2px solid var(--line);border-radius:18px}
.names button.on{border-color:var(--brown);background:#fff8ee}
</style>
<section id="whoScreen" aria-label="Choose operator">
  <div class="wrap">
    <div class="mark" style="width:44px;height:44px;font-size:14px">LFE</div>
    <h1>Who is stocking in?</h1>
    <p>Every scan is saved under this name.</p>
    <div class="names" id="names"></div>
  </div>
</section>

<style>
#setupScreen{display:none;padding:24px 0}
#setupScreen.show{display:block}
#setupScreen input{width:100%;min-height:50px;border:2px solid var(--line);border-radius:12px;padding:0 12px;font-size:16px;background:#fff}
</style>
<section id="setupScreen" class="wrap">
  <h2 style="margin:0 0 8px">Connect to the stock sheet</h2>
  <p style="color:var(--muted);margin:0 0 12px">Open the Stock In link your supervisor sent once, on this phone. It connects the scanner to the stock sheet.</p>
  <p style="color:var(--muted);margin:0 0 12px">Or paste the sheet link that ends in <b>/exec</b>:</p>
  <input id="apiInput" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec">
  <button id="apiSave" style="margin-top:12px;width:100%;background:var(--brown);color:#fbf3e8">Connect</button>
  <button id="apiBack" style="margin-top:10px;width:100%;background:var(--card);border:2px solid var(--line);display:none">Keep the current link</button>
</section>

<style>
main{padding-top:12px}
.cam{position:relative;background:#0b0705;border-radius:20px;overflow:hidden;height:230px;color:#fff;isolation:isolate;transition:height .2s}
.cam.live{height:min(46vh,400px);min-height:250px}
.cam video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none}
.cam.live video{display:block}
.aim{position:absolute;left:7%;right:7%;top:24%;bottom:24%;border-radius:14px;box-shadow:0 0 0 9999px rgba(0,0,0,.38);display:none;z-index:2}
.cam.live .aim{display:block}
.aim::before,.aim::after{content:"";position:absolute;inset:0;border-radius:14px;
  background:linear-gradient(#fff,#fff) top left/26px 4px no-repeat,linear-gradient(#fff,#fff) top left/4px 26px no-repeat,
  linear-gradient(#fff,#fff) top right/26px 4px no-repeat,linear-gradient(#fff,#fff) top right/4px 26px no-repeat,
  linear-gradient(#fff,#fff) bottom left/26px 4px no-repeat,linear-gradient(#fff,#fff) bottom left/4px 26px no-repeat,
  linear-gradient(#fff,#fff) bottom right/26px 4px no-repeat,linear-gradient(#fff,#fff) bottom right/4px 26px no-repeat}
.aim::after{background:linear-gradient(90deg,transparent,rgba(255,64,64,.95),transparent) center/100% 2px no-repeat}
.cam .flash{position:absolute;inset:0;z-index:3;pointer-events:none;opacity:0;transition:opacity .25s}
.cam.good .flash{background:rgba(34,197,94,.45);opacity:1;transition:none}
.cam.badf .flash{background:rgba(239,68,68,.45);opacity:1;transition:none}
.camtop{position:absolute;top:10px;left:10px;right:10px;display:flex;gap:8px;justify-content:space-between;z-index:4}
.chip{background:rgba(0,0,0,.55);color:#fff;border-radius:999px;min-height:40px;padding:0 14px;font-size:14px;font-weight:700;display:flex;align-items:center}
.chip.qty{background:#f0b35a;color:var(--brown);display:none}
.cam.multi .chip.qty{display:flex}
.camhint{position:absolute;left:0;right:0;bottom:12px;text-align:center;font-size:14px;font-weight:600;z-index:4;text-shadow:0 1px 3px #000;padding:0 12px}
.start{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:20px;text-align:center;z-index:5}
.cam.live .start{display:none}
.start .big{background:#f0b35a;color:var(--brown);font-size:20px;min-height:64px;padding:0 28px;border-radius:16px}
.start .small{background:transparent;color:#f5e7d6;border:1.5px solid #6b5544;min-height:44px;font-size:15px}
.start p{margin:0;color:#d8c8b6;font-size:14px;max-width:340px}
</style>
<main class="wrap" id="appMain">
  <div class="cam" id="cam">
    <video id="video" playsinline muted></video>
    <div class="aim" id="aim"></div>
    <div class="flash"></div>
    <div class="camtop">
      <button class="chip" id="torchBtn" style="display:none" aria-label="Torch">Torch</button>
      <span></span>
      <span class="chip qty" id="qtyChip">×1 next scan</span>
      <button class="chip" id="stopBtn" style="display:none">Stop</button>
    </div>
    <div class="camhint" id="camHint"></div>
    <div class="start" id="startBox">
      <button class="big" id="startBtn">Start scanning</button>
      <button class="small" id="photoBtn">Take photo of label</button>
      <button class="small" id="camHelpBtn" style="display:none">How to allow the camera</button>
      <p id="startNote">Bluetooth or USB scanner? Just scan, it works here too.</p>
    </div>
  </div>
  <input type="file" id="photoInput" accept="image/*" capture="environment" hidden>

<style>
.result{margin-top:12px;border-radius:var(--r);padding:13px 16px;background:var(--card);border:2px solid var(--line);height:106px;overflow:hidden}
.result .row1{display:flex;align-items:baseline;gap:12px;white-space:nowrap}
.result .plus{font-size:34px;font-weight:900;line-height:1}
.result .sku{font-size:20px;font-weight:800;overflow:hidden;text-overflow:ellipsis}
.result .sub{margin-top:6px;color:var(--muted);font-size:14.5px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.result.ok{background:var(--okbg);border-color:#9ad8ae}.result.ok .plus{color:var(--ok)}
.result.bad{background:var(--badbg);border-color:#f1a7a2}.result.bad .plus,.result.bad .sku{color:var(--bad)}
.result.warn{background:var(--warnbg);border-color:#f3c98a}.result.warn .plus{color:var(--warn)}
.controls{display:flex;gap:10px;margin-top:12px;align-items:center}
.step{display:flex;align-items:center;background:var(--card);border:2px solid var(--line);border-radius:14px;overflow:hidden}
.step button{background:transparent;min-width:52px;font-size:24px;border-radius:0}
.step input{width:56px;text-align:center;border:0;font-size:20px;font-weight:800;background:transparent;min-height:48px}
.step .lbl{font-size:13px;color:var(--muted);padding-left:12px;font-weight:700}
.controls .sbtn{flex:1;background:var(--brown);color:#fbf3e8}
</style>
  <div class="result" id="result">
    <div class="row1"><span class="plus" id="resPlus"></span><span class="sku mono" id="resSku">Ready</span></div>
    <div class="sub" id="resSub">Pick a name, then start scanning.</div>
  </div>

  <div class="controls">
    <div class="step">
      <span class="lbl">Qty</span>
      <button id="qMinus" aria-label="Less">−</button>
      <input id="qInput" type="number" inputmode="numeric" min="1" max="500" value="1" aria-label="Pairs per scan">
      <button id="qPlus" aria-label="More">+</button>
    </div>
    <button class="sbtn" id="searchBtn">Search / type</button>
  </div>

<style>
.today{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin:18px 2px 8px;font-size:14px;color:var(--muted)}
.today>span{white-space:nowrap}
#invInfo{font-size:12.5px;text-align:right;overflow:hidden;text-overflow:ellipsis}
.today b{color:var(--ink);font-size:18px}
.list{background:var(--card);border:2px solid var(--line);border-radius:var(--r);overflow:hidden}
.item{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:11px 14px;border-top:1px solid var(--line);align-items:center}
.item:first-child{border-top:0}
.item .s{font-weight:800;font-size:16px;overflow-wrap:anywhere}
.item .q{font-weight:900;font-size:18px;text-align:right}
.item .m{font-size:13px;color:var(--muted)}
.item .act{display:flex;gap:8px;align-items:center;justify-content:flex-end}
.tag{font-size:12px;font-weight:800;padding:3px 8px;border-radius:999px;background:#eee}
.tag.ok{background:var(--okbg);color:var(--ok)}.tag.bad{background:var(--badbg);color:var(--bad)}
.tag.wait{background:var(--warnbg);color:var(--warn)}.tag.undone{background:#ece7e1;color:var(--muted)}
.item.undone .s,.item.undone .q{text-decoration:line-through;color:var(--muted)}
.item.fail .s{color:var(--bad)}
.ubtn{min-height:36px;padding:0 12px;font-size:13px;background:#f3ece3;border-radius:10px}
.ubtn.arm{background:var(--bad);color:#fff}
.empty{padding:18px 14px;color:var(--muted);font-size:15px}
.foot{display:flex;gap:10px;margin:14px 0 28px}
#installBtn{display:none;width:100%;margin-top:14px;background:var(--brown);color:#fbf3e8;font-size:16px}
#installBtn.show{display:block}
.foot button{flex:1;background:var(--card);border:2px solid var(--line);font-size:15px}
.ver{text-align:center;color:var(--muted);font-size:12px;margin-bottom:24px}
</style>
  <div class="today"><span><b id="todayCount">0</b> <span id="todayWord">pairs</span> today on this phone</span><span id="invInfo"></span></div>
  <div class="list" id="list"><div class="empty">Scans you make appear here.</div></div>
  <button id="installBtn">Add Stock In to the home screen</button>
  <div class="foot">
    <button id="teamBtn">Team today</button>
    <button id="refreshBtn">Refresh stock</button>
  </div>
  <div class="ver" id="ver"></div>
</main>

<style>
.sheet{position:fixed;inset:0;z-index:40;display:none;background:rgba(20,12,6,.45)}
.sheet.show{display:block}
.panel{position:absolute;left:0;right:0;bottom:0;max-height:88vh;background:var(--bg);border-radius:22px 22px 0 0;display:flex;flex-direction:column;padding-bottom:env(safe-area-inset-bottom)}
.panel .head{display:flex;align-items:center;gap:10px;padding:14px 14px 8px}
.panel .head h3{margin:0;flex:1;font-size:19px}
.panel .head button{background:var(--card);border:2px solid var(--line);min-height:42px}
.panel .body{overflow-y:auto;padding:4px 14px 18px}
#sq{width:100%;min-height:52px;border:2px solid var(--line);border-radius:14px;padding:0 14px;font-size:17px;background:#fff}
.hit{background:var(--card);border:2px solid var(--line);border-radius:14px;padding:10px 12px;margin-top:10px}
.hit .a{font-weight:800;font-size:17px}.hit .t{font-size:13px;color:var(--muted);margin-left:6px;font-weight:600}
.sizes{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.sizes button{min-height:46px;min-width:62px;padding:0 10px;background:#f6efe6;border:1.5px solid var(--line);border-radius:10px;font-weight:700;font-size:15px;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.1}
.sizes button small{font-weight:600;color:var(--muted);font-size:12px}
.sizes button.zero small{color:var(--bad)}
.dupnote{font-size:13px;color:var(--bad);margin-top:6px;font-weight:700}
.trow{display:flex;justify-content:space-between;padding:12px 4px;border-bottom:1px solid var(--line);font-size:17px}
.trow b{font-size:20px}
.tsmall{font-size:14px;color:var(--muted);padding:8px 4px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:10px}
</style>
<div class="sheet" id="searchSheet" role="dialog" aria-label="Search">
  <div class="panel">
    <div class="head"><h3>Search or type a SKU</h3><button id="searchClose">Close</button></div>
    <div class="body">
      <input id="sq" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="e.g. 9109 or 2001 brown or 145_BROWN_8">
      <div class="m" style="font-size:13px;color:var(--muted);margin-top:8px">Tap a size to add the quantity set on the main screen. A full SKU + Enter adds it straight away.</div>
      <div id="hits"></div>
    </div>
  </div>
</div>
<div class="sheet" id="camHelpSheet" role="dialog" aria-label="Allow the camera">
  <div class="panel">
    <div class="head"><h3>Allow the camera</h3><button id="camHelpClose">Close</button></div>
    <div class="body"><ol id="camHelpSteps" style="margin:4px 0 10px;padding-left:22px;font-size:16px;line-height:1.5"></ol>
      <button id="camHelpRetry" style="width:100%;background:var(--brown);color:#fbf3e8">Try the camera again</button></div>
  </div>
</div>
<div class="sheet" id="teamSheet" role="dialog" aria-label="Team today">
  <div class="panel">
    <div class="head"><h3>Team today</h3><button id="teamClose">Close</button></div>
    <div class="body" id="teamBody"><div class="empty">Loading…</div></div>
  </div>
</div>

<style>
.toast{pointer-events:none;position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#1f150e;color:#fff;padding:12px 18px;border-radius:14px;font-weight:700;font-size:15px;z-index:60;display:none;max-width:92vw;text-align:center}
.toast.show{display:block}
</style>
<div id="dock"><div class="banner warn" id="linkBanner"></div><div class="banner warn" id="netBanner"></div><div class="banner bad" id="failBanner" role="alert"></div></div>
<div class="toast" id="toast" role="status"></div>

<script>/*__CFG__*/</script>
<script>
/* ===== SHARED RESOLVER — identical code runs on the server and on the phone ===== */
var SKU_RE = /^([A-Za-z0-9]+)_([A-Za-z][A-Za-z ]*)_([0-9]{1,2})$/;

function norm_(s) { return String(s == null ? '' : s).trim().toUpperCase().replace(/\\s+/g, ' '); }
function key_(s) { return norm_(s).replace(/[\\s_]+/g, ''); }
function sizeKey_(s) {
  var t = String(s == null ? '' : s).trim();
  return /^\\d+$/.test(t) ? String(parseInt(t, 10)) : t.toUpperCase();
}

/* A scan is either the SKU text (barcode, or QR holding the SKU) or older QR JSON. */
function parseSku_(raw) {
  var s = String(raw == null ? '' : raw).replace(/[\\u0000-\\u001f]/g, '').trim();
  if (s.charAt(0) === '{') {
    try {
      var j = JSON.parse(s);
      s = j.sku ? String(j.sku) : (j.article && j.colour && j.size ? j.article + '_' + j.colour + '_' + j.size : '');
    } catch (e) { return null; }
  }
  var m = SKU_RE.exec(s.replace(/\\s+/g, ' ').trim());
  if (!m) return null;
  return { article: m[1].toUpperCase(), colour: m[2].trim().toUpperCase(), size: sizeKey_(m[3]) };
}
function canon_(p) { return p.article + '_' + p.colour + '_' + p.size; }

/* tabs: [{tab, sizes:[...], rows:[{article,row,qty}]}] -> key -> [{t, r}] */
function indexTabs_(tabs) {
  var idx = {};
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    for (var j = 0; j < t.rows.length; j++) {
      var k = key_(t.rows[j].article);
      (idx[k] = idx[k] || []).push({ t: t, r: t.rows[j] });
    }
  }
  return idx;
}

function euHint_(size, sizes) {
  var n = parseInt(size, 10);
  if (isNaN(n) || n < 30) return '';
  var women = sizes.length && parseInt(sizes[0], 10) <= 5 && parseInt(sizes[sizes.length - 1], 10) <= 9;
  var uk = n - (women ? 33 : 34);
  return 'Size ' + n + ' looks like an EU size; this sheet uses UK sizes' +
    (sizes.indexOf(String(uk)) >= 0 ? ' (EU ' + n + ' = UK ' + uk + ')' : '') + '.';
}

/* spec: {sku} from a scan, or {article,size} from a tap in Search.
   Most specific match first (article+colour, then article). Never guesses:
   a size the tab lacks, or an article on two rows, is refused. */
function resolve_(idx, spec) {
  var tries, size, art;
  if (spec && spec.sku != null) {
    var p = parseSku_(spec.sku);
    if (!p) return { ok: false, code: 'BAD_SKU' };
    tries = [{ k: key_(p.article + p.colour), by: 'article+colour' }, { k: key_(p.article), by: 'article' }];
    size = p.size; art = p.article;
  } else if (spec && spec.article != null && spec.size != null) {
    tries = [{ k: key_(spec.article), by: 'exact' }];
    size = sizeKey_(spec.size); art = norm_(spec.article);
  } else {
    return { ok: false, code: 'BAD_SPEC' };
  }
  for (var i = 0; i < tries.length; i++) {
    var hits = idx[tries[i].k];
    if (!hits || !hits.length) continue;
    var withSize = [];
    for (var h = 0; h < hits.length; h++) if (hits[h].t.sizes.indexOf(size) >= 0) withSize.push(hits[h]);
    if (!withSize.length) {
      return { ok: false, code: 'SIZE_NOT_IN_TAB', size: size, tab: hits[0].t.tab,
               sizes: hits[0].t.sizes.slice(), hint: euHint_(size, hits[0].t.sizes) };
    }
    if (withSize.length > 1) {
      var where = [];
      for (var w = 0; w < withSize.length; w++) where.push(withSize[w].t.tab + ' row ' + withSize[w].r.row);
      return { ok: false, code: 'AMBIGUOUS', matches: where };
    }
    var m0 = withSize[0];
    return { ok: true, t: m0.t, r: m0.r, size: size, si: m0.t.sizes.indexOf(size), by: tries[i].by };
  }
  return { ok: false, code: 'NOT_IN_SHEET', article: art };
}
/* ===== END SHARED ===== */
</script>
<script>
{
/* ============ 1. MODE ============ */
var CFG = window.LFE_CFG || {};
var IN_GAS = !!(window.google && google.script && google.script.run);   // page served by Apps Script
var VERSION = CFG.v || '2.0.0';
var LS = 'lfe_stockin_v2', LSI = 'lfe_inv_v2';
var TAB = Math.random().toString(36).slice(2, 5);                       // this window: ids stay unique when several are open
var ZX_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
var REARM_MS = 700, LOCK_MS = 650, KEY_GAP_MS = 120;
var RETRYABLE = { BUSY: 1, CONFLICT: 1, SERVER_ERROR: 1 };
var $ = function (id) { return document.getElementById(id); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

/* ============ 2. STATE ============ */
var S = { user: '', device: '', seq: 0, ops: [], api: '', operators: CFG.operators || ['Atul', 'Krishna', 'Nitin', 'Saurabh'],
          inv: null, idx: {}, dup: {}, invAt: 0, invOkAt: 0, invTriedAt: 0, qty: 1, sending: false, backoff: 0, nextTry: 0, online: true,
          unseenFails: 0, lastScanAt: 0, lastScanSku: '' };

function todayStr(d) { d = d || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function readStore() { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } }
function isOpen(o) { return o.st === 'pend' || o.st === 'send'; }
function byTs(a, b) { return a.ts - b.ts; }
function load() {
  var d = readStore();
  S.user = d.user || ''; S.device = d.device || Math.random().toString(36).slice(2, 8); S.seq = d.seq || 0;
  S.api = d.api || '';
  var t = todayStr();
  S.ops = (d.ops || []).filter(function (o) { return o.st === 'pend' || o.st === 'send' || todayStr(new Date(o.ts)) === t; })
    .map(function (o) { if (o.st === 'send') o.st = 'pend'; return o; });
}
var saveTimer = 0;
function save(now) {
  clearTimeout(saveTimer);
  var go = function () {
    try {
      var d = readStore();
      if (mergeIn(d.ops)) render();                  // another window saved since: keep its scans, never overwrite them
      S.seq = Math.max(S.seq, d.seq || 0);
      var keep = S.ops.filter(isOpen), rest = S.ops.filter(function (o) { return !isOpen(o); }).slice(-1500).map(slim);
      localStorage.setItem(LS, JSON.stringify({ user: S.user, device: S.device, seq: S.seq, api: S.api || d.api || '', ops: rest.concat(keep).sort(byTs) }));
    } catch (e) {}
  };
  if (now) go(); else saveTimer = setTimeout(go, 250);
}
/* Several windows of this app can be open on one phone (the Apps Script tab
   and its scanner tab, or two scanner tabs) and may share this storage. Each
   keeps its own list in memory, so lists are merged by scan id, never
   replaced. Every window may send every waiting scan, oldest first; the
   server never applies one id twice. */
var FINAL = { ok: 1, fail: 1, gone: 1 };
function slim(o) { var c = {}; for (var k in o) if (k !== 'pred') c[k] = o[k]; return c; }   // finished scans: keep the result, drop the guess
function mergeIn(list) {
  if (!list || !list.length) return false;
  var mine = {}, changed = false;
  S.ops.forEach(function (o) { mine[o.id] = o; });
  list.forEach(function (t) {
    if (!t || !t.id) return;
    var m = mine[t.id];
    if (!m) {
      if (FINAL[t.st] && todayStr(new Date(t.ts)) !== todayStr()) return;   // finished on an earlier day
      if (t.st === 'send') t.st = 'pend';
      S.ops.push(t); mine[t.id] = t; changed = true;
      if (isOpen(t)) { if (t.pred && t.pred.ok) bump(t.pred, t.kind === 'UNDO' ? -t.qty : t.qty); }
      else if (t.st === 'ok' && t.res) setTruth(t.res);
      return;
    }
    if (FINAL[t.st] && !FINAL[m.st] && m.st !== 'send') {     // the other window finished it
      m.st = t.st; m.res = t.res; changed = true;
      if (t.st === 'ok' && t.res) setTruth(t.res);
      else if (m.pred && m.pred.ok) bump(m.pred, m.kind === 'UNDO' ? m.qty : -m.qty);
    }
    if (t.undone && !m.undone) { m.undone = true; m.undoing = false; changed = true; }
    else if (t.undoing && !m.undoing && !m.undone) { m.undoing = true; changed = true; }
    if ((t.tries || 0) > (m.tries || 0)) m.tries = t.tries;
  });
  if (changed) S.ops.sort(byTs);
  return changed;
}
function newId() { S.seq++; return S.device + '-' + Date.now().toString(36) + '-' + S.seq.toString(36) + TAB; }

/* ============ 3. TRANSPORT ============ */
function api(action, payload) {
  return IN_GAS ? gasCall(google.script.run, action, payload) : fetchCall(action, payload);
}
function gasCall(run, action, payload) {
  return new Promise(function (resolve, reject) {
    var done = false, fn = { inv: 'apiInventory', 'in': 'apiStockIn', today: 'apiToday' }[action];
    var t = setTimeout(function () { if (!done) { done = true; reject(new Error('TIMEOUT')); } }, 45000);
    var runner = run
      .withSuccessHandler(function (r) { if (!done) { done = true; clearTimeout(t); resolve(r == null ? r : JSON.parse(JSON.stringify(r))); } })
      .withFailureHandler(function (e) { if (!done) { done = true; clearTimeout(t); reject(new Error((e && e.message) || String(e))); } });
    if (action === 'in') runner[fn](JSON.stringify(payload)); else runner[fn]();
  });
}
/* Scanner page: check that the sheet link answers. A wrong link would look
   like "offline" forever; say so instead, and keep checking. */
function checkApi() {
  clearTimeout(S.pingTimer);
  if (!S.api) return Promise.resolve();
  return fetchCall('ping', null, 8000).then(function (r) {
    if (!(r && r.ok && r.app === 'lfe-stock-in')) throw new Error('NOT_OURS');
    var was = S.linkBad; S.linkBad = false; renderPill(); if (was) scheduleFlush(0);
  }).catch(function (e) {
    var answered = e && (e.message === 'NOT_OURS' || /^HTTP /.test(e.message) || e.name === 'SyntaxError');   // a server answered, but not as the stock sheet
    return (answered ? Promise.resolve(true) : internetUp()).then(function (up) {
      S.linkBad = up; renderPill();                    // no internet is not a bad link
      S.pingTimer = setTimeout(checkApi, up ? 60000 : 20000);
    });
  });
}
function internetUp() {                  // is any of the internet reachable? (a tiny file from the CDN the app already uses)
  if (navigator.onLine === false) return Promise.resolve(false);
  return Promise.race([
    fetch('https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/package.json', { mode: 'no-cors', cache: 'no-store' }).then(function () { return true; }, function () { return false; }),
    new Promise(function (r) { setTimeout(function () { r(false); }, 6000); })
  ]);
}
function fetchCall(action, payload, ms) {
  if (!S.api) return Promise.reject(new Error('NO_API'));
  var ctl = window.AbortController ? new AbortController() : null;
  var t = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 45000);
  var body = JSON.stringify(Object.assign({ action: action }, payload || {}));
  return fetch(S.api, { method: 'POST', body: body, redirect: 'follow', signal: ctl ? ctl.signal : undefined })
    .then(function (r) {
            clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status);
            if (S.linkBad) { S.linkBad = false; renderPill(); }          // the sheet answered: the link is fine
            return r.json();
          },
          function (e) { clearTimeout(t); throw e; });
}

/* ============ 4. STOCK LIST (for instant feedback + search) ============ */
function setInventory(p, fromPhone) {
  if (!p || !p.ok || !p.tabs) return;
  var tabs = p.tabs.map(function (t) {
    return { tab: t.t, sizes: t.s, rows: t.r.map(function (r) { return { article: r[0], row: r[1], qty: r[2].slice() }; }) };
  });
  S.inv = tabs; S.idx = indexTabs_(tabs); S.dup = {}; (p.dup || []).forEach(function (k) { S.dup[k] = 1; });
  S.invAt = fromPhone ? (p.ts || 0) : Date.now();
  if (!fromPhone) { S.invOkAt = S.invAt; try { localStorage.setItem(LSI, JSON.stringify(p)); } catch (e) {} }
  if (p.operators && p.operators.length && !(fromPhone && CFG.operators)) S.operators = p.operators;
  S.ops.forEach(function (o) { if ((o.st === 'pend' || o.st === 'send') && o.pred && o.pred.ok) bump(o.pred, o.kind === 'UNDO' ? -o.qty : o.qty); });
  renderInvInfo();
}
var invLoading = false;
function refreshInventory(quiet) {
  if (invLoading) return Promise.resolve();
  invLoading = true; S.invTriedAt = Date.now();
  if (!quiet) toast('Refreshing stock…');
  return api('inv').then(function (p) {
    invLoading = false;
    if (p && p.ok) { setInventory(p); if (!quiet) toast('Stock list up to date'); renderNames(); }
    else if (!quiet) toast('Could not refresh: ' + ((p && p.msg) || 'server error'));
  }, function (e) { invLoading = false; if (!quiet) toast('No connection. Using the last stock list.'); });
}
function findRow(tab, article) {
  if (!S.inv) return null;
  for (var i = 0; i < S.inv.length; i++) if (S.inv[i].tab === tab) {
    var rows = S.inv[i].rows;
    for (var j = 0; j < rows.length; j++) if (key_(rows[j].article) === key_(article)) return { t: S.inv[i], r: rows[j] };
  }
  return null;
}
function bump(pred, d) {
  var hit = findRow(pred.tab, pred.article);
  if (hit) { var si = hit.t.sizes.indexOf(pred.size); if (si >= 0) hit.r.qty[si] = (hit.r.qty[si] || 0) + d; }
}
function setTruth(r) {
  var hit = findRow(r.tab, r.article);
  if (hit) { var si = hit.t.sizes.indexOf(String(r.size)); if (si >= 0 && typeof r.after === 'number') hit.r.qty[si] = r.after; }
}
var CODE_TEXT = { NOT_IN_SHEET: 'Not in the stock sheet', SIZE_NOT_IN_TAB: 'Size not in this tab', AMBIGUOUS: 'Article is on more than one row',
                  BAD_SKU: 'Not a stock barcode', CELL_HAS_FORMULA: 'Size cell has a formula', CELL_NOT_NUMERIC: 'Size cell holds text',
                  WOULD_GO_NEGATIVE: 'Stock already lower', UNDO_NOT_FOUND: 'Too old to undo here', UNDO_NOT_ALLOWED: 'Nothing to undo',
                  ALREADY_UNDONE: 'Already undone', BAD_QTY: 'Bad quantity', UNKNOWN_OPERATOR: 'Pick your name again' };
function predict(spec, qty) {
  if (!S.inv) return { ok: false, unknown: true };
  var r = resolve_(S.idx, spec);
  if (!r.ok) return { ok: false, code: r.code, hint: r.hint || '', matches: r.matches };
  var before = r.r.qty[r.si] || 0;
  return { ok: true, tab: r.t.tab, article: r.r.article, size: r.size, before: before, after: before + qty };
}

/* ============ 5. QUEUE + SYNC ============ */
function enqueue(op) {
  S.ops.push(op);
  if (op.pred && op.pred.ok) bump(op.pred, op.kind === 'UNDO' ? -op.qty : op.qty);
  save(); render(); scheduleFlush(op.kind === 'UNDO' ? 0 : 200);
}
var flushTimer = 0;
function scheduleFlush(ms) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, Math.max(0, ms || 0)); }
function wire(o) {
  return o.kind === 'UNDO' ? { id: o.id, undoOf: o.undoOf }
    : (o.sku ? { id: o.id, sku: o.sku, qty: o.qty } : { id: o.id, article: o.article, size: o.size, qty: o.qty });
}
function flush() {
  if (S.sending || !S.user) return;
  var wait = S.nextTry - Date.now();
  if (wait > 0) { scheduleFlush(wait); return; }
  var batch = S.ops.filter(function (o) { return o.st === 'pend'; }).slice(0, 60);
  if (!batch.length) { renderPill(); return; }
  S.sending = true;
  var resend = false;
  batch.forEach(function (o) { o.st = 'send'; o.tries = (o.tries || 0) + 1; if (o.tries > 1 || o.own !== TAB) resend = true; });
  render();
  api('in', { user: S.user, device: S.device, resend: resend, ops: batch.map(wire) }).then(function (res) {
    if (!res || !res.ok) {
      if (res && res.code === 'UNKNOWN_OPERATOR') { batch.forEach(function (o) { o.st = 'pend'; }); S.user = ''; save(true); showWho(); throw { soft: true }; }
      throw new Error((res && (res.msg || res.code)) || 'Server error');
    }
    var byId = {};
    (res.results || []).forEach(function (r) { if (r && r.id) byId[r.id] = r; });
    var newSku = false;
    batch.forEach(function (o) {
      var r = byId[o.id];
      if (!r) { o.st = 'pend'; return; }
      if (r.ok) {
        o.st = 'ok'; o.res = r; setTruth(r);
        if (o.kind === 'UNDO') { var orig = opById(o.undoOf); if (orig) { orig.undone = true; orig.undoing = false; } }
        if (o.pred && !o.pred.ok && (o.pred.code === 'NOT_IN_SHEET' || o.pred.unknown)) newSku = true;
      } else if (RETRYABLE[r.code]) {
        o.st = 'pend';
      } else if (o.kind === 'UNDO' && opById(o.undoOf) && opById(o.undoOf).st === 'fail') {
        o.st = 'gone'; opById(o.undoOf).undoing = false;      // the scan itself failed: nothing to undo, nothing to show
      } else {
        o.st = 'fail'; o.res = r;
        if (o.pred && o.pred.ok) bump(o.pred, o.kind === 'UNDO' ? o.qty : -o.qty);
        if (o.kind === 'UNDO') { var org = opById(o.undoOf); if (org) org.undoing = false; }
        S.unseenFails++; feedbackLateFail(o);
      }
    });
    if (res.logWarning) toast(res.logWarning);
    S.backoff = 0; S.nextTry = 0; S.online = true;
    if (newSku || !S.invOkAt) setTimeout(function () { refreshInventory(true); }, 1500);
  }).catch(function (e) {
    batch.forEach(function (o) { if (o.st === 'send') o.st = 'pend'; });
    if (e && e.soft) return;
    S.online = false;
    S.backoff = Math.min(30000, S.backoff ? S.backoff * 2 : 2000);
    S.nextTry = Date.now() + S.backoff;
  }).then(function () {
    S.sending = false; save(); render();
    if (S.ops.some(function (o) { return o.st === 'pend'; })) scheduleFlush(S.nextTry ? S.nextTry - Date.now() : 30);
  });
}
function opById(id) { for (var i = S.ops.length - 1; i >= 0; i--) if (S.ops[i].id === id) return S.ops[i]; return null; }

/* ============ 6. SCAN INTAKE ============ */
function addScan(raw, source) {
  if (!S.user) { showWho(); return false; }
  var p = parseSku_(raw);
  if (!p) { showBad('Not a stock barcode', String(raw).slice(0, 40)); return false; }
  var sku = canon_(p), now = Date.now();
  if (source === 'scanner' && sku === S.lastScanSku && now - S.lastScanAt < 400) return false;   // scanner double-fire
  S.lastScanSku = sku; S.lastScanAt = now;
  var qty = takeQty();
  var op = { id: newId(), own: TAB, kind: 'IN', sku: sku, qty: qty, ts: now, st: 'pend', tries: 0, src: source, pred: predict({ sku: sku }, qty) };
  enqueue(op); feedbackScan(op);
  return true;
}
function addManual(article, size) {
  if (!S.user) { showWho(); return; }
  var qty = takeQty();
  var op = { id: newId(), own: TAB, kind: 'IN', article: article, size: String(size), qty: qty, ts: Date.now(), st: 'pend', tries: 0, src: 'search',
             label: article + ' size ' + size, pred: predict({ article: article, size: size }, qty) };
  enqueue(op); feedbackScan(op);
  toast('+' + qty + '  ' + article + '  size ' + size);
}
function undo(op) {
  if (!op || op.kind !== 'IN' || op.undone || op.undoing) return;
  if (op.st === 'fail') return;
  op.undoing = true;                                  // sent even if the scan is still waiting: the server undoes it in the same batch
  enqueue({ id: newId(), own: TAB, kind: 'UNDO', undoOf: op.id, qty: op.qty, sku: op.sku, article: op.article, size: op.size,
            ts: Date.now(), st: 'pend', tries: 0, pred: op.pred && op.pred.ok ? { ok: true, tab: op.pred.tab, article: op.pred.article, size: op.pred.size } : null });
  toast('Undoing ' + (op.sku || op.label));
}
function takeQty() {
  var q = Math.max(1, Math.min(500, parseInt($('qInput').value, 10) || 1));
  setQty(1);
  return q;
}
function setQty(q) {
  q = Math.max(1, Math.min(500, q | 0 || 1)); S.qty = q; $('qInput').value = q;
  $('qtyChip').textContent = '×' + q + ' next scan';
  $('cam').classList.toggle('multi', q > 1);
}

/* keyboard-wedge scanners (Bluetooth / USB): no field needs focus, no keyboard pops up */
var KB = { buf: '', last: 0 };
document.addEventListener('keydown', function (e) {
  var tag = (e.target && e.target.tagName) || '';
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
  var now = Date.now();
  if (e.key === 'Enter' || e.key === 'Tab') {
    if (KB.buf.length >= 4 && now - KB.last < KEY_GAP_MS * 3) { e.preventDefault(); audioUnlock(); addScan(KB.buf, 'scanner'); }
    KB.buf = ''; return;
  }
  if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (now - KB.last > KEY_GAP_MS) KB.buf = '';
    KB.buf += e.key; KB.last = now;
  }
}, true);

/* ============ 7. CAMERA ============ */
var CAM = { stream: null, track: null, running: false, det: null, lastSku: '', lastSeen: 0, lockUntil: 0, badAt: 0, multiAt: 0, timer: 0, torch: false, wake: null, wanted: false };

function loadZXing() {
  if (window.ZXing) return Promise.resolve();
  return new Promise(function (resolve, reject) {
    var s = document.createElement('script'); s.src = ZX_URL; s.async = true;
    s.onload = function () { window.ZXing ? resolve() : reject(new Error('ZXING')); };
    s.onerror = function () { reject(new Error('ZXING')); };
    document.head.appendChild(s);
  });
}
/* @zxing/library 0.21-0.23 bug: Code128Reader.findStartPattern shrinks its six
   bar counters to four after the first miss (counters.slice), so a Code 128 code
   only reads when nothing dark lies to its left (a carton, text, a shadow).
   This is the original ZXing logic, put back. */
function fixZXing(Z) {
  var R = Z && Z.Code128Reader;
  if (!R || R.__lfeFixed || !Z.OneDReader) return;
  R.findStartPattern = function (row) {
    var width = row.getSize(), rowOffset = row.getNextSet(0), pos = 0, counters = new Int32Array(6), patternStart = rowOffset, isWhite = false;
    for (var i = rowOffset; i < width; i++) {
      if (row.get(i) !== isWhite) { counters[pos]++; continue; }
      if (pos === 5) {
        var bestVariance = R.MAX_AVG_VARIANCE, bestMatch = -1;
        for (var sc = R.CODE_START_A; sc <= R.CODE_START_C; sc++) {
          var v = Z.OneDReader.patternMatchVariance(counters, R.CODE_PATTERNS[sc], R.MAX_INDIVIDUAL_VARIANCE);
          if (v < bestVariance) { bestVariance = v; bestMatch = sc; }
        }
        if (bestMatch >= 0 && row.isRange(Math.max(0, patternStart - Math.floor((i - patternStart) / 2)), patternStart, false))
          return Int32Array.from([patternStart, i, bestMatch]);
        patternStart += counters[0] + counters[1];
        counters.copyWithin(0, 2, 6); counters[4] = 0; counters[5] = 0;
        pos--;
      } else pos++;
      counters[pos] = 1;
      isWhite = !isWhite;
    }
    throw new Z.NotFoundException();
  };
  R.__lfeFixed = true;
}
function zxingDetector() {
  var Z = window.ZXing, hints = new Map();
  fixZXing(Z);
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.CODE_128]);
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  var reader = new Z.MultiFormatReader(); reader.setHints(hints);
  var cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
  function one(src, x, y, w, h) {                     // decode one region; '' if nothing
    var sc = Math.min(1, 1100 / w);
    cv.width = Math.max(1, Math.round(w * sc)); cv.height = Math.max(1, Math.round(h * sc));
    g.drawImage(src, x, y, w, h, 0, 0, cv.width, cv.height);
    var d = g.getImageData(0, 0, cv.width, cv.height).data, lum = new Uint8ClampedArray(cv.width * cv.height);
    for (var i = 0, j = 0; i < d.length; i += 4, j++) lum[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    try {
      var bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(lum, cv.width, cv.height)));
      return reader.decodeWithState(bmp).getText();
    } catch (e) { return ''; } finally { try { reader.reset(); } catch (e) {} }
  }
  return {
    kind: 'zxing',
    /* This reader finds one code per call, so when it finds one it also reads
       each half of the box: two different labels side by side or stacked
       then show up as two values, and the scan is refused. */
    detect: function (src, c) {
      var first = one(src, c.x, c.y, c.w, c.h), out = [];
      if (!first) return Promise.resolve(out);
      out.push({ rawValue: first });
      var hw = c.w / 2, hh = c.h / 2;
      [[c.x, c.y, hw, c.h], [c.x + hw, c.y, hw, c.h], [c.x, c.y, c.w, hh], [c.x, c.y + hh, c.w, hh]].forEach(function (q) {
        var v = one(src, q[0], q[1], q[2], q[3]);
        if (v) out.push({ rawValue: v });
      });
      return Promise.resolve(out);
    }
  };
}
function getDetector() {
  if (CAM.det) return Promise.resolve(CAM.det);
  var tryNative = ('BarcodeDetector' in window) ? BarcodeDetector.getSupportedFormats().catch(function () { return []; }) : Promise.resolve([]);
  return tryNative.then(function (fmts) {
    var want = ['qr_code', 'code_128'].filter(function (f) { return fmts.indexOf(f) >= 0; });
    if (want.length) {
      var nd = new BarcodeDetector({ formats: want });
      CAM.det = { kind: 'native', detect: function (src) { return nd.detect(src); } };
      return CAM.det;
    }
    return loadZXing().then(function () { CAM.det = zxingDetector(); return CAM.det; });
  });
}
function aimRect() {                      // the aiming box, in video pixels
  var v = $('video'), vw = v.videoWidth, vh = v.videoHeight, view = $('cam').getBoundingClientRect(), b = $('aim').getBoundingClientRect();
  var s = Math.max(view.width / vw, view.height / vh), ox = (view.width - vw * s) / 2, oy = (view.height - vh * s) / 2;
  var x = Math.max(0, (b.left - view.left - ox) / s), y = Math.max(0, (b.top - view.top - oy) / s);
  return { x: x, y: y, w: Math.min(vw - x, b.width / s), h: Math.min(vh - y, b.height / s) };
}
function camStart() {
  audioUnlock();
  if (!S.user) { showWho(); return; }
  if (IN_GAS) { openScanner(); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camFail({ name: 'NoMedia' }); return; }
  CAM.wanted = true;
  $('camHint').textContent = 'Starting camera…';
  getDetector().then(function () {
    return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  }).then(function (stream) {
    CAM.stream = stream; CAM.track = stream.getVideoTracks()[0];
    var v = $('video'); v.srcObject = stream;
    return v.play().then(function () {
      try { CAM.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {}); } catch (e) {}
      var caps = {}; try { caps = CAM.track.getCapabilities ? CAM.track.getCapabilities() : {}; } catch (e) {}
      $('torchBtn').style.display = caps.torch ? 'flex' : 'none';
      $('stopBtn').style.display = 'flex';
      $('cam').classList.add('live'); CAM.running = true;
      $('camHint').textContent = 'Fill the box with the sticker';
      wakeOn(); loop();
    });
  }).catch(camFail);
}
function camStop(keepWanted) {
  CAM.running = false; clearTimeout(CAM.timer);
  if (CAM.stream) CAM.stream.getTracks().forEach(function (t) { t.stop(); });
  CAM.stream = null; CAM.track = null; CAM.torch = false;
  $('cam').classList.remove('live'); $('stopBtn').style.display = 'none'; $('torchBtn').style.display = 'none';
  $('camHint').textContent = '';
  if (!keepWanted) CAM.wanted = false;
  wakeOff();
}
function camFail(e) {
  camStop();
  var n = (e && e.name) || '', msg;
  if (n === 'NotAllowedError' || n === 'SecurityError') {
    msg = 'The camera is blocked. Tap "How to allow the camera" below.';
    $('camHelpBtn').style.display = '';
    openCamHelp();
  }
  else if (n === 'NotFoundError' || n === 'OverconstrainedError') msg = 'No camera found. Use Take photo, a Bluetooth scanner, or Search.';
  else if (n === 'NotReadableError') msg = 'The camera is busy in another app. Close it and tap Start again.';
  else if (e && e.message === 'ZXING') msg = 'Could not load the barcode reader (no internet?). Use a Bluetooth scanner or Search.';
  else msg = 'Camera could not start here. Use Take photo, a Bluetooth scanner, or Search.';
  $('startNote').textContent = msg;
  showWarn('Camera not started', msg);
}
/* Steps that fit where the page runs: a Chrome tab, or the app on the home screen. */
function openCamHelp() {
  var installed = window.matchMedia && matchMedia('(display-mode: standalone)').matches, host = location.host;
  var steps = installed
    ? ['Open the <b>Chrome</b> app.', 'Tap <b>⋮</b> → <b>Settings</b> → <b>Site settings</b> → <b>Camera</b>.', 'Tap <b>' + esc(host) + '</b> → <b>Allow</b>.', 'Come back here and tap <b>Try the camera again</b>.']
    : ['Tap the icon to the <b>left of the address</b> at the top (it looks like ⚙ or 🔒).', 'Tap <b>Permissions</b> (or <b>Site settings</b>) → <b>Camera</b> → <b>Allow</b>.', 'Tap <b>Try the camera again</b>.'];
  steps.push('Still blocked? The phone may be blocking Chrome itself: phone <b>Settings</b> → <b>Apps</b> → <b>Chrome</b> → <b>Permissions</b> → <b>Camera</b> → <b>Allow</b>.');
  $('camHelpSteps').innerHTML = steps.map(function (t) { return '<li>' + t + '</li>'; }).join('');
  openSheet('camHelpSheet');
}
function loop() {
  if (!CAM.running) return;
  var v = $('video'), t0 = performance.now();
  if (v.readyState < 2 || !v.videoWidth || document.hidden) { CAM.timer = setTimeout(loop, 150); return; }
  var r = aimRect();
  var p = CAM.det.kind === 'native'
    ? CAM.det.detect(v).then(function (list) {
        return list.filter(function (b) {
          var bb = b.boundingBox, cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
          return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h;
        }).map(function (b) { return b.rawValue; });
      })
    : CAM.det.detect(v, r).then(function (list) { return list.map(function (b) { return b.rawValue; }); });
  p.then(onFrame, function () {}).then(function () {
    if (!CAM.running) return;
    CAM.timer = setTimeout(loop, Math.max(25, 85 - (performance.now() - t0)));
  });
}
/* One label carries two codes (barcode + QR) for the same SKU, so codes are
   compared as SKUs. A label is counted once; it counts again only after it
   has left the box for REARM_MS. Two different labels in the box: nothing
   counts until only one is aimed at. */
function onFrame(raws) {
  var now = Date.now(), skus = [], bad = null;
  for (var i = 0; i < raws.length; i++) {
    var p = parseSku_(raws[i]);
    if (!p) { bad = raws[i]; continue; }
    var s = canon_(p);
    if (skus.indexOf(s) < 0) skus.push(s);
  }
  var prevSeen = CAM.lastSeen;
  if (CAM.lastSku && skus.indexOf(CAM.lastSku) >= 0) CAM.lastSeen = now;
  if (now < CAM.lockUntil) return;
  if (skus.length > 1) {
    if (now - CAM.multiAt > 1500) { CAM.multiAt = now; showWarn('Two labels in view', 'Aim at one label only.'); flash('badf'); }
    return;
  }
  if (skus.length === 1) {
    var sku = skus[0];
    if (sku === CAM.lastSku && now - prevSeen < REARM_MS) return;     // same box still in view
    CAM.lastSku = sku; CAM.lastSeen = now; CAM.lockUntil = now + LOCK_MS;
    if (addScan(sku, 'camera')) flash('good');
    return;
  }
  if (bad && now - CAM.badAt > 2500) { CAM.badAt = now; showBad('Not a stock barcode', String(bad).slice(0, 40)); flash('badf'); }
}
function toggleTorch() {
  if (!CAM.track) return;
  CAM.torch = !CAM.torch;
  CAM.track.applyConstraints({ advanced: [{ torch: CAM.torch }] }).catch(function () { CAM.torch = false; });
  $('torchBtn').textContent = CAM.torch ? 'Torch on' : 'Torch';
}
function wakeOn() { try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { CAM.wake = w; }, function () {}); } catch (e) {} }
function wakeOff() { try { if (CAM.wake) CAM.wake.release(); } catch (e) {} CAM.wake = null; }

/* Google blocks the camera inside Apps Script pages. The live camera runs on
   the scanner page (its own web address); this page hands it the sheet link
   and the name, so nothing has to be typed there. */
function scannerLink() {
  if (!CFG.scanner) return '';
  return CFG.scanner + '#api=' + encodeURIComponent(CFG.api || '') + '&who=' + encodeURIComponent(S.user || '');
}
function openScanner() {
  var url = scannerLink();
  if (!url || !CFG.api) {
    $('startNote').textContent = 'The live camera is not set up yet (supervisor: SETUP step 2). Use Take photo or a Bluetooth scanner here.';
    showWarn('Live camera not set up', 'Use Take photo meanwhile.');
    return;
  }
  var w = null;
  try { w = window.open(url, '_top'); } catch (e) { w = null; }
  if (!w) { try { w = window.open(url, '_blank'); } catch (e) { w = null; } }
  if (!w) { $('startNote').innerHTML = 'Tap to open the scanner: <a href="' + esc(url) + '" target="_blank" rel="noopener">open scanner</a>'; }
}

/* photo of a label: works everywhere, camera permission not needed */
function onPhoto(file) {
  if (!file) return;
  showWarn('Reading photo…', '');
  getDetector().then(function (det) {
    return createImageBitmap(file).then(function (bmp) {
      if (det.kind === 'native') return det.detect(bmp).then(function (l) { return l.map(function (b) { return b.rawValue; }); });
      var tries = [{ x: 0, y: 0, w: bmp.width, h: bmp.height }];
      return det.detect(bmp, tries[0]).then(function (l) { return l.map(function (b) { return b.rawValue; }); });
    });
  }).then(function (raws) {
    var skus = [];
    raws.forEach(function (r) { var p = parseSku_(r); if (p) { var s = canon_(p); if (skus.indexOf(s) < 0) skus.push(s); } });
    if (skus.length === 1) { addScan(skus[0], 'photo'); return; }
    if (skus.length > 1) { showWarn('More than one label in the photo', 'Take it closer, one label only.'); beepBad(); return; }
    showBad('No label found in the photo', 'Hold steady, fill the frame with the label, good light.'); beepBad();
  }).catch(function () { showBad('Could not read the photo', 'Try again, or use Search.'); beepBad(); });
}

/* ============ 8. FEEDBACK ============ */
var AC = null;
function audioUnlock() { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) {} }
function tone(f, ms, vol) {
  if (!AC) return;
  try { var o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime; o.type = 'square'; o.frequency.value = f; g.gain.value = vol || 0.05; o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + ms / 1000); } catch (e) {}
}
function beepOk() { tone(1320, 70); vib(35); }
function beepBad() { tone(230, 170, 0.07); setTimeout(function () { tone(190, 200, 0.07); }, 200); vib([120, 80, 120]); }
function vib(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }
function flash(cls) { var c = $('cam'); c.classList.remove('good', 'badf'); void c.offsetWidth; c.classList.add(cls); setTimeout(function () { c.classList.remove(cls); }, 180); }
var toastTimer = 0;
function toast(t) { var el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200); }

var RES = { op: null };
function feedbackScan(op) { RES.op = op; RES.kind = 'op'; beepOk(); renderResult(); }
function showBad(title, sub) { RES.op = null; RES.kind = 'bad'; RES.title = title; RES.sub = sub; beepBad(); renderResult(); }
function showWarn(title, sub) { RES.op = null; RES.kind = 'warn'; RES.title = title; RES.sub = sub; renderResult(); }
function feedbackLateFail(o) { if (RES.op === o) renderResult(); beepBad(); }

/* ============ 9. RENDER ============ */
function describe(o) {
  var r = o.res, p = o.pred;
  var place = r && r.ok ? r.tab + ' · ' + r.before + ' → ' + r.after : (p && p.ok ? p.tab + ' · ' + p.before + ' → ' + p.after : '');
  return place;
}
function renderResult() {
  var el = $('result'), plus = $('resPlus'), sku = $('resSku'), sub = $('resSub');
  el.className = 'result';
  if (RES.kind === 'op' && RES.op) {
    var o = RES.op, r = o.res, p = o.pred;
    sku.textContent = o.sku || o.label;
    if (o.st === 'fail') {
      el.classList.add('bad'); plus.textContent = '✗';
      sub.textContent = (r && (r.msg || CODE_TEXT[r.code] || r.code)) +
        (r && r.matches ? ' (' + r.matches.slice(0, 3).join(', ') + (r.matches.length > 3 ? ' +' + (r.matches.length - 3) + ' more' : '') + ')' : '');
      return;
    }
    if (o.st === 'ok') { el.classList.add('ok'); plus.textContent = '+' + o.qty; sub.textContent = describe(o) + '  ·  saved ✓'; return; }
    if (p && !p.ok && p.code && p.code !== 'NOT_IN_SHEET') {
      el.classList.add('warn'); plus.textContent = '+' + o.qty;
      sub.textContent = (CODE_TEXT[p.code] || p.code) + (p.hint ? ' — ' + p.hint : '') + '  ·  checking with sheet…';
      return;
    }
    el.classList.add('ok'); plus.textContent = '+' + o.qty;
    sub.textContent = (describe(o) || 'New to this phone — checking with sheet') + '  ·  ' + (S.online ? 'saving…' : 'waiting for connection');
    return;
  }
  if (RES.kind === 'bad') { el.classList.add('bad'); plus.textContent = '✗'; sku.textContent = RES.title; sub.textContent = RES.sub || ''; return; }
  if (RES.kind === 'warn') { el.classList.add('warn'); plus.textContent = '!'; sku.textContent = RES.title; sub.textContent = RES.sub || ''; return; }
  plus.textContent = ''; sku.textContent = 'Ready';
  sub.textContent = IN_GAS ? 'Tap Start scanning. The camera opens in its own tab.' : 'Aim the camera at a label, or scan with a Bluetooth scanner.';
}
function renderPill() {
  var pend = S.ops.filter(function (o) { return o.st === 'pend' || o.st === 'send'; }).length, el = $('pill'), tx = $('pilltxt');
  el.className = 'pill';
  if (!pend) tx.textContent = 'Saved';
  else if (S.online) { el.classList.add('warn'); tx.textContent = 'Saving ' + pend; }
  else { el.classList.add('bad'); tx.textContent = 'Offline ' + pend; }
  var nb = $('netBanner');
  if (pend && !S.online) { nb.textContent = 'No connection. ' + pend + ' scan' + (pend > 1 ? 's' : '') + ' saved on this phone, sending automatically.'; nb.classList.add('show'); }
  else nb.classList.remove('show');
  var vb = $('linkBanner');
  if (S.linkBad) { vb.textContent = "Can't reach the stock sheet. Scans are kept on this phone. Tap to check the link."; vb.classList.add('show'); }
  else vb.classList.remove('show');
  var fb = $('failBanner');
  if (S.unseenFails > 0) { fb.textContent = S.unseenFails + ' scan' + (S.unseenFails > 1 ? 's' : '') + ' failed. Tap to see.'; fb.classList.add('show'); }
  else fb.classList.remove('show');
  document.body.classList.toggle('docked', nb.classList.contains('show') || fb.classList.contains('show') || vb.classList.contains('show'));
}
var rq = 0;
function render() { if (rq) return; rq = requestAnimationFrame(function () { rq = 0; renderNow(); }); }
function renderNow() {
  renderPill(); renderResult();
  var t = todayStr(), count = 0;
  S.ops.forEach(function (o) { if (o.kind === 'IN' && o.st === 'ok' && !o.undone && !o.undoing && todayStr(new Date(o.ts)) === t) count += o.qty; });
  $('todayCount').textContent = count; $('todayWord').textContent = (count) === 1 ? 'pair' : 'pairs';
  var shown = S.ops.filter(function (o) { return o.kind === 'IN' || o.st === 'fail'; }).slice(-30).reverse();
  if (!shown.length) { $('list').innerHTML = '<div class="empty">Scans you make appear here.</div>'; return; }
  $('list').innerHTML = shown.map(function (o) {
    var tag, cls = '';
    if (o.kind === 'UNDO') { tag = '<span class="tag bad">Undo failed</span>'; cls = 'fail'; }
    else if (o.undone) { tag = '<span class="tag undone">Undone</span>'; cls = 'undone'; }
    else if (o.undoing) tag = '<span class="tag wait">Undoing</span>';
    else if (o.st === 'ok') tag = '<span class="tag ok">Saved</span>';
    else if (o.st === 'fail') { tag = '<span class="tag bad">Failed</span>'; cls = 'fail'; }
    else tag = '<span class="tag wait">' + (S.online ? 'Saving' : 'Waiting') + '</span>';
    var d = new Date(o.ts), time = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    var why = o.st === 'fail' && o.res ? ' · ' + (o.res.msg || CODE_TEXT[o.res.code] || o.res.code) : '';
    var canUndo = o.kind === 'IN' && !o.undone && !o.undoing && o.st !== 'fail';
    return '<div class="item ' + cls + '">' +
      '<div class="s mono">' + esc(o.kind === 'UNDO' ? 'Undo ' + (o.sku || o.label || '') : (o.sku || o.label)) + '</div>' +
      '<div class="q">' + (o.kind === 'UNDO' ? '' : '+' + o.qty) + '</div>' +
      '<div class="m">' + esc(time + (describe(o) ? ' · ' + describe(o) : '') + why) + '</div>' +
      '<div class="act">' + tag + (canUndo ? '<button class="ubtn" data-undo="' + esc(o.id) + '">Undo</button>' : '') + '</div></div>';
  }).join('');
}
function renderInvInfo() {
  if (!S.inv) { $('invInfo').textContent = ''; return; }
  var n = 0; S.inv.forEach(function (t) { n += t.rows.length; });
  var m = Math.round((Date.now() - S.invAt) / 60000), d = new Date(S.invAt), when;
  if (m < 1) when = 'just now';
  else if (m < 60) when = m + ' min ago';
  else if (todayStr(d) === todayStr()) when = 'at ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  else when = 'from ' + d.getDate() + ' ' + 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[d.getMonth()];
  $('invInfo').textContent = n + ' articles · ' + when + (S.invOkAt ? '' : ' · offline');
}
function renderNames() {
  $('names').innerHTML = S.operators.map(function (n) {
    return '<button data-name="' + esc(n) + '" class="' + (n === S.user ? 'on' : '') + '">' + esc(n) + '</button>';
  }).join('');
}
function showWho() { renderNames(); $('whoScreen').classList.add('show'); }
function pickWho(n) {
  if (S.operators.indexOf(n) < 0) return;
  S.user = n; save(true); $('whoScreen').classList.remove('show'); $('whoBtn').textContent = n;
  audioUnlock(); scheduleFlush(0); render();
}

/* search */
function runSearch() {
  var q = $('sq').value, toks = norm_(q).split(' ').filter(Boolean).map(key_), out = [];
  if (!S.inv) { $('hits').innerHTML = '<div class="empty">Stock list not loaded yet. Check the connection and tap Refresh stock.</div>'; return; }
  if (!toks.length) { $('hits').innerHTML = ''; return; }
  for (var i = 0; i < S.inv.length && out.length < 40; i++) {
    var t = S.inv[i];
    for (var j = 0; j < t.rows.length && out.length < 40; j++) {
      var hay = key_(t.rows[j].article) + ' ' + key_(t.tab);
      if (toks.every(function (k) { return hay.indexOf(k) >= 0; })) out.push({ t: t, r: t.rows[j] });
    }
  }
  if (!out.length) { $('hits').innerHTML = '<div class="empty">No article matches. New rows appear after Refresh stock.</div>'; return; }
  $('hits').innerHTML = out.map(function (h) {
    var dup = S.dup[key_(h.r.article)];
    return '<div class="hit"><span class="a mono">' + esc(h.r.article) + '</span><span class="t">' + esc(h.t.tab) + '</span>' +
      (dup ? '<div class="dupnote">On more than one row in the sheet: fix the sheet first.</div>' : '') +
      '<div class="sizes">' + h.t.sizes.map(function (sz, si) {
        var q = h.r.qty[si] || 0;
        return '<button ' + (dup ? 'disabled ' : '') + 'class="' + (q <= 0 ? 'zero' : '') + '" data-art="' + esc(h.r.article) + '" data-size="' + esc(sz) + '">' +
          esc(sz) + '<small>' + q + ' in stock</small></button>';
      }).join('') + '</div></div>';
  }).join('');
}
function openSheet(id) { $(id).classList.add('show'); }
function closeSheet(id) { $(id).classList.remove('show'); }
function loadTeam() {
  $('teamBody').innerHTML = '<div class="empty">Loading…</div>';
  api('today').then(function (d) {
    if (!d || !d.ok) throw new Error((d && d.msg) || 'error');
    var names = Object.keys(d.by || {});
    var rows = names.map(function (n) { return '<div class="trow"><span>' + esc(n) + '</span><b>' + (d.by[n] || 0) + '</b></div>'; }).join('');
    var rec = (d.recent || []).map(function (r) {
      return '<div class="tsmall"><span>' + esc(r.t + ' ' + r.who) + '</span><span class="mono">' + esc(r.sku) + '</span><span>' + (r.qty > 0 ? '+' : '') + esc(r.qty) + '</span></div>';
    }).join('');
    $('teamBody').innerHTML = rows + '<div class="trow"><span>Total pairs in today</span><b>' + (d.total || 0) + '</b></div>' +
      (rec ? '<h4 style="margin:18px 4px 4px">Latest</h4>' + rec : '<div class="empty">No stock in yet today.</div>');
  }).catch(function () { $('teamBody').innerHTML = '<div class="empty">Could not load. Check the connection and try again.</div>'; });
}

/* ============ 10. START ============ */
function bind() {
  $('names').addEventListener('click', function (e) { var b = e.target.closest('[data-name]'); if (b) pickWho(b.getAttribute('data-name')); });
  $('whoBtn').addEventListener('click', function () { showWho(); });
  $('startBtn').addEventListener('click', camStart);
  $('stopBtn').addEventListener('click', function () { camStop(); render(); });
  $('torchBtn').addEventListener('click', toggleTorch);
  $('photoBtn').addEventListener('click', function () { audioUnlock(); if (!S.user) { showWho(); return; } $('photoInput').click(); });
  $('photoInput').addEventListener('change', function () { var f = this.files && this.files[0]; this.value = ''; onPhoto(f); });
  $('qMinus').addEventListener('click', function () { setQty(S.qty - 1); });
  $('qPlus').addEventListener('click', function () { setQty(S.qty + 1); });
  $('qInput').addEventListener('change', function () { setQty(parseInt(this.value, 10)); });
  $('searchBtn').addEventListener('click', function () { openSheet('searchSheet'); setTimeout(function () { $('sq').focus(); }, 60); runSearch(); });
  $('searchClose').addEventListener('click', function () { closeSheet('searchSheet'); });
  $('sq').addEventListener('input', runSearch);
  $('sq').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (parseSku_(this.value)) { audioUnlock(); addScan(this.value, 'typed'); this.value = ''; runSearch(); }
  });
  $('hits').addEventListener('click', function (e) {
    var b = e.target.closest('[data-art]'); if (!b || b.disabled) return;
    audioUnlock(); addManual(b.getAttribute('data-art'), b.getAttribute('data-size')); runSearch();
  });
  $('teamBtn').addEventListener('click', function () { openSheet('teamSheet'); loadTeam(); });
  $('camHelpBtn').addEventListener('click', openCamHelp);
  $('camHelpClose').addEventListener('click', function () { closeSheet('camHelpSheet'); });
  $('camHelpRetry').addEventListener('click', function () { closeSheet('camHelpSheet'); camStart(); });
  $('linkBanner').addEventListener('click', function () {
    $('apiInput').value = S.api || ''; $('apiBack').style.display = '';
    $('setupScreen').classList.add('show'); $('appMain').style.display = 'none';
  });
  $('apiBack').addEventListener('click', function () { $('setupScreen').classList.remove('show'); $('appMain').style.display = ''; });
  /* Chrome offers to install a proper app (own icon, full screen); show our own
     button for it, so nobody has to find the menu item (renamed in Chrome 150). */
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); S.installEvt = e; $('installBtn').classList.add('show');
  });
  window.addEventListener('appinstalled', function () { S.installEvt = null; $('installBtn').classList.remove('show'); toast('Stock In is on the home screen'); });
  $('installBtn').addEventListener('click', function () {
    var e = S.installEvt; if (!e) return;
    S.installEvt = null; $('installBtn').classList.remove('show');
    try { e.prompt(); } catch (x) {}
  });
  $('teamClose').addEventListener('click', function () { closeSheet('teamSheet'); });
  $('refreshBtn').addEventListener('click', function () { refreshInventory(false); });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest('[data-undo]'); if (!b) return;
    if (!b.classList.contains('arm')) {                 // two taps: first arms, second undoes
      b.classList.add('arm'); b.textContent = 'Undo?';
      setTimeout(function () { if (b.isConnected) { b.classList.remove('arm'); b.textContent = 'Undo'; } }, 3000);
      return;
    }
    undo(opById(b.getAttribute('data-undo')));
  });
  $('failBanner').addEventListener('click', function () { S.unseenFails = 0; render(); $('list').scrollIntoView({ behavior: 'smooth' }); });
  $('apiSave').addEventListener('click', function () {
    var v = $('apiInput').value.trim();
    if (/\\/macros\\/library\\//.test(v)) { toast('That is the Library link. Copy the one under "Web app", ending in /exec.'); return; }
    if (!/^https:\\/\\/script\\.google(usercontent)?\\.com\\/.+/.test(v)) { toast('That is not an Apps Script link'); return; }
    var old = S.api; S.api = v; toast('Checking the link…');
    fetchCall('ping', null, 10000).then(function (r) {
      if (!(r && r.ok && r.app === 'lfe-stock-in')) throw new Error('NOT_OURS');
      save(true); location.reload();
    }).catch(function () { S.api = old; toast('That link did not answer. Use the /exec link, with access set to Anyone.'); });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (CAM.running) camStop(true); return; }
    if (CAM.wanted && !CAM.running) camStart();
    if (Date.now() - S.invOkAt > 60000) refreshInventory(true);
    scheduleFlush(0);
  });
  window.addEventListener('online', function () { S.nextTry = 0; scheduleFlush(0); if (Date.now() - S.invOkAt > 60000) refreshInventory(true); });
  window.addEventListener('storage', function (e) {
    if (e.key !== LS || !e.newValue) return;
    var d; try { d = JSON.parse(e.newValue); } catch (x) { return; }
    if (d && mergeIn(d.ops)) { render(); scheduleFlush(300); }
  });
  window.addEventListener('beforeunload', function (e) {
    save(true);
    if (S.ops.some(function (o) { return o.st === 'pend' || o.st === 'send'; })) { e.preventDefault(); e.returnValue = ''; }
  });
  setInterval(function () {
    if (S.ops.some(function (o) { return o.st === 'pend'; })) scheduleFlush(0);
    var every = S.invOkAt ? 180000 : 15000;            // no list from the server yet: keep trying
    if (!document.hidden && Date.now() - Math.max(S.invOkAt, S.invTriedAt) > every) refreshInventory(true);
    renderInvInfo();
  }, 15000);
}

/* A team link carries the sheet link (and maybe the name) after '#'. The part
   after '#' never reaches any server; it is read once and then removed. */
function readLinkHash() {
  var h = location.hash || '', m = /[#&]api=([^&]*)/.exec(h), w = /[#&]who=([^&]*)/.exec(h);
  if (m && m[1]) S.api = decodeURIComponent(m[1]);
  if (w && w[1]) S.user = decodeURIComponent(w[1]);
  if (m || w) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} }
  return !!(m || w);
}
function start() {
  load();
  try { var saved = JSON.parse(localStorage.getItem(LSI) || 'null'); if (saved) setInventory(saved, true); } catch (e) {}
  if (!IN_GAS) {
    if (CFG.api) S.api = CFG.api;
    readLinkHash();
    window.addEventListener('hashchange', function () {          // a team link opened while the app is already open
      if (readLinkHash()) { save(true); location.reload(); }
    });
  }
  if (S.user && S.operators.indexOf(S.user) < 0) S.user = '';
  save(true);
  bind();
  setQty(1);
  $('ver').textContent = 'Version ' + VERSION + (IN_GAS ? '' : ' · scanner');
  $('whoBtn').textContent = S.user || 'Pick name';
  if (IN_GAS) {
    $('startBtn').textContent = CFG.scanner ? 'Open the scanner' : 'Start scanning';
  } else {
    $('startBtn').textContent = 'Start scanning';
    if (!S.api) { $('setupScreen').classList.add('show'); $('appMain').style.display = 'none'; return; }
  }
  if (!S.user) showWho();
  render();
  refreshInventory(true); scheduleFlush(300);
  if (!IN_GAS) checkApi();
}
start();
}
</script>
</body>
</html>
`;

