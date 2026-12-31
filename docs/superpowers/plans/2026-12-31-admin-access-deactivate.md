# Admin Access & Employee Deactivation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an Admin Panel (upload moved inside it, plus single and bulk employee deactivation) so employees who left the company can no longer retrieve payslips.

**Architecture:** Status is stored in a new `Status` tab of the existing Google Sheet (absent = Active; missing tab = everyone Active). All enforcement is in the Google Apps Script, whose new code lives in `docs/apps-script-status.gs` for the owner to paste in and redeploy. The single-file `index.html` gets a tabbed admin panel and a pre-check at the employee's step 1.

**Tech Stack:** Vanilla HTML/CSS/JS in `index.html`; Google Apps Script; tests with `node:test` (Apps Script logic via `vm` with a fake spreadsheet) and Playwright (front end, with `page.route` mocking the Apps Script URL). Spec: `docs/superpowers/specs/2026-12-31-admin-access-deactivate-design.md`.

**Conventions for every commit:** end the message with

```
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_0136bsvZtRYYUZd6T9dYNArN
```

**Assumptions to confirm with the owner (the Apps Script is not in this repo):**
- Payslip data is on the first tab of the Sheet (`getSheets()[0]`), column A = `Account No`, column B = `Response`.
- The admin password can be read from Script Property `ADMIN_PASSWORD`. If the existing script hardcodes it, change the one line in `checkAdminPassword_`.

## File Structure

- Create `docs/apps-script-status.gs` — status storage, directory/search, admin handlers, wiring instructions in header comment.
- Create `tests/apps-script-status.test.js` — runs the `.gs` in a `vm` against a fake spreadsheet.
- Create `tests/helpers.js` — Playwright page + mocked Apps Script.
- Create `tests/admin-ui.test.js` — front-end tests.
- Modify `index.html` — admin markup/CSS/JS, step-1 status check, upload sends password, `.txt` accepted.
- Modify `CHANGELOG.md`, `CLAUDE.md`, `resume.md`.

---

### Task 1: Apps Script status module (with tests)

**Files:**
- Create: `docs/apps-script-status.gs`
- Test: `tests/apps-script-status.test.js`

- [ ] **Step 1: Write the failing test**

Create `tests/apps-script-status.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function fakeSheet(rows) {
  const s = { rows: rows.map(r => r.slice()) };
  s.getDataRange = () => ({ getValues: () => s.rows.map(r => r.slice()) });
  s.appendRow = r => { s.rows.push(r.slice()); };
  s.getLastRow = () => s.rows.length;
  s.getRange = (row, col, nr, nc) => ({
    setValues: v => { for (let j = 0; j < nc; j++) { s.rows[row - 1][col - 1 + j] = v[0][j]; } },
    setNumberFormat: () => {}
  });
  return s;
}

function load(withStatusTab) {
  const data = fakeSheet([
    ['Account No', 'Response'],
    ['11112222', '12/15/2026 \tName :Patani, Jude Hitalia,\tDAYS=10,\tGross salary=9,191.41,'],
    ['33334444', 'Date:12/15/2026 ALISEN, MARIA SALARY:1,000.00'],
    ['11112222', '12/30/2026 \tName :Patani, Jude Hitalia,\tDAYS=11,']
  ]);
  const sheets = { Data: data };
  if (withStatusTab) sheets.Status = fakeSheet([['Account No', 'Status', 'Updated']]);
  const ss = {
    getSheets: () => [data],
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = fakeSheet([]))
  };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'secret' }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: t => ({ text: t, setMimeType() { return this; } })
    },
    Date, JSON, String, Object, Array, RegExp
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'docs', 'apps-script-status.gs'), 'utf8'), ctx);
  return { ctx, sheets };
}

test('everyone is active when the Status tab does not exist', () => {
  const { ctx } = load(false);
  assert.strictEqual(ctx.isInactive_('11112222'), false);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.handleStatusGet_({ parameter: { action: 'checkStatus', acct: '11112222' } }))), { status: 'ok', state: 'active' });
});

test('setStatus requires the admin password and a known account', () => {
  const { ctx } = load(true);
  const bad = ctx.handleStatusPost_({ action: 'setStatus', password: 'nope', acct: '11112222', status: 'Inactive' });
  assert.strictEqual(bad.status, 'wrongpassword');
  const unknown = ctx.handleStatusPost_({ action: 'setStatus', password: 'secret', acct: '99999999', status: 'Inactive' });
  assert.strictEqual(unknown.status, 'error');
  assert.strictEqual(ctx.isInactive_('99999999'), false);
});

test('deactivate then reactivate', () => {
  const { ctx, sheets } = load(true);
  const r = ctx.handleStatusPost_({ action: 'setStatus', password: 'secret', acct: '11112222', status: 'Inactive' });
  assert.strictEqual(r.status, 'ok');
  assert.strictEqual(ctx.isInactive_('11112222'), true);
  assert.strictEqual(ctx.handleStatusGet_({ parameter: { action: 'checkStatus', acct: '11112222' } }).state, 'inactive');
  ctx.handleStatusPost_({ action: 'setStatus', password: 'secret', acct: '11112222', status: 'Active' });
  assert.strictEqual(ctx.isInactive_('11112222'), false);
  assert.strictEqual(sheets.Status.rows.length, 2); // header + one row, updated in place
});

test('Status tab is created on first write', () => {
  const { ctx, sheets } = load(false);
  ctx.handleStatusPost_({ action: 'setStatus', password: 'secret', acct: '33334444', status: 'Inactive' });
  assert.ok(sheets.Status);
  assert.strictEqual(ctx.isInactive_('33334444'), true);
});

test('bulk: dryRun changes nothing, real run skips unknown accounts', () => {
  const { ctx } = load(true);
  const dry = ctx.handleStatusPost_({ action: 'bulkSetStatus', password: 'secret', accts: ['11112222', '55555555'], status: 'Inactive', dryRun: true });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(dry.updated)), ['11112222']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(dry.notFound)), ['55555555']);
  assert.strictEqual(ctx.isInactive_('11112222'), false);
  ctx.handleStatusPost_({ action: 'bulkSetStatus', password: 'secret', accts: ['11112222', '55555555'], status: 'Inactive' });
  assert.strictEqual(ctx.isInactive_('11112222'), true);
  assert.strictEqual(ctx.isInactive_('55555555'), false);
});

test('getStatus needs the password, searches by account and name, lists inactive', () => {
  const { ctx } = load(true);
  assert.strictEqual(ctx.handleStatusGet_({ parameter: { action: 'getStatus', password: 'x', q: 'ali' } }).status, 'wrongpassword');
  ctx.handleStatusPost_({ action: 'setStatus', password: 'secret', acct: '33334444', status: 'Inactive' });
  const byName = ctx.handleStatusGet_({ parameter: { action: 'getStatus', password: 'secret', q: 'patani' } });
  assert.strictEqual(byName.results.length, 1); // two payslip rows, one employee
  assert.strictEqual(byName.results[0].name, 'Patani, Jude Hitalia');
  assert.strictEqual(byName.results[0].state, 'Active');
  const byAcct = ctx.handleStatusGet_({ parameter: { action: 'getStatus', password: 'secret', q: '3333' } });
  assert.strictEqual(byAcct.results[0].name, 'ALISEN, MARIA');
  assert.strictEqual(byAcct.results[0].state, 'Inactive');
  assert.strictEqual(byAcct.inactive.length, 1);
  assert.strictEqual(byAcct.inactive[0].acct, '33334444');
  const none = ctx.handleStatusGet_({ parameter: { action: 'getStatus', password: 'secret', q: '' } });
  assert.strictEqual(none.results.length, 0);
});

test('handlers return null for unrelated requests', () => {
  const { ctx } = load(true);
  assert.strictEqual(ctx.handleStatusGet_({ parameter: { acct: '1', lastname: 'x' } }), null);
  assert.strictEqual(ctx.handleStatusPost_({ rows: [] }), null);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd /home/user/payslip-chatbot && node --test tests/apps-script-status.test.js`
