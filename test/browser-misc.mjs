import { chromium, ok, eq, results, newPage, login, startShift, go, openAllSources, fillLog, FRAMES } from './browser-lib.mjs';
import { startDevServer } from './dev-server.mjs';
import { DATA } from '../public/data.js';
import fs from 'node:fs';

const srv = await startDevServer();
const browser = await chromium.launch();

// ---- load: files and bytes on the first visit
{
  const h = await newPage(browser, 'phone');
  const files = new Map();
  h.page.on('response', async (r) => { try { files.set(new URL(r.url()).pathname, (await r.body()).length); } catch { /* none */ } });
  await h.page.goto(srv.base + '/');
  await h.page.waitForLoadState('networkidle');
  const total = [...files.values()].reduce((a, b) => a + b, 0);
  console.log('first visit files:', [...files].map(([k, v]) => `${k} ${v}`).join(', '), 'total', total);
  eq(files.size, 6, 'load: six files');
  ok(total < 300000, `load: ${total} bytes is under 0.3 MB`);
  const imgs = [...files.keys()].filter((k) => /\.(png|jpe?g|gif|webp|svg|ico|avif)$/i.test(k));
  eq(imgs.length, 0, 'load: no image file requests');
  const font = await h.page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].map((f) => `${f.family}:${f.status}`); });
  ok(font.some((f) => f.startsWith('Desk Sans') && f.endsWith('loaded')), `load: font loaded (${font.join(',')})`);
  await h.ctx.close();
}

