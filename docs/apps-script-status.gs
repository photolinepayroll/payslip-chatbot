/**
 * Employee status (Active / Inactive) for the Payslip Inquiry portal.
 *
 * Install: add this as a SEPARATE file (Status.gs) next to Code.gs. Do not replace Code.gs.
 * The ready-to-paste Code.gs with the wiring already done is docs/apps-script-Code.gs.
 *
 * Uses the existing `const ADMIN_PASSWORD` from Code.gs (falls back to a Script Property
 * named ADMIN_PASSWORD if that constant does not exist).
 * The Status tab is created automatically on the first deactivation.
 * Absent from the Status tab = Active. No Status tab = everyone Active (fail-open).
 * The payslip data sheet is the first tab that is not named "Status".
 */

var STATUS_SHEET = 'Status';

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkAdminPassword_(pw) {
  var real = (typeof ADMIN_PASSWORD !== 'undefined')
    ? ADMIN_PASSWORD
    : PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  return !!real && String(pw) === real;
}

function normAcct_(v) {
  return String(v == null ? '' : v).trim().replace(/^'/, '');
}

function statusSheet_(create) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(STATUS_SHEET);
  if (!sh && create) {
    sh = ss.insertSheet(STATUS_SHEET);
    sh.appendRow(['Account No', 'Status', 'Updated']);
    sh.getRange('A:A').setNumberFormat('@');
  }
  return sh;
}

function readStatus_() {
  var sh = statusSheet_(false), map = {};
  if (!sh) return map;
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    var a = normAcct_(vals[i][0]);
    if (a) map[a] = { status: String(vals[i][1]).trim(), updated: vals[i][2] };
  }
  return map;
}

// True when the typed account number matches at least one payslip account and every
// matching account is Inactive. Employees type the last digits, so match like the lookup does.
function isInactive_(acct) {
  var typed = normAcct_(acct);
  if (!typed) return false;
  var statuses = readStatus_();
  var anyInactive = Object.keys(statuses).some(function (k) { return statuses[k].status.toLowerCase() === 'inactive'; });
  if (!anyInactive) return false; // common case: skip reading the data sheet
  var vals = dataSheet_().getDataRange().getValues();
  var matched = {}, n = 0;
  for (var i = 0; i < vals.length; i++) {
    var a = normAcct_(vals[i][0]);
    if (!a || !/\d/.test(a) || matched[a]) continue;
    if (acctMatches_(a, typed)) { matched[a] = true; n++; }
  }
  if (!n) return false;
  return Object.keys(matched).every(function (a) {
    return !!statuses[a] && statuses[a].status.toLowerCase() === 'inactive';
  });
}

function writeStatus_(accts, status) {
  var sh = statusSheet_(true);
  var vals = sh.getDataRange().getValues();
  var rowOf = {};
  for (var i = 1; i < vals.length; i++) rowOf[normAcct_(vals[i][0])] = i + 1;
  var now = new Date(), fresh = [];
  accts.forEach(function (a) {
    if (rowOf[a]) sh.getRange(rowOf[a], 2, 1, 2).setValues([[status, now]]);
    else fresh.push([a, status, now]);
  });
  if (fresh.length) sh.getRange(sh.getLastRow() + 1, 1, fresh.length, 3).setValues(fresh);
}

// The payslip data sheet: first tab not named "Status". Do not use getActiveSheet():
// creating the Status tab makes it the active sheet.
function dataSheet_() {
  var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName() !== STATUS_SHEET) return sheets[i];
  }
  return sheets[0];
}

// Same matching rules as the employee lookup in Code.gs (leading zeros / last digits).
function acctMatches_(rowAcct, acct) {
  var search = acct.replace(/^0+/, '');
  var rowSearch = rowAcct.replace(/^0+/, '');
  if (!search) return rowAcct === acct;
  return rowAcct === acct || rowSearch === search ||
         rowAcct.slice(-acct.length) === acct || rowAcct.slice(-search.length) === search;
}