Expected: FAIL — `ENOENT ... docs/apps-script-status.gs`.

- [ ] **Step 3: Write the module**

Create `docs/apps-script-status.gs`:

```js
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
  return !!s && s.status === 'Inactive';
}

function writeStatus_(accts, status) {
  var sh = statusSheet_(true);
  var vals = sh.getDataRange().getValues();
  var rowOf = {};
  for (var i = 1; i < vals.length; i++) rowOf[normAcct_(vals[i][0])] = i + 1;
  var now = new Date();
  accts.forEach(function (a) {
    if (rowOf[a]) {
      sh.getRange(rowOf[a], 2, 1, 2).setValues([[status, now]]);
    } else {
      sh.appendRow([a, status, now]);
      rowOf[a] = sh.getLastRow();
    }
  });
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
        results.push({ acct: a, name: n, state: (statuses[a] && statuses[a].status === 'Inactive') ? 'Inactive' : 'Active' });
      }
    });
  }
  Object.keys(statuses).forEach(function (a) {
    if (statuses[a].status === 'Inactive') {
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
  var newStatus = body.status === 'Inactive' ? 'Inactive' : 'Active';
  var dir = directory_();
  if (body.action === 'setStatus') {
    var a = normAcct_(body.acct);
    if (!(a in dir)) return { status: 'error', message: 'Account not found' };
    writeStatus_([a], newStatus);
    return { status: 'ok' };
  }
  var found = [], notFound = [], seen = {};
  (body.accts || []).forEach(function (x) {
    var a = normAcct_(x);
    if (!a || seen[a]) return;
    seen[a] = true;
    if (a in dir) found.push(a); else notFound.push(a);
  });
  if (!body.dryRun) writeStatus_(found, newStatus);
  return { status: 'ok', updated: found, notFound: notFound };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/apps-script-status.test.js`
Expected: 7 tests, all PASS.

- [ ] **Step 5: Commit**

```bash
git add docs/apps-script-status.gs tests/apps-script-status.test.js
git commit -m "Add Apps Script status module for employee deactivation"
```

---

### Task 2: Admin panel shell — upload moves inside, login/logout

**Files:**
- Create: `tests/helpers.js`, `tests/admin-ui.test.js`
- Modify: `index.html` (CSS after line 22; markup lines 91-104; script near line 144 and `checkPassword`)

- [ ] **Step 1: Write the test helper**

Create `tests/helpers.js`:

```js
const { chromium } = require('playwright');
const path = require('path');

const INDEX = 'file://' + path.resolve(__dirname, '..', 'index.html');

// handler({method, params, body}) -> JSON reply for any request to the Apps Script URL.
async function openPage(handler) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const calls = [];
  await page.route('**/*', route => {
    const req = route.request();
    const url = req.url();
    if (url.startsWith('file://') || url.startsWith('data:')) return route.continue();
    if (url.includes('script.google.com')) {
      const params = Object.fromEntries(new URL(url).searchParams);
      const body = req.method() === 'POST' ? JSON.parse(req.postData() || '{}') : null;
      const call = { method: req.method(), params, body };
      calls.push(call);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(handler(call))
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
  await page.goto(INDEX);
  return { browser, page, calls };
}

async function adminLogin(page) {
  await page.click('.admin-toggle');
  await page.fill('#adminPass', 'good');
  await page.click('#adminLogin button');
  await page.waitForSelector('#adminPanel', { state: 'visible' });
}

const okPassword = call => (call.params.action === 'checkPassword' ? { status: call.params.password === 'good' ? 'ok' : 'bad' } : null);

module.exports = { openPage, adminLogin, okPassword };
```