// ---- static CSS rules
{
  const css = fs.readFileSync('public/style.css', 'utf8');
  ok(!/backdrop-filter|[^-]filter\s*:|blur\(/.test(css), 'css: no blur or backdrop filter');
  ok(!/url\((?!["']?data:)/.test(css.replace(/@font-face[\s\S]*?\}/, '')), 'css: no image file urls');
  ok(!/color-scheme:\s*dark|prefers-color-scheme/.test(css), 'css: light only');
  const html = fs.readFileSync('public/index.html', 'utf8');
  ok(!/<style|style=|onclick=|<script(?![^>]*src=)/.test(html), 'html: no inline script or style');
}

// ---- phone: dock, request sheet, rotation, focus rings
{
  const h = await newPage(browser, 'phone');
  const { page, ctx } = h;
  await login(page, srv.base, 'Phone Person', 'phoneperson@example.com');
  await startShift(page);
  eq(await page.locator('#dock .tab').count(), 4, 'phone: dock has four tabs');
  eq(await page.locator('#dock > *').count(), 5, 'phone: dock has five items with Reset');
  for (const v of ['sources', 'log', 'compare', 'summary']) {
    await go(page, 'phone', v);
    ok(await page.locator('#btn-reqbar').isVisible(), `phone: request bar reachable on ${v}`);
  }
  // sheet
  await page.click('#btn-reqbar');
  ok(await page.locator('#dlg-request').evaluate((d) => d.open), 'phone: request sheet opens');
  await page.keyboard.press('Escape');
  ok(!(await page.locator('#dlg-request').evaluate((d) => d.open)), 'phone: Escape closes the sheet');
  // dock hides on focus and returns on blur
  await go(page, 'phone', 'summary');
  ok(await page.locator('#dock').isVisible(), 'phone: dock visible before focus');
  await page.focus('#sum-risk');
  await page.waitForTimeout(250);
  ok(!(await page.locator('#dock').isVisible()), 'phone: dock hides while a text field has focus');
  await page.fill('#sum-risk', 'Kept through turning.');
  await page.evaluate(() => document.activeElement.blur());
  await page.waitForTimeout(250);
  ok(await page.locator('#dock').isVisible(), 'phone: dock returns on blur');
  // turning the screen
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(300);
  eq(await page.inputValue('#sum-risk'), 'Kept through turning.', 'rotation: text kept in landscape');
  const sx = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  ok(!sx, 'rotation: no sideways scroll in landscape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  eq(await page.inputValue('#sum-risk'), 'Kept through turning.', 'rotation: text kept back in portrait');
  await h.ctx.close();
}

// ---- focus rings on every control, tablet and laptop and phone
for (const frame of ['phone', 'tablet', 'laptop']) {
  const h = await newPage(browser, frame);
  const { page } = h;
  await login(page, srv.base, `Focus ${frame}`, `focus${frame}@example.com`);
  await startShift(page);
  await openAllSources(page, frame);
  const missing = [];
  for (const view of ['sources', 'log', 'compare', 'summary']) {
    await go(page, frame, view);
    await page.keyboard.press('Tab'); // switch to keyboard modality
    const res = await page.evaluate(() => {
      const bad = [];
      const els = [...document.querySelectorAll('button, a[href], input, select, textarea')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && !e.closest('[hidden]') && !e.closest('dialog:not([open])') && !e.disabled && !e.closest('.skip');
      });
      els.sort((a, b) => (b.closest('.dock') ? 1 : 0) - (a.closest('.dock') ? 1 : 0));
      for (const e of els) {
        e.focus({ focusVisible: true });
        const cs = getComputedStyle(e);
        const ring = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 && /29, 78, 216/.test(cs.outlineColor);
        if (!ring) bad.push(`${e.tagName.toLowerCase()}#${e.id || ''}.${e.className} outline ${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`);
      }
      return { bad, n: els.length };
    });
    missing.push(...res.bad.map((b) => `${view}: ${b}`));
    ok(res.n > 0, `${frame}: ${res.n} controls checked on ${view}`);
  }
  ok(missing.length === 0, `${frame}: focus ring on every control${missing.length ? ' ' + missing.slice(0, 4).join(' | ') : ''}`);
  await h.ctx.close();
}

// ---- layouts: request panel on every shift screen at tablet and laptop
for (const frame of ['tablet', 'laptop']) {
  const h = await newPage(browser, frame);
  const { page } = h;
  await login(page, srv.base, `Panel ${frame}`, `panel${frame}@example.com`);
  await startShift(page);
  for (const v of ['sources', 'log', 'compare', 'summary']) {
    await go(page, frame, v);
    ok(await page.locator('#reqpanel').isVisible(), `${frame}: request panel visible on ${v}`);
  }
  if (frame === 'tablet') {
    await page.click('#btn-reqtoggle');
    ok(!(await page.locator('#reqpanel .reqtext').isVisible()), 'tablet: request can be hidden');
    eq(await page.locator('#btn-reqtoggle').getAttribute('aria-expanded'), 'false', 'tablet: toggle reports collapsed');
    await page.click('#btn-reqtoggle');
    ok(await page.locator('#reqpanel .reqtext').isVisible(), 'tablet: request can be shown again');
  }
  if (frame === 'laptop') {
    const own = await page.locator('#reqpanel').evaluate((e) => getComputedStyle(e).overflowY);
    ok(['auto', 'scroll'].includes(own), `laptop: request panel scrolls on its own (${own})`);
    const w = await page.locator('#reqpanel').evaluate((e) => Math.round(e.getBoundingClientRect().width));
    ok(w >= 318 && w <= 322, `laptop: request panel is 320 px (${w})`);
  }
  await h.ctx.close();
}

// ---- reduced motion and reduced data
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page, srv.base, 'Reduced Motion', 'rm@example.com');
  await startShift(page);
  await page.click('.result[data-id=S1]');
  const anim = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.sheetin, .pagepane, .tab, .btn, .result, .dock')];
    return els.map((e) => { const c = getComputedStyle(e); return [c.animationDuration, c.transitionDuration]; }).flat().filter((d) => d && !/^0(\.0+)?s(, 0(\.0+)?s)*$/.test(d));
  });
  eq(anim.length, 0, `reduced motion: no animation or transition left (${anim.slice(0, 3)})`);
  await h.ctx.close();
}
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-data', value: 'reduce' }] });
  await page.goto(srv.base + '/');
  const m = await page.evaluate(() => matchMedia('(prefers-reduced-data: reduce)').matches);
  if (m) {
    const d = await page.evaluate(() => getComputedStyle(document.querySelector('.edge-l')).display);
    eq(d, 'none', 'reduced data: pattern edges dropped');
  } else {
    ok(/prefers-reduced-data: reduce\) \{ \.edge/.test(fs.readFileSync('public/style.css', 'utf8')), 'reduced data: rule present in CSS (browser cannot emulate it)');
  }
  await h.ctx.close();
}

