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
  assert.strictEqual(await page.evaluate(() => _adminPw), null);
  await browser.close();
});

test('bulk file upload (csv) keeps only the first column; logout clears bulk state', async () => {
  const { browser, page } = await openPage(c => okPassword(c) || { status: 'ok', results: [], inactive: [] });
  try {
    await adminLogin(page);
    await page.click('[data-tab="bulk"]');
    await page.setInputFiles('#bulkFile', { name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('11112222,Patani,1500\n33334444,Alisen,2000\n') });
    await page.waitForFunction(() => document.getElementById('bulkText').value !== '', null, { timeout: 5000 });
    assert.strictEqual(await page.inputValue('#bulkText'), '11112222\n33334444');
    await page.click('.admin-logout');
    assert.strictEqual(await page.inputValue('#bulkText'), '');
    assert.strictEqual(await page.evaluate(() => document.getElementById('pane-upload').style.display), 'block');
  } finally { await browser.close(); }
});

test('admin tabs switch panes', async () => {
  const { browser, page } = await openPage(c => okPassword(c) || { status: 'ok', results: [], inactive: [] });
  await adminLogin(page);
  assert.strictEqual(await page.isVisible('#pane-upload'), true);
  await page.click('[data-tab="employees"]');
  assert.strictEqual(await page.isVisible('#pane-employees'), true);
  assert.strictEqual(await page.isVisible('#pane-upload'), false);
  await page.click('[data-tab="deactivated"]');
  assert.strictEqual(await page.isVisible('#pane-deactivated'), true);
  assert.strictEqual(await page.isVisible('#pane-employees'), false);
  await page.click('[data-tab="bulk"]');
  assert.strictEqual(await page.isVisible('#pane-bulk'), true);
  await browser.close();
});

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
  try {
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
    await page.waitForFunction(() => /is now Inactive/.test(document.getElementById('empMsg').textContent), null, { timeout: 5000 });
    assert.strictEqual(await page.isVisible('#empInactive'), false); // the list lives in its own tab
    await page.click('[data-tab="deactivated"]');
    await page.waitForSelector('#empInactive .emp-row');
    assert.match(await page.textContent('#empInactive'), /11112222/);
    assert.match(await page.textContent('#deactTitle'), /\(1\)/);
    const posts = calls.filter(c => c.body && c.body.action === 'setStatus');
    assert.strictEqual(posts.length, 2);
    assert.strictEqual(posts[1].body.status, 'Inactive');

    await page.click('#empInactive button');           // Reactivate, password again
    await page.waitForSelector('#pwModal', { state: 'visible' });
    await page.click('#pwModalCancel');
    assert.strictEqual(calls.filter(c => c.body && c.body.action === 'setStatus').length, 2); // cancel sends nothing

    await page.click('#empInactive button');           // reactivate for real from the Deactivated tab
    await page.waitForSelector('#pwModal', { state: 'visible' });
    await page.fill('#pwModalInput', 'good');
    await page.click('#pwModalOk');
    await page.waitForFunction(() => /is now Active/.test(document.getElementById('deactMsg').textContent), null, { timeout: 5000 });
    assert.strictEqual(calls.filter(c => c.body && c.body.action === 'setStatus').pop().body.status, 'Active');
    await page.waitForFunction(() => /No deactivated employees/.test(document.getElementById('empInactive').textContent), null, { timeout: 5000 });
  } finally {
    await browser.close();
  }
});

test('employees tab escapes names from the sheet', async () => {
  const handler = c => okPassword(c) || { status: 'ok', results: [{ acct: '1', name: '<img src=x onerror=window.__x=1>', state: 'Active' }], inactive: [] };
  const { browser, page } = await openPage(handler);
  try {
    await adminLogin(page);
    await page.click('[data-tab="employees"]');
    await page.fill('#empQuery', 'x');
    await page.click('#pane-employees .password-row button');
    await page.waitForSelector('#empResults .emp-row');
    assert.strictEqual(await page.evaluate(() => window.__x), undefined);
  } finally {
    await browser.close();
  }
});

test('parseAcctList splits on newlines/commas, drops headers and duplicates', async () => {
  const { browser, page } = await openPage(c => okPassword(c) || {});
  try {
    const out = await page.evaluate(() => parseAcctList("Account No\n11112222, 33334444\n'55556666;11112222\n\n"));
    assert.deepStrictEqual(out, ['11112222', '33334444', '55556666']);
  } finally {
    await browser.close();
  }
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
  try {
    await adminLogin(page);
    await page.click('[data-tab="bulk"]');
    await page.fill('#bulkText', '11112222\n99999999');
    await page.click('#pane-bulk .password-row button');
    await page.waitForFunction(() => /1 account\(s\) will be deactivated, 1 not found/.test(document.getElementById('bulkPreview').textContent), null, { timeout: 5000 });
    assert.match(await page.textContent('#bulkPreview'), /99999999/);
    const dry = calls.find(c => c.body && c.body.dryRun);
    assert.strictEqual(dry.body.password, 'good');
    assert.strictEqual(calls.filter(c => c.body && c.body.action === 'bulkSetStatus' && !c.body.dryRun).length, 0);

    await page.click('#bulkConfirm');
    await page.waitForSelector('#pwModal', { state: 'visible' });
    await page.fill('#pwModalInput', 'good');
    await page.click('#pwModalOk');
    await page.waitForFunction(() => /1 account\(s\) deactivated/.test(document.getElementById('bulkPreview').textContent), null, { timeout: 5000 });
    const real = calls.find(c => c.body && c.body.action === 'bulkSetStatus' && !c.body.dryRun);
    assert.deepStrictEqual(real.body.accts, ['11112222']);
    assert.strictEqual(real.body.status, 'Inactive');
  } finally {
    await browser.close();
  }
});