- [ ] **Step 2: Write the failing test**

Create `tests/admin-ui.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const { openPage, adminLogin, okPassword } = require('./helpers');

test('upload option lives inside the admin panel, hidden until login; logout re-locks', async () => {
  const { browser, page } = await openPage(c => okPassword(c) || {});
  await page.click('.admin-toggle');
  assert.strictEqual(await page.isVisible('#uploadArea'), false);

  await page.fill('#adminPass', 'bad');
  await page.click('#adminLogin button');
  await page.waitForSelector('#passErr', { state: 'visible' });
  assert.strictEqual(await page.isVisible('#adminPanel'), false);

  await page.fill('#adminPass', 'good');
  await page.click('#adminLogin button');
  await page.waitForSelector('#adminPanel', { state: 'visible' });
  assert.strictEqual(await page.isVisible('#uploadArea'), true);
  assert.strictEqual(await page.evaluate(() => !!document.querySelector('#adminPanel #uploadArea')), true);
  assert.strictEqual(await page.isVisible('#adminLogin'), false);

  await page.click('.admin-logout');
  assert.strictEqual(await page.isVisible('#adminPanel'), false);
  assert.strictEqual(await page.isVisible('#adminLogin'), true);
  await browser.close();
});

test('admin tabs switch panes', async () => {
  const { browser, page } = await openPage(c => okPassword(c) || { status: 'ok', results: [], inactive: [] });
  await adminLogin(page);
  assert.strictEqual(await page.isVisible('#pane-upload'), true);
  await page.click('[data-tab="employees"]');
  assert.strictEqual(await page.isVisible('#pane-employees'), true);
  assert.strictEqual(await page.isVisible('#pane-upload'), false);
  await page.click('[data-tab="bulk"]');
  assert.strictEqual(await page.isVisible('#pane-bulk'), true);
  await browser.close();
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `node --test tests/admin-ui.test.js`
Expected: FAIL — timeout waiting for `#adminLogin` / `#adminPanel` (they don't exist yet).

- [ ] **Step 4: Add CSS**

In `index.html`, directly after the line `.admin-label { font-size: 12px; color: #b8860b; font-weight: 600; margin-bottom: 10px; }` insert:

```css
    .admin-tabs { display: flex; gap: 6px; margin-bottom: 10px; flex-wrap: wrap; }
    .admin-tab { font-size: 12px; padding: 6px 10px; border: 1px solid #ffe082; background: #fff; border-radius: 8px; cursor: pointer; color: #8a6d00; }
    .admin-tab.active { background: #ffe082; font-weight: 600; }
    .admin-logout { font-size: 12px; margin-top: 10px; background: none; border: none; color: #b8860b; cursor: pointer; text-decoration: underline; }
    .emp-row { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid #fff0c2; font-size: 13px; }
    .emp-row .emp-name { flex: 1; word-break: break-word; }
    .emp-state { font-size: 11px; padding: 2px 8px; border-radius: 6px; }
    .emp-state.active { background: #d4edda; color: #276749; }
    .emp-state.inactive { background: #f8d7da; color: #842029; }
    .emp-row button { font-size: 12px; padding: 4px 10px; border-radius: 6px; border: 1px solid #ccc; background: #fff; cursor: pointer; }
    .admin-pane h4 { font-size: 12px; color: #8a6d00; margin: 10px 0 4px; }
    .admin-pane textarea { width: 100%; min-height: 90px; padding: 8px; border: 1px solid #ccc; border-radius: 8px; font-size: 13px; box-sizing: border-box; }
    .admin-note { font-size: 12px; color: #555; margin-top: 6px; }
    .pw-modal { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 9000; align-items: center; justify-content: center; }
    .pw-modal-box { background: #fff; border-radius: 12px; padding: 18px; width: min(320px, 90vw); }
    .pw-modal-box input { width: 100%; margin: 10px 0; padding: 8px; border: 1px solid #ccc; border-radius: 8px; box-sizing: border-box; }
    .pw-modal-actions { display: flex; gap: 8px; justify-content: flex-end; }
```

- [ ] **Step 5: Replace the admin markup**

Replace the block from `<div class="password-row">` through `<div class="record-count" id="record-count"></div>` (still inside `#adminSection`) with:

```html
      <div class="password-row" id="adminLogin">
        <input type="password" id="adminPass" placeholder="I-type ang admin password" onkeydown="if(event.key==='Enter')checkPassword()">
        <button onclick="checkPassword()">Enter</button>
      </div>
      <div class="err" id="passErr">Incorrect password. Please try again.</div>
      <div id="adminPanel" style="display:none">
        <div class="admin-tabs">
          <button class="admin-tab active" data-tab="upload" onclick="showAdminTab('upload')">Upload Payslips</button>
          <button class="admin-tab" data-tab="employees" onclick="showAdminTab('employees')">Employees</button>
          <button class="admin-tab" data-tab="bulk" onclick="showAdminTab('bulk')">Bulk Deactivate</button>
        </div>
        <div class="admin-pane" id="pane-upload">
          <div class="upload-area" id="uploadArea" onclick="document.getElementById('xlfile').click()">
            <span style="font-size:20px">📂</span>
            <span class="upload-label" id="upload-label">Upload payroll file (.xlsx / .csv / .txt, per cutoff)</span>
            <span class="upload-badge" id="upload-badge">✓ Na-upload</span>
          </div>
          <div class="record-count" id="record-count"></div>
        </div>
        <div class="admin-pane" id="pane-employees" style="display:none">
          <div class="password-row">
            <input type="text" id="empQuery" placeholder="Account no. or name" onkeydown="if(event.key==='Enter')searchEmployees()">
            <button onclick="searchEmployees()">Search</button>
          </div>
          <div class="admin-note" id="empMsg"></div>
          <div id="empResults"></div>
          <h4>Deactivated employees</h4>
          <div id="empInactive"></div>
        </div>
        <div class="admin-pane" id="pane-bulk" style="display:none">
          <textarea id="bulkText" placeholder="Paste account numbers (one per line or comma-separated)"></textarea>
          <div class="password-row">
            <input type="file" id="bulkFile" accept=".xlsx,.xls,.csv,.txt">
            <button onclick="bulkPreview()">Preview</button>
          </div>
          <div class="admin-note" id="bulkPreview"></div>
          <button id="bulkConfirm" style="display:none;margin-top:8px" onclick="bulkConfirm()">Deactivate</button>
        </div>
        <button class="admin-logout" onclick="adminLogout()">Logout</button>
      </div>
```

Also add the password modal directly before the line `<input type="file" id="xlfile" ...>`, and add `.txt` to that input:

```html
    <div class="pw-modal" id="pwModal" style="display:none">
      <div class="pw-modal-box">
        <div id="pwModalMsg" style="font-size:14px"></div>
        <input type="password" id="pwModalInput" placeholder="Admin password">
        <div class="pw-modal-actions">
          <button id="pwModalCancel">Cancel</button>
          <button id="pwModalOk">Confirm</button>
        </div>
      </div>
    </div>
    <input type="file" id="xlfile" accept=".xlsx,.xls,.csv,.txt" style="display:none">
```

(Delete the old `<input type="file" id="xlfile" accept=".xlsx,.xls,.csv" ...>` line.)

- [ ] **Step 6: Update login JS and add shell functions**

Directly under `const SHEET_URL = '...';` add:

```js
    let _adminPw = null;
```

In `checkPassword()`, replace the success branch (the five lines from `document.getElementById('uploadArea').classList.add('unlocked');` through the `addBotMsg('✅ Admin access granted! ...')` line) with:

```js
            _adminPw = val;
            document.getElementById('adminLogin').style.display = 'none';
            document.getElementById('adminPanel').style.display = 'block';
            document.getElementById('uploadArea').classList.add('unlocked');
            document.getElementById('passErr').style.display = 'none';
            document.getElementById('adminPass').value = '';
            showAdminTab('upload');
```

Right after the `checkPassword` function add:

```js
    function showAdminTab(name) {
      ['upload', 'employees', 'bulk'].forEach(function(t) {
        document.getElementById('pane-' + t).style.display = (t === name) ? 'block' : 'none';
      });
      document.querySelectorAll('.admin-tab').forEach(function(b) {
        b.classList.toggle('active', b.getAttribute('data-tab') === name);
      });
      if (name === 'employees') searchEmployees();
    }

    function adminLogout() {
      _adminPw = null;
      document.getElementById('adminPanel').style.display = 'none';
      document.getElementById('adminLogin').style.display = '';
      document.getElementById('uploadArea').classList.remove('unlocked');
    }
```

Note: `showAdminTab('employees')` calls `searchEmployees()` which Task 3 defines; until then add a temporary stub at the bottom of this script: `function searchEmployees() {}` (Task 3 Step 3 replaces it).

- [ ] **Step 7: Run to verify it passes**

Run: `node --test tests/admin-ui.test.js`
Expected: 2 tests PASS.

- [ ] **Step 8: Commit**

```bash
git add index.html tests/helpers.js tests/admin-ui.test.js
git commit -m "Add tabbed admin panel; move payslip upload inside it"
```

---

### Task 3: Employees tab — search, deactivate, reactivate

**Files:**
- Modify: `index.html` (script block; replace the `searchEmployees` stub)
- Test: `tests/admin-ui.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `tests/admin-ui.test.js`:

```js
test('employees tab: search, deactivate asks the password every time, sends it to the server', async () => {
  let inactive = [];
  const handler = c => {
    const pw = okPassword(c);
    if (pw) return pw;
    if (c.params.action === 'getStatus') {
      return { status: 'ok', results: c.params.q ? [{ acct: '11112222', name: 'Patani, Jude', state: inactive.length ? 'Inactive' : 'Active' }] : [], inactive };
    }
    if (c.body && c.body.action === 'setStatus') {
      if (c.body.password !== 'good') return { status: 'wrongpassword', message: 'Wrong password' };
      inactive = c.body.status === 'Inactive' ? [{ acct: '11112222', name: 'Patani, Jude', updated: '' }] : [];
      return { status: 'ok' };
    }
    return {};
  };
  const { browser, page, calls } = await openPage(handler);
  await adminLogin(page);
  await page.click('[data-tab="employees"]');
  await page.fill('#empQuery', 'patani');
  await page.click('#pane-employees .password-row button');
  await page.waitForSelector('#empResults .emp-row');
  assert.match(await page.textContent('#empResults'), /Patani, Jude/);

  await page.click('#empResults button');            // Deactivate
  await page.waitForSelector('#pwModal', { state: 'visible' });
  await page.fill('#pwModalInput', 'wrong');
  await page.click('#pwModalOk');
  await page.waitForFunction(() => /Wrong password/.test(document.getElementById('empMsg').textContent));

  await page.click('#empResults button');            // asks again
  await page.waitForSelector('#pwModal', { state: 'visible' });
  await page.fill('#pwModalInput', 'good');
  await page.click('#pwModalOk');
  await page.waitForSelector('#empInactive .emp-row');
  assert.match(await page.textContent('#empInactive'), /11112222/);
  const posts = calls.filter(c => c.body && c.body.action === 'setStatus');
  assert.strictEqual(posts.length, 2);
  assert.strictEqual(posts[1].body.status, 'Inactive');

  await page.click('#empInactive button');           // Reactivate, password again
  await page.waitForSelector('#pwModal', { state: 'visible' });
  await page.click('#pwModalCancel');
  assert.strictEqual(calls.filter(c => c.body && c.body.action === 'setStatus').length, 2); // cancel sends nothing
  await browser.close();
});