// ---- source pages: plan text, no added digits, no hint words
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Source Reader', 'sources@example.com');
  await startShift(page);
  for (const s of DATA.sources) {
    await page.click(`.result[data-id=${s.id}]`);
    await page.waitForSelector('.pagepane .sp');
    const text = (await page.locator('.pagepane .sp').evaluate((e) => e.textContent)).replace(/\s+/g, ' ');
    const norm = (t) => t.replace(/\s+/g, ' ');
    const missing = s.lines.filter((l) => !norm(text).includes(norm(l)));
    ok(missing.length === 0, `${s.id}: every plan line is on the page${missing.length ? ' missing ' + JSON.stringify(missing) : ''}`);
    const planText = [s.title, s.site, s.date, s.heading, ...s.lines, ...(s.chrome.nav || []), ...(s.chrome.footer || []), s.chrome.search || '', s.chrome.button || ''].join(' ');
    const nums = (t) => new Set((t.match(/\d[\d,.:]*/g) || []).map((x) => x.replace(/[.,:]+$/, '')));
    const planNums = nums(planText);
    const extra = [...nums(text)].filter((n) => !planNums.has(n));
    ok(extra.length === 0, `${s.id}: page adds no digits${extra.length ? ' ' + extra : ''}`);
    ok(!/baggage|luggage|transfer|airport/i.test(text), `${s.id}: no baggage, luggage, transfer or airport word`);
    const naira = (text.match(/₦/g) || []).length;
    const planNaira = (s.lines.join(' ').match(/₦/g) || []).length;
    ok(naira >= planNaira, `${s.id}: naira signs present (${naira})`);
  }
  await h.ctx.close();
}

// ---- Log options match the key, Compare source options
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Option Checker', 'options@example.com');
  await startShift(page);
  await openAllSources(page, 'laptop');
  await go(page, 'laptop', 'log');
  const vals = async (sel) => (await page.locator(`${sel} option`).evaluateAll((os) => os.map((o) => o.value))).filter(Boolean);
  eq(JSON.stringify(await vals('#log-S1-type')), JSON.stringify(DATA.log.types), 'log: type options match the key');
  eq(JSON.stringify(await vals('#log-S1-status')), JSON.stringify(DATA.log.statuses), 'log: status options match the key');
  eq(JSON.stringify(await vals('#log-S1-decision')), JSON.stringify(DATA.log.decisions), 'log: decision options match the key');
  eq(await page.locator('.log-row').count(), 6, 'log: one row for each opened source');
  await go(page, 'laptop', 'compare');
  eq(JSON.stringify(await vals('#cmp-flight-source')), JSON.stringify([...DATA.sources.map((s) => s.id), 'Not found']), 'compare: source options are the six sources and Not found');
  eq(await page.locator('.opt .cell').count(), 18, 'compare: six rows for each of three options');
  // the Log lists are plain settings: no definitions or hint lines under them
  await go(page, 'laptop', 'log');
  eq(await page.locator('.log-row .hint').count(), 0, 'log: no hint lines in any row');
  eq(await page.locator('.log-row [aria-describedby]').count(), 0, 'log: no described by links in any row');
  await h.ctx.close();
}

await browser.close();
await srv.close();
const r = results();
console.log(`\n${r.pass} passed, ${r.fail} failed`);
process.exit(r.fail ? 1 : 0);
