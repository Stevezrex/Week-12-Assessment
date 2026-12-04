import { chromium, newPage, login, startShift, go, openAllSources, fillLog, fillCompare, fillSummary } from './browser-lib.mjs';
import { startDevServer } from './dev-server.mjs';
import { createRequire } from 'node:module';
const sharp = createRequire('/usr/local/lib/node_modules_global/')('sharp');
const OUT = process.argv[2];
const srv = await startDevServer();
const browser = await chromium.launch();

async function montage(files, name) {
  const imgs = await Promise.all(files.map((f) => sharp(`${OUT}/${f}.png`).toBuffer({ resolveWithObject: true })));
  const h = Math.max(...imgs.map((i) => i.info.height));
  const w = imgs.reduce((a, i) => a + i.info.width + 12, 0);
  let x = 0;
  const comps = imgs.map((i) => { const c = { input: i.data, left: x, top: 0 }; x += i.info.width + 12; return c; });
  await sharp({ create: { width: w, height: h, channels: 3, background: '#888' } }).composite(comps).png().toFile(`${OUT}/${name}.png`);
}

// phone: each source
{
  const h = await newPage(browser, 'phone');
  const { page } = h;
  await login(page, srv.base, 'Phone Shots', 'ps@example.com');
  await startShift(page);
  for (const id of ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']) {
    await page.click(`.result[data-id=${id}]`);
    await page.waitForSelector('.pagepane .sp');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/p-${id}.png` });
    await page.click('.back');
  }
  await go(page, 'phone', 'log');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/p-log.png` });
  await fillLog(page, 'phone');
  await go(page, 'phone', 'log');
  await page.screenshot({ path: `${OUT}/p-log2.png` });
  await page.click('#btn-reqbar');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/p-sheet.png` });
  await page.click('#btn-req-close');
  await fillCompare(page, 'phone');
  await go(page, 'phone', 'compare');
  await page.screenshot({ path: `${OUT}/p-compare.png` });
  await fillSummary(page, 'phone');
  await go(page, 'phone', 'summary');
  await page.screenshot({ path: `${OUT}/p-summary.png` });
  await page.click('#btn-logout');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/p-submit.png` });
  await page.click('#btn-logout-go');
  await page.waitForSelector('#screen-end:not([hidden])');
  await page.screenshot({ path: `${OUT}/p-end.png` });
  await h.ctx.close();
}
await montage(['p-S1', 'p-S2', 'p-S3'], 'm-phone-sources-a');
await montage(['p-S4', 'p-S5', 'p-S6'], 'm-phone-sources-b');
await montage(['p-log', 'p-log2', 'p-sheet'], 'm-phone-log');
await montage(['p-compare', 'p-summary', 'p-submit', 'p-end'], 'm-phone-end');

// laptop: S1 and S6 open, tablet log, assessor
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Laptop Shots', 'ls@example.com');
  await startShift(page);
  for (const id of ['S1', 'S6', 'S5']) {
    await page.click(`.result[data-id=${id}]`);
    await page.waitForSelector('.pagepane .sp');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/l-${id}.png` });
  }
  await openAllSources(page, 'laptop');
  await go(page, 'laptop', 'log');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/l-log.png` });
  await h.ctx.close();
}
{
  const h = await newPage(browser, 'tablet');
  const { page } = h;
  await login(page, srv.base, 'Tablet Shots', 'ts@example.com');
  await page.waitForSelector('#btn-start');
  await page.screenshot({ path: `${OUT}/t-request.png`, fullPage: true });
  await startShift(page);
  await page.click('#btn-reqtoggle');
  await page.click('.result[data-id=S2]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/t-S2.png` });
  await go(page, 'tablet', 'compare');
  await page.screenshot({ path: `${OUT}/t-compare.png` });
  await h.ctx.close();
}
{
  const h = await newPage(browser, 'phone');
  await h.page.goto(srv.base + '/assessor');
  await h.page.screenshot({ path: `${OUT}/p-assessor.png` });
  await h.ctx.close();
}
await browser.close(); await srv.close();
console.log('done');