test('employees tab escapes names from the sheet', async () => {
  const handler = c => okPassword(c) || { status: 'ok', results: [{ acct: '1', name: '<img src=x onerror=window.__x=1>', state: 'Active' }], inactive: [] };
  const { browser, page } = await openPage(handler);
  await adminLogin(page);
  await page.click('[data-tab="employees"]');
  await page.fill('#empQuery', 'x');
  await page.click('#pane-employees .password-row button');
  await page.waitForSelector('#empResults .emp-row');
  assert.strictEqual(await page.evaluate(() => window.__x), undefined);
  await browser.close();
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/admin-ui.test.js`
Expected: the two new tests FAIL (stub does nothing; `.emp-row` never appears).

- [ ] **Step 3: Implement**

In `index.html`, delete the `function searchEmployees() {}` stub and add this to the main script (after `adminLogout`):

```js
    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }

    function askAdminPassword(message) {
      return new Promise(function(resolve) {
        const m = document.getElementById('pwModal');
        const inp = document.getElementById('pwModalInput');
        const ok = document.getElementById('pwModalOk');
        const cancel = document.getElementById('pwModalCancel');
        function done(v) { m.style.display = 'none'; ok.onclick = cancel.onclick = inp.onkeydown = null; resolve(v); }
        document.getElementById('pwModalMsg').textContent = message;
        inp.value = '';
        m.style.display = 'flex';
        inp.focus();
        ok.onclick = function() { done(inp.value || null); };
        cancel.onclick = function() { done(null); };
        inp.onkeydown = function(e) { if (e.key === 'Enter') ok.onclick(); if (e.key === 'Escape') cancel.onclick(); };
      });
    }

    function adminPost(payload) {
      return fetch(SHEET_URL, { method: 'POST', body: JSON.stringify(payload) }).then(function(r) { return r.json(); });
    }

    function empRow(e) {
      const inactive = e.state === 'Inactive';
      return '<div class="emp-row">' +
        '<span class="emp-name">' + esc(e.acct) + (e.name ? ' — ' + esc(e.name) : '') + '</span>' +
        '<span class="emp-state ' + (inactive ? 'inactive' : 'active') + '">' + (inactive ? 'Inactive' : 'Active') + '</span>' +
        '<button data-acct="' + esc(e.acct) + '" data-name="' + esc(e.name) + '" data-next="' + (inactive ? 'Active' : 'Inactive') + '">' +
        (inactive ? 'Reactivate' : 'Deactivate') + '</button></div>';
    }

    function searchEmployees() {
      const q = document.getElementById('empQuery').value.trim();
      fetch(SHEET_URL + '?action=getStatus&password=' + encodeURIComponent(_adminPw) + '&q=' + encodeURIComponent(q))
        .then(function(r) { return r.json(); })
        .then(function(d) {
          if (d.status !== 'ok') { document.getElementById('empMsg').textContent = '⚠️ ' + (d.message || 'Error'); return; }
          document.getElementById('empResults').innerHTML = d.results.map(empRow).join('') || (q ? '<div class="admin-note">No match.</div>' : '');
          document.getElementById('empInactive').innerHTML =
            d.inactive.map(function(e) { return empRow({ acct: e.acct, name: e.name, state: 'Inactive' }); }).join('') || '<div class="admin-note">None.</div>';
        })
        .catch(function() { document.getElementById('empMsg').textContent = '⚠️ Cannot connect.'; });
    }

    document.getElementById('pane-employees').addEventListener('click', function(ev) {
      const b = ev.target.closest('button[data-acct]');
      if (!b) return;
      const acct = b.getAttribute('data-acct'), name = b.getAttribute('data-name'), next = b.getAttribute('data-next');
      const verb = next === 'Inactive' ? 'Deactivate' : 'Reactivate';
      askAdminPassword(verb + ' ' + acct + (name ? ' (' + name + ')' : '') + '? Enter the admin password to confirm.').then(function(pw) {
        if (!pw) return;
        return adminPost({ action: 'setStatus', password: pw, acct: acct, status: next }).then(function(d) {
          document.getElementById('empMsg').textContent = d.status === 'ok' ? '✅ ' + acct + ' is now ' + next + '.' : '⚠️ ' + (d.message || 'Error');
          if (d.status === 'ok') searchEmployees();
        });
      }).catch(function() { document.getElementById('empMsg').textContent = '⚠️ Cannot connect.'; });
    });
```

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/admin-ui.test.js`
Expected: 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/admin-ui.test.js
git commit -m "Add Employees tab with per-employee deactivate/reactivate"
```

---

### Task 4: Bulk Deactivate tab

**Files:**
- Modify: `index.html`
- Test: `tests/admin-ui.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `tests/admin-ui.test.js`:

```js
test('parseAcctList splits on newlines/commas, drops headers and duplicates', async () => {
  const { browser, page } = await openPage(c => okPassword(c) || {});
  const out = await page.evaluate(() => parseAcctList("Account No\n11112222, 33334444\n'55556666;11112222\n\n"));
  assert.deepStrictEqual(out, ['11112222', '33334444', '55556666']);
  await browser.close();
});

test('bulk deactivate: preview (dry run, session password) then confirm (password asked)', async () => {
  const handler = c => {
    const pw = okPassword(c);
    if (pw) return pw;
    if (c.body && c.body.action === 'bulkSetStatus') {
      if (c.body.password !== 'good') return { status: 'wrongpassword', message: 'Wrong password' };
      return { status: 'ok', updated: ['11112222'], notFound: ['99999999'] };
    }
    return { status: 'ok', results: [], inactive: [] };
  };
  const { browser, page, calls } = await openPage(handler);
  await adminLogin(page);
  await page.click('[data-tab="bulk"]');
  await page.fill('#bulkText', '11112222\n99999999');
  await page.click('#pane-bulk .password-row button');
  await page.waitForFunction(() => /1 account\(s\) will be deactivated, 1 not found/.test(document.getElementById('bulkPreview').textContent));
  assert.match(await page.textContent('#bulkPreview'), /99999999/);
  const dry = calls.find(c => c.body && c.body.dryRun);
  assert.strictEqual(dry.body.password, 'good');
  assert.strictEqual(calls.filter(c => c.body && c.body.action === 'bulkSetStatus' && !c.body.dryRun).length, 0);

  await page.click('#bulkConfirm');
  await page.waitForSelector('#pwModal', { state: 'visible' });
  await page.fill('#pwModalInput', 'good');
  await page.click('#pwModalOk');
  await page.waitForFunction(() => /1 account\(s\) deactivated/.test(document.getElementById('bulkPreview').textContent));
  const real = calls.find(c => c.body && c.body.action === 'bulkSetStatus' && !c.body.dryRun);
  assert.deepStrictEqual(real.body.accts, ['11112222']); // only the found accounts are sent
  assert.strictEqual(real.body.status, 'Inactive');
  await browser.close();
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/admin-ui.test.js`
Expected: both new tests FAIL (`parseAcctList is not defined`, preview never updates).

- [ ] **Step 3: Implement**

Add to the main script in `index.html` (after the employees click handler):

```js
    function parseAcctList(text) {
      const seen = {}, out = [];
      String(text || '').split(/[\s,;]+/).forEach(function(t) {
        t = t.trim().replace(/^'/, '');
        if (t && /\d/.test(t) && !seen[t]) { seen[t] = 1; out.push(t); }
      });
      return out;
    }

    let _bulkAccts = [];

    function bulkPreview() {
      const pv = document.getElementById('bulkPreview'), btn = document.getElementById('bulkConfirm');
      _bulkAccts = parseAcctList(document.getElementById('bulkText').value);
      btn.style.display = 'none';
      if (!_bulkAccts.length) { pv.textContent = 'No account numbers found.'; return; }
      pv.textContent = 'Checking ' + _bulkAccts.length + ' account(s)...';
      adminPost({ action: 'bulkSetStatus', password: _adminPw, accts: _bulkAccts, status: 'Inactive', dryRun: true })
        .then(function(d) {
          if (d.status !== 'ok') { pv.textContent = '⚠️ ' + (d.message || 'Error'); return; }
          _bulkAccts = d.updated;
          pv.textContent = d.updated.length + ' account(s) will be deactivated, ' + d.notFound.length + ' not found' +
            (d.notFound.length ? ': ' + d.notFound.join(', ') : '') + '.';
          btn.style.display = d.updated.length ? 'inline-block' : 'none';
        })
        .catch(function() { pv.textContent = '⚠️ Cannot connect.'; });
    }

    function bulkConfirm() {
      const pv = document.getElementById('bulkPreview');
      askAdminPassword('Deactivate ' + _bulkAccts.length + ' account(s)? Enter the admin password to confirm.').then(function(pw) {
        if (!pw) return;
        return adminPost({ action: 'bulkSetStatus', password: pw, accts: _bulkAccts, status: 'Inactive' }).then(function(d) {
          if (d.status !== 'ok') { pv.textContent = '⚠️ ' + (d.message || 'Error'); return; }
          pv.textContent = '✅ ' + d.updated.length + ' account(s) deactivated.';
          document.getElementById('bulkConfirm').style.display = 'none';
          document.getElementById('bulkText').value = '';
        });
      }).catch(function() { pv.textContent = '⚠️ Cannot connect.'; });
    }

    document.getElementById('bulkFile').addEventListener('change', function(e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      const ta = document.getElementById('bulkText');
      if (/\.(txt|csv)$/i.test(file.name)) {
        reader.onload = function(ev) { ta.value = (ta.value ? ta.value + '\n' : '') + ev.target.result; };
        reader.readAsText(file);
      } else {
        reader.onload = function(ev) {
          const wb = XLSX.read(ev.target.result, { type: 'array' });
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', header: 1 });
          ta.value = (ta.value ? ta.value + '\n' : '') + rows.map(function(r) { return String(r[0] || ''); }).join('\n');
        };
        reader.readAsArrayBuffer(file);
      }
      e.target.value = '';
    });
```

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/admin-ui.test.js`
Expected: 6 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/admin-ui.test.js
git commit -m "Add Bulk Deactivate tab with dry-run preview"
```

---

### Task 5: Employee side — deactivated message

**Files:**
- Modify: `index.html` (`sendMsg`, around line 974-1015 originally)
- Test: `tests/admin-ui.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `tests/admin-ui.test.js`:

```js
const DEACT = /Your account is deactivated\. Please contact HR\./;

test('inactive account at step 1: deactivated message, last name never requested', async () => {
  const handler = c => (c.params.action === 'checkStatus' ? { status: 'ok', state: c.params.acct === '11112222' ? 'inactive' : 'active' } : {});
  const { browser, page } = await openPage(handler);
  await page.fill('#userinput', '11112222');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /deactivated/.test(document.getElementById('chatbox').textContent));
  const text = await page.textContent('#chatbox');
  assert.match(text, DEACT);
  assert.doesNotMatch(text, /Last Name/);
  await browser.close();
});

