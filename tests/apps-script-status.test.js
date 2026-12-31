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
    setValues: v => { for (let i = 0; i < nr; i++) { while (s.rows.length < row - 1 + i + 1) s.rows.push([]); for (let j = 0; j < nc; j++) { s.rows[row - 1 + i][col - 1 + j] = v[i][j]; } } },
    setNumberFormat: () => {}
  });
  return s;
}

function load(withStatusTab, extraRows) {
  const data = fakeSheet([
    ['Account No', 'Response'],
    ['11112222', '12/15/2026 \tName :Patani, Jude Hitalia,\tDAYS=10,\tGross salary=9,191.41,'],
    ['33334444', 'Date:12/15/2026 ALISEN, MARIA SALARY:1,000.00'],
    ['11112222', '12/30/2026 \tName :Patani, Jude Hitalia,\tDAYS=11,']
  ].concat(extraRows || []));
  const sheets = { Data: data };
  if (withStatusTab) sheets.Status = fakeSheet([['Account No', 'Status', 'Updated']]);
  const ss = {
    getSheets: () => Object.keys(sheets).map(k => Object.assign(sheets[k], { getName: () => k })),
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
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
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

test('missing or invalid status is rejected and changes nothing', () => {
  const { ctx, sheets } = load(true);
  const r = ctx.handleStatusPost_({ action: 'setStatus', password: 'secret', acct: '11112222' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r)), { status: 'error', message: 'Invalid status' });
  assert.strictEqual(ctx.handleStatusPost_({ action: 'bulkSetStatus', password: 'secret', accts: ['11112222'], status: 'inactive' }).status, 'error');
  assert.strictEqual(sheets.Status.rows.length, 1);
  assert.strictEqual(ctx.handleStatusPost_({ action: 'setStatus', password: 'bad' }).status, 'wrongpassword');
});

test('hand-typed lower-case "inactive" in the sheet counts as inactive', () => {
  const { ctx, sheets } = load(true);
  sheets.Status.rows.push(['11112222', 'inactive', new Date()]);
  assert.strictEqual(ctx.isInactive_('11112222'), true);
  const l = ctx.handleStatusGet_({ parameter: { action: 'getStatus', password: 'secret', q: 'patani' } });
  assert.strictEqual(l.results[0].state, 'Inactive');
  assert.strictEqual(l.inactive.length, 1);
});

test('bulk-deactivating several new accounts appends all rows under a single header', () => {
  const { ctx, sheets } = load(false);
  ctx.handleStatusPost_({ action: 'bulkSetStatus', password: 'secret', accts: ['11112222', '33334444'], status: 'Inactive' });
  assert.strictEqual(sheets.Status.rows.length, 3);
  assert.strictEqual(sheets.Status.rows.filter(r => r[0] === 'Account No').length, 1);
  assert.strictEqual(ctx.isInactive_('11112222') && ctx.isInactive_('33334444'), true);
});

test('typed last digits match a longer payslip account; data sheet ignores the Status tab', () => {
  const { ctx } = load(true, [['0099995555', 'Date:12/15/2026 DELA CRUZ, JUAN SALARY:1,000.00']]);
  assert.strictEqual(ctx.dataSheet_().getName(), 'Data');
  assert.strictEqual(ctx.isInactive_('99995555'), false);
  ctx.handleStatusPost_({ action: 'setStatus', password: 'secret', acct: '0099995555', status: 'Inactive' });
  assert.strictEqual(ctx.isInactive_('99995555'), true);   // typed last 8 digits
  assert.strictEqual(ctx.isInactive_('0099995555'), true); // typed in full
  assert.strictEqual(ctx.isInactive_('11112222'), false);  // other employees unaffected
  assert.strictEqual(ctx.isInactive_('12345678'), false);  // unknown account is not "inactive"
});

test('ADMIN_PASSWORD constant from Code.gs is used when present', () => {
  const { ctx } = load(true);
  vm.runInContext("var ADMIN_PASSWORD = 'fromCode';", ctx);
  assert.strictEqual(ctx.checkAdminPassword_('fromCode'), true);
  assert.strictEqual(ctx.checkAdminPassword_('secret'), false);
});

test('listEmployees needs the password, returns one row per account sorted by name with status', () => {
  const { ctx } = load(true);
  assert.strictEqual(ctx.handleStatusGet_({ parameter: { action: 'listEmployees', password: 'x' } }).status, 'wrongpassword');
  ctx.handleStatusPost_({ action: 'setStatus', password: 'secret', acct: '33334444', status: 'Inactive' });
  const r = ctx.handleStatusGet_({ parameter: { action: 'listEmployees', password: 'secret' } });
  assert.strictEqual(r.status, 'ok');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.employees)), [
    { acct: '33334444', name: 'ALISEN, MARIA', state: 'Inactive' },
    { acct: '11112222', name: 'Patani, Jude Hitalia', state: 'Active' }
  ]);
});
