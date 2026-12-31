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
      const reply = handler(call);
      if (reply === undefined) return route.abort('failed'); // simulate a network failure
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(reply)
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