test('active account at step 1 still asks for the last name', async () => {
  const handler = c => (c.params.action === 'checkStatus' ? { status: 'ok', state: 'active' } : {});
  const { browser, page } = await openPage(handler);
  await page.fill('#userinput', '33334444');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Last Name/.test(document.getElementById('chatbox').textContent));
  await browser.close();
});

test('status check failure fails open; server lookup still blocks inactive at step 2', async () => {
  const handler = c => {
    if (c.params.action === 'checkStatus') throw new Error('boom');
    if (c.params.acct) return { status: 'inactive' };
    return {};
  };
  const { browser, page } = await openPage(handler);
  await page.fill('#userinput', '11112222');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Last Name/.test(document.getElementById('chatbox').textContent));
  await page.fill('#userinput', 'Patani');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /deactivated/.test(document.getElementById('chatbox').textContent));
  assert.match(await page.textContent('#chatbox'), DEACT);
  await browser.close();
});
```

(Note: if the input is not submitted by Enter in this page, use the send button selector found next to `#userinput`; check with `grep -n "sendMsg" index.html`.)

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/admin-ui.test.js`
Expected: the first and third new tests FAIL; the second may pass already.

- [ ] **Step 3: Implement**

In `index.html`, above `let _pendingAcct = null;` add:

```js
    const DEACTIVATED_MSG = '🚫 Your account is deactivated. Please contact HR.';
    let _checkingAcct = false;