const DEACT = /Your account is deactivated\. Please contact HR\./;

test('inactive account at step 1: deactivated message, last name never requested', async () => {
  const handler = c => (c.params.action === 'checkStatus' ? { status: 'ok', state: c.params.acct === '11112222' ? 'inactive' : 'active' } : {});
  const { browser, page } = await openPage(handler);
  try {
    await page.fill('#userinput', '11112222');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /deactivated/.test(document.getElementById('chatbox').textContent), null, { timeout: 5000 });
    const text = await page.textContent('#chatbox');
    assert.match(text, DEACT);
    assert.doesNotMatch(text, /Last Name/);
  } finally {
    await browser.close();
  }
});

test('active account at step 1 still asks for the last name', async () => {
  const handler = c => (c.params.action === 'checkStatus' ? { status: 'ok', state: 'active' } : {});
  const { browser, page } = await openPage(handler);
  try {
    await page.fill('#userinput', '33334444');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /Last Name/.test(document.getElementById('chatbox').textContent), null, { timeout: 5000 });
  } finally {
    await browser.close();
  }
});

test('status check failure fails open; server lookup still blocks inactive at step 2', async () => {
  // returning undefined makes the helper abort the request (network failure) -> exercises the .catch path
  const handler = c => {
    if (c.params.action === 'checkStatus') return undefined;
    if (c.params.acct) return { status: 'inactive' };
    return {};
  };
  const { browser, page } = await openPage(handler);
  try {
    await page.fill('#userinput', '11112222');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /Last Name/.test(document.getElementById('chatbox').textContent), null, { timeout: 5000 });
    await page.fill('#userinput', 'Patani');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /deactivated/.test(document.getElementById('chatbox').textContent), null, { timeout: 5000 });
    assert.match(await page.textContent('#chatbox'), DEACT);
  } finally {
    await browser.close();
  }
});

test('payslip upload sends the admin password and accepts .txt', async () => {
  const handler = c => okPassword(c) || (c.body && c.body.rows ? { status: 'ok' } : {});
  const { browser, page, calls } = await openPage(handler);
  try {
    // the test page stubs the CDN script as empty; .txt must not depend on XLSX at all
    await adminLogin(page);
    assert.match(await page.getAttribute('#xlfile', 'accept'), /\.txt/);
    const txt = '11112222\t12/30/2026\tName :Patani, Jude,\tDAYS=10,\r\n33334444\t12/30/2026\tName :Alisen, M,\tDAYS=9,\r\n';
    await page.setInputFiles('#xlfile', { name: 'pay.txt', mimeType: 'text/plain', buffer: Buffer.from(txt) });
    await page.waitForFunction(() => /record\(s\) saved/.test(document.getElementById('record-count').textContent), null, { timeout: 5000 });
    const up = calls.find(c => c.body && c.body.rows);
    assert.strictEqual(up.body.password, 'good');
    assert.strictEqual(up.body.rows.length, 2);
    assert.strictEqual(up.body.rows[0]['Account No'], '11112222');
    assert.strictEqual(up.body.rows[0]['Response'], '12/30/2026\tName :Patani, Jude,\tDAYS=10,');
  } finally {
    await browser.close();
  }
});

test('export employees builds an Excel sheet with Account No / Name / Status', async () => {
  const handler = c => okPassword(c) || (c.params.action === 'listEmployees'
    ? { status: 'ok', employees: [{ acct: '11112222', name: 'Patani, Jude', state: 'Active' }, { acct: '33334444', name: 'Alisen, M', state: 'Inactive' }] }
    : { status: 'ok', results: [], inactive: [] });
  const { browser, page, calls } = await openPage(handler);
  try {
    await page.evaluate(() => {
      window.__x = {};
      window.XLSX = {
        utils: { aoa_to_sheet: a => { window.__x.aoa = a; return {}; }, book_new: () => ({}), book_append_sheet: () => {} },
        writeFile: (wb, name) => { window.__x.name = name; }
      };
    });
    await adminLogin(page);
    await page.click('[data-tab="employees"]');
    await page.click('.admin-export');
    await page.waitForFunction(() => /Exported 2 employees/.test(document.getElementById('empMsg').textContent), null, { timeout: 5000 });
    const x = await page.evaluate(() => window.__x);
    assert.deepStrictEqual(x.aoa, [['Account No', 'Name', 'Status'], ['11112222', 'Patani, Jude', 'Active'], ['33334444', 'Alisen, M', 'Inactive']]);
    assert.match(x.name, /^employees-\d{4}-\d{2}-\d{2}\.xlsx$/);
    assert.strictEqual(calls.find(c => c.params.action === 'listEmployees').params.password, 'good');
  } finally {
    await browser.close();
  }
});