function nameFromResponse_(resp) {
  var s = String(resp || '');
  var m = s.match(/Name\s*:\s*([^\t]*)/);
  if (m) return m[1].trim().replace(/,\s*$/, '');
  m = s.match(/Date:[\d\/]+\s+(.+?)\s+SALARY:/);
  return m ? m[1].trim() : '';
}

function directory_() {
  var vals = dataSheet_().getDataRange().getValues(), dir = {};
  for (var i = 0; i < vals.length; i++) {
    var a = normAcct_(vals[i][0]);
    if (!a || !/\d/.test(a)) continue;
    var n = nameFromResponse_(vals[i][1]);
    if (!(a in dir) || (!dir[a] && n)) dir[a] = n;
  }
  return dir;
}

function adminList_(q) {
  q = String(q || '').trim().toLowerCase();
  var statuses = readStatus_(), dir = directory_();
  var results = [], inactive = [];
  if (q) {
    Object.keys(dir).forEach(function (a) {
      if (results.length >= 25) return;
      var n = dir[a];
      if (a.toLowerCase().indexOf(q) !== -1 || n.toLowerCase().indexOf(q) !== -1) {
        results.push({ acct: a, name: n, state: (statuses[a] && statuses[a].status.toLowerCase() === 'inactive') ? 'Inactive' : 'Active' });
      }
    });
  }
  Object.keys(statuses).forEach(function (a) {
    if (statuses[a].status.toLowerCase() === 'inactive') {
      var u = statuses[a].updated;
      inactive.push({ acct: a, name: dir[a] || '', updated: u instanceof Date ? u.toISOString() : String(u || '') });
    }
  });
  return { status: 'ok', results: results, inactive: inactive };
}

// Every employee (one row per account) with name and status, sorted by name. For the Excel export.
function listEmployees_() {
  var statuses = readStatus_(), dir = directory_();
  var list = Object.keys(dir).map(function (a) {
    var st = statuses[a];
    return { acct: a, name: dir[a], state: (st && st.status.toLowerCase() === 'inactive') ? 'Inactive' : 'Active' };
  });
  list.sort(function (x, y) {
    var nx = (x.name || '\uffff').toLowerCase(), ny = (y.name || '\uffff').toLowerCase();
    return nx < ny ? -1 : (nx > ny ? 1 : 0);
  });
  return { status: 'ok', employees: list };
}

function handleStatusGet_(e) {
  var p = e.parameter || {};
  if (p.action === 'checkStatus') {
    return { status: 'ok', state: isInactive_(p.acct) ? 'inactive' : 'active' };
  }
  if (p.action === 'listEmployees') {
    if (!checkAdminPassword_(p.password)) return { status: 'wrongpassword', message: 'Wrong password' };
    return listEmployees_();
  }
  if (p.action === 'getStatus') {
    if (!checkAdminPassword_(p.password)) return { status: 'wrongpassword', message: 'Wrong password' };
    return adminList_(p.q);
  }
  return null;
}

function handleStatusPost_(body) {
  if (!body || (body.action !== 'setStatus' && body.action !== 'bulkSetStatus')) return null;
  if (!checkAdminPassword_(body.password)) return { status: 'wrongpassword', message: 'Wrong password' };
  if (body.status !== 'Active' && body.status !== 'Inactive') return { status: 'error', message: 'Invalid status' };
  var newStatus = body.status;
  var dir = directory_();
  if (body.action === 'setStatus') {
    var a = normAcct_(body.acct);
    if (!(a in dir)) return { status: 'error', message: 'Account not found' };
    withLock_(function () { writeStatus_([a], newStatus); });
    return { status: 'ok' };
  }
  var found = [], notFound = [], seen = {};
  (body.accts || []).forEach(function (x) {
    var a = normAcct_(x);
    if (!a || seen[a]) return;
    seen[a] = true;
    if (a in dir) found.push(a); else notFound.push(a);
  });
  if (!body.dryRun) withLock_(function () { writeStatus_(found, newStatus); });
  return { status: 'ok', updated: found, notFound: notFound };
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { fn(); } finally { lock.releaseLock(); }
}
