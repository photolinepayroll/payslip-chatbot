// Code.gs — payslip backend. Your original logic, plus employee deactivation wiring.
// Requires the separate file Status.gs (contents of docs/apps-script-status.gs).
//
// IMPORTANT: this repo is public, so the admin password is NOT in this file.
// When you paste this into Code.gs, keep (or re-add) your own line at the very top:
//     const ADMIN_PASSWORD = '<your admin password>';

function respond(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);

    // Admin status actions (setStatus / bulkSetStatus) — password checked inside
    const pr = handleStatusPost_(data);
    if (pr) return respond(pr);

    // Payslip upload — admin only
    if (!checkAdminPassword_(data.password)) {
      return respond({ status: 'wrongpassword', message: 'Wrong password' });
    }
    const sheet = dataSheet_();
    const rows = data.rows;
    rows.forEach(function(row) {
      sheet.appendRow([row['Account No'], row['Response']]);
    });
    return respond({ status: 'ok' });
  } catch(err) {
    return respond({ status: 'error', message: err.message });
  }
}

function doGet(e) {
  const action = e.parameter.action;

  if (action === 'checkPassword') {
    const ok = e.parameter.password === ADMIN_PASSWORD;
    return respond({ status: ok ? 'ok' : 'error' });
  }

  // checkStatus (employee step 1) and getStatus (admin search/list)
  const sr = handleStatusGet_(e);
  if (sr) return respond(sr);

  const acct = (e.parameter.acct || '').trim().replace(/^'/, '');
  if (!acct) {
    return respond({ status: 'error', message: 'No account number provided' });
  }

  // Deactivated employees cannot retrieve payslips (enforced here, server-side)
  if (isInactive_(acct)) {
    return respond({ status: 'inactive' });
  }

  const lastname = (e.parameter.lastname || '').trim().toLowerCase();

  const sheet = dataSheet_();
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const acctIdx = headers.indexOf('Account No');
  const respIdx = headers.indexOf('Response');

  const search = acct.replace(/^0+/, '');
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const rowAcct = String(data[i][acctIdx] || '').replace(/^'/, '').trim();
    const rowSearch = rowAcct.replace(/^0+/, '');
    if (rowAcct === acct || rowSearch === search ||
        rowAcct.slice(-acct.length) === acct || rowAcct.slice(-search.length) === search) {
      rows.push({ 'Account No': rowAcct, 'Response': String(data[i][respIdx] || '') });
    }
  }

  if (rows.length === 0) {
    return respond({ status: 'ok', rows: [] });
  }

  // Verify last name against name in payslip
  const firstResponse = rows[0]['Response'];
  const nameMatch = firstResponse.match(/Date:[\d\/]+\s+(.+?)\s+SALARY:/);
  if (nameMatch) {
    const fullName = nameMatch[1].toLowerCase();
    if (!fullName.includes(lastname)) {
      return respond({ status: 'wrongname' });
    }
  }

  return respond({ status: 'ok', rows: rows });
}