```

Replace the step-1 block

```js
      if (!_pendingAcct) {
        _pendingAcct = val;
        addBotMsg('🔒 To verify your identity, please enter your <strong>Last Name</strong>:');
        return;
      }
```

with:

```js
      if (!_pendingAcct) {
        if (_checkingAcct) return;
        _checkingAcct = true;
        fetch(SHEET_URL + '?action=checkStatus&acct=' + encodeURIComponent(val))
          .then(function(r) { return r.json(); })
          .catch(function() { return {}; }) // fail open; the server lookup enforces it again
          .then(function(d) {
            _checkingAcct = false;
            if (d && d.state === 'inactive') { addBotMsg(DEACTIVATED_MSG); return; }
            _pendingAcct = val;
            addBotMsg('🔒 To verify your identity, please enter your <strong>Last Name</strong>:');
          });
        return;
      }
```

In the step-2 `.then(function(data) {` after `loadingDiv.remove();` add:

```js
          if (data.status === 'inactive') { addBotMsg(DEACTIVATED_MSG); return; }
```

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/`
Expected: all tests (Apps Script + 9 UI) PASS.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/admin-ui.test.js
git commit -m "Block deactivated accounts at step 1 and on lookup"
```

---

### Task 6: Upload sends the admin password; accept .txt payslip files

**Files:**
- Modify: `index.html` (upload `fetch` POST)
- Test: `tests/admin-ui.test.js`, plus a one-off parse check

- [ ] **Step 1: Check SheetJS parses a tab-separated `.txt`**

Run in the scratchpad (not the repo):

```bash
mkdir -p /tmp/claude-0/s/009847597212/scratchpad/xl && cd /tmp/claude-0/s/009847597212/scratchpad/xl && npm init -y >/dev/null && npm install xlsx@0.18.5 >/dev/null 2>&1
printf '11112222\t12/30/2026\tName :Patani, Jude,\tDAYS=10,\n33334444\t12/30/2026\tName :Alisen, M,\tDAYS=9,\n' > pay.txt
node -e "const X=require('xlsx');const fs=require('fs');const wb=X.read(fs.readFileSync('pay.txt'),{type:'buffer'});console.log(JSON.stringify(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''})))"
```

Expected: two rows, each with 4 cells (`["11112222","12/30/2026","Name :Patani, Jude,","DAYS=10,"]`...). If instead each row is one cell, the tab is not detected: in that case, in the upload handler add, before `XLSX.read`, a branch for `.txt` files that reads the file with `readAsText`, splits each line on `\t`, and builds `rows` itself, and re-run the test below. Report the result to the user either way.

- [ ] **Step 2: Write the failing test**

Append to `tests/admin-ui.test.js`:

```js
test('payslip upload sends the admin password and accepts .txt', async () => {
  const handler = c => okPassword(c) || (c.body && c.body.rows ? { status: 'ok' } : {});
  const { browser, page, calls } = await openPage(handler);
  // the test page stubs the CDN script as empty, so provide a tiny XLSX stand-in
  await page.evaluate(() => {
    window.XLSX = {
      read: () => ({ SheetNames: ['s'], Sheets: { s: {} } }),
      utils: { sheet_to_json: () => [['11112222', '12/30/2026', 'Name :Patani, Jude,']] }
    };
  });
  await adminLogin(page);
  assert.match(await page.getAttribute('#xlfile', 'accept'), /\.txt/);
  await page.setInputFiles('#xlfile', { name: 'pay.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await page.waitForFunction(() => /record\(s\) saved/.test(document.getElementById('record-count').textContent));
  const up = calls.find(c => c.body && c.body.rows);
  assert.strictEqual(up.body.password, 'good');
  assert.strictEqual(up.body.rows[0]['Account No'], '11112222');
  await browser.close();
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `node --test tests/admin-ui.test.js`
Expected: FAIL — `up.body.password` is `undefined`.

- [ ] **Step 4: Implement**

In the upload handler change

```js
          fetch(SHEET_URL, { method: 'POST', body: JSON.stringify({ rows: records }) })
```

to

```js
          fetch(SHEET_URL, { method: 'POST', body: JSON.stringify({ rows: records, password: _adminPw }) })
```

- [ ] **Step 5: Run to verify it passes**

Run: `node --test tests/`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add index.html tests/admin-ui.test.js
git commit -m "Upload re-sends admin password; accept .txt payslip files"
```

---

### Task 7: Docs and handoff

**Files:**
- Modify: `CHANGELOG.md`, `CLAUDE.md`, `resume.md`

- [ ] **Step 1: CHANGELOG.md** — append:

```markdown
## 2026-12-31 — Admin panel and employee deactivation

- Admin toggle now opens a tabbed panel: Upload Payslips (moved here, now accepts `.txt`), Employees (search, Deactivate/Reactivate), Bulk Deactivate (paste or upload account numbers; dry-run preview, then confirm).
- Deactivation state lives in a `Status` tab of the Sheet (`Account No`, `Status`, `Updated`); absent = Active, no tab = everyone Active.
- Apps Script code for this is `docs/apps-script-status.gs` (wiring steps in its header). Must be pasted in and redeployed as a new version.
- Employee flow: step 1 calls `?action=checkStatus&acct=`; an inactive account gets "Your account is deactivated. Please contact HR." and is never asked for a last name. The `?acct=&lastname=` lookup also returns `{status:'inactive'}` (server-side enforcement).
- Admin password is re-entered for every deactivate/reactivate and once per bulk batch; the upload POST sends the session password for the server to re-verify.
```

- [ ] **Step 2: CLAUDE.md** — in "Apps Script endpoints" add:

```markdown
- `GET ?action=checkStatus&acct=xxx` — `{state:'active'|'inactive'}` (no password; used at employee step 1)
- `GET ?action=getStatus&password=xxx&q=yyy` — admin search + list of Inactive accounts
- `POST { action:'setStatus', password, acct, status }` / `{ action:'bulkSetStatus', password, accts, status, dryRun? }` — change employee status (password re-checked every call)
- `POST { rows, password }` — upload now also carries the admin password for server-side re-verification
```

and under Key Implementation Notes add: "Employee status is in the Sheet's `Status` tab; code is in `docs/apps-script-status.gs`; tests are in `tests/` (`node --test tests/`; the UI tests need Playwright)."

- [ ] **Step 3: resume.md** — update "Current state" to mention `9896a44` is committed, add the admin panel work, and add these open items:

```markdown
- Paste `docs/apps-script-status.gs` into the Apps Script (follow its header), set Script Property `ADMIN_PASSWORD`, redeploy a new version. Deploy order: publish this front end first (the extra `password` field is ignored by the old script), then redeploy.
- After redeploy, on the live page: deactivate one test account, confirm the employee sees "Your account is deactivated…", reactivate it; run one bulk deactivate with a not-found number; confirm an upload still works.
- Confirm a tab-separated `.txt` upload parses (see Task 6 of the plan).
```

- [ ] **Step 4: Run the whole suite and commit**

Run: `node --test tests/`
Expected: all PASS.

```bash
git add CHANGELOG.md CLAUDE.md resume.md
git commit -m "Document admin panel and deactivation; update handoff"
git push -u origin claude/dreamy-volta-agk7jh
```

---

## Self-Review

- **Spec coverage:** Status tab and fail-open (Task 1); single and bulk deactivation, reactivation (Tasks 3-4); upload moved into the panel, logout (Task 2); password asked every action, and once per bulk batch (Tasks 3-4); deactivated message at step 1 plus server enforcement (Tasks 1, 5); upload re-verifies the password (Tasks 1, 6); `.txt` upload (Task 6); docs and handoff (Task 7). Bulk preview with not-found uses a server dry run with the session password, then the real run asks for the password again.
- **Placeholders:** none; the only open points are the two stated assumptions about the unseen Apps Script, and the Task 6 fallback if the `.txt` check fails.
- **Name consistency:** `_adminPw`, `askAdminPassword`, `adminPost`, `searchEmployees`, `parseAcctList`, `bulkPreview`, `bulkConfirm`, `DEACTIVATED_MSG`, and on the server `handleStatusGet_`, `handleStatusPost_`, `isInactive_`, `checkAdminPassword_` are used identically across tasks and tests.

---

## Amendment (2026-12-31): separate "Deactivated" tab

After the first live test, the list of deactivated employees moved out of the Employees tab into its own tab, so the admin panel has four tabs: Upload Payslips, Employees, Deactivated, Bulk Deactivate.

- `index.html`: new `data-tab="deactivated"` button and `#pane-deactivated` (title `#deactTitle` shows the count, message area `#deactMsg`, list `#empInactive`); `showAdminTab` knows the new pane and refreshes the list when it is opened; the Deactivate/Reactivate click handler is attached to both `#pane-employees` and `#pane-deactivated` and writes its message to that pane's own message area; `adminLogout` also clears `#deactMsg`.
- Tests: the Employees-tab test now opens the Deactivated tab to see the list and reactivate for real (password asked, `setStatus` with `Active` sent); the tab-switch test covers the new pane.
