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
