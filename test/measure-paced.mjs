// Measures server calls for one attempt when every field change is followed by a pause longer than the autosave delay.
import { chromium, newPage, login, startShift, fullShift } from './browser-lib.mjs';
import { startDevServer } from './dev-server.mjs';
const srv = await startDevServer();
const browser = await chromium.launch();
const h = await newPage(browser, 'laptop');
const { page } = h;
for (const m of ['fill', 'selectOption']) {
  const orig = page[m].bind(page);
  page[m] = async (...a) => { const r = await orig(...a); await page.waitForTimeout(2300); return r; };
}
await login(page, srv.base, 'Paced Person', 'paced@example.com');
await startShift(page);
await fullShift(page, 'laptop');
await page.waitForTimeout(2500);
await page.click('#btn-logout');
await page.click('#btn-logout-go');
await page.waitForSelector('#screen-end:not([hidden])');
const by = {};
for (const c of srv.log.apiCalls) by[c] = (by[c] || 0) + 1;
console.log(JSON.stringify(by), 'total', srv.log.apiCalls.length);
await browser.close(); await srv.close();
