/**
 * Employee status (Active / Inactive) for the Payslip Inquiry portal.
 *
 * WIRING (edit your existing Apps Script, then Deploy > Manage deployments > New version):
 *
 *  1. Paste this whole file into the Apps Script project as a new file (e.g. Status.gs).
 *  2. Script Properties: set ADMIN_PASSWORD to your admin password (or, if your existing
 *     code hardcodes it, change the one line in checkAdminPassword_ below).
 *  3. In your existing doGet(e), at the very top:
 *        var sr = handleStatusGet_(e);
 *        if (sr) return jsonOut_(sr);
 *     and in the payslip lookup branch (?acct=&lastname=), BEFORE the last-name check:
 *        if (isInactive_(e.parameter.acct)) return jsonOut_({ status: 'inactive' });
 *  4. In your existing doPost(e), after parsing the body (var body = JSON.parse(e.postData.contents);):
 *        var pr = handleStatusPost_(body);
 *        if (pr) return jsonOut_(pr);
 *     and in the existing upload branch (body.rows), at its start:
 *        if (!checkAdminPassword_(body.password)) return jsonOut_({ status: 'wrongpassword', message: 'Wrong password' });
 *  5. The Status tab is created automatically on the first deactivation.
 *
 * Absent from the Status tab = Active. No Status tab = everyone Active (fail-open).
 */

var STATUS_SHEET = 'Status';

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkAdminPassword_(pw) {
  var real = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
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

function isInactive_(acct) {
  var s = readStatus_()[normAcct_(acct)];
  return !!s && s.status.toLowerCase() === 'inactive';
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

function dataSheet_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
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

function handleStatusGet_(e) {
  var p = e.parameter || {};
  if (p.action === 'checkStatus') {
    return { status: 'ok', state: isInactive_(p.acct) ? 'inactive' : 'active' };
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
