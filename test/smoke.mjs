import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules_global/');
const { chromium } = require('playwright');
import { startDevServer } from './dev-server.mjs';

const OUT = process.argv[2];
const srv = await startDevServer();
const browser = await chromium.launch();
const frames = [
  ['phone', { width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 1 }],
  ['tablet', { width: 820, height: 1180 }, { hasTouch: true, deviceScaleFactor: 1 }],
  ['laptop', { width: 1366, height: 768 }, {}]
];
for (const [name, viewport, extra] of frames) {
  const ctx = await browser.newContext({ viewport, ...extra });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  await page.goto(srv.base + '/');
  await page.screenshot({ path: `${OUT}/${name}-1-login.png` });
  await page.fill('#login-name', `Test ${name}`);
  await page.fill('#login-email', `${name}@example.com`);
  await page.click('button[type=submit]');
  await page.waitForSelector('#btn-start');
  await page.screenshot({ path: `${OUT}/${name}-2-request.png`, fullPage: true });
  await page.click('#btn-start');
  await page.waitForSelector('#view-sources:not([hidden])');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}-3-sources.png` });
  for (const v of ['log', 'compare', 'summary']) {
    await page.click(`${name === 'phone' ? '#dock' : '#tabs'} .tab[data-view=${v}]`);
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/${name}-4-${v}.png` });
  }
  console.log(name, problems.length ? problems : 'no console problems');
  await ctx.close();
}
await browser.close();
await srv.close();
