import { chromium, ok, eq, results, newPage, login, startShift, go, openAllSources, fillLog, fillCompare, fillSummary } from './browser-lib.mjs';
import { startDevServer } from './dev-server.mjs';

const FRAME_LIST = [
  ['360x640', 360, 640, true], ['412x915', 412, 915, true], ['601x1007', 601, 1007, true], ['768x1024', 768, 1024, true],
  ['820x1180', 820, 1180, true], ['1280x800', 1280, 800, false], ['1366x600', 1366, 600, false], ['1920x1080', 1920, 1080, false]
];

// Runs inside the page. Returns a list of problems for the screen that is showing.
function audit(minTap) {
  const out = { overflow: [], clipped: [], contrast: [], nonSolid: [], targets: [], noFocus: [], shadowDepth: 0, shadowCount: 0 };
  const vw = window.innerWidth, vh = window.innerHeight;
  const vis = (el) => {
    if (!el.isConnected || el.closest('[hidden]') || el.closest('.sprite')) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const desc = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;

  const doc = document.documentElement;
  if (doc.scrollWidth > vw + 1) out.overflow.push(`document ${doc.scrollWidth} > ${vw}`);

  const bgOf = (el, own) => {
    // Walk up to the first opaque colour. Report a pattern or gradient met on the way, except the band.
    const stack = [];
    let node = el;
    let nonSolid = null;
    while (node && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      const c = parse(cs.backgroundColor);
      if (cs.backgroundImage !== 'none' && !node.closest('.band') && !nonSolid && !(node === el && el.tagName === 'SELECT')) nonSolid = desc(node);
      if (cs.backgroundImage !== 'none' && node.closest('.band')) { stack.push({ r: 20, g: 83, b: 45, a: 1 }); break; }
      if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; }
      node = node.parentElement;
    }
    let base = stack.length && stack[stack.length - 1].a >= 1 ? stack.pop() : { r: 251, g: 246, b: 233, a: 1 };
    while (stack.length) base = over(stack.pop(), base);
    return { base, nonSolid };
  };

  const all = [...document.querySelectorAll('body *')];
  const seenNon = new Set();
  for (const el of all) {
    if (!vis(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (['script', 'style', 'option', 'use', 'path', 'symbol', 'svg', 'g', 'ellipse', 'rect', 'circle', 'defs'].includes(tag)) continue;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const isField = ['input', 'select', 'textarea'].includes(tag) && !['checkbox', 'hidden'].includes(el.type);
    if (!hasText && !isField) continue;
    const cs = getComputedStyle(el);
    if (el.closest('.skip')) continue;
    if (el.disabled || el.closest('[aria-disabled=true]')) continue;
    let fg = parse(tag === 'text' || tag === 'tspan' ? cs.fill : cs.color);
    if (!fg) continue;
    const { base, nonSolid } = bgOf(el, isField);
    if (nonSolid && !seenNon.has(nonSolid)) { seenNon.add(nonSolid); out.nonSolid.push(`${desc(el)} sits on ${nonSolid}`); }
    const f = fg.a < 1 ? over(fg, base) : fg;
    const size = parseFloat(cs.fontSize), weight = parseInt(cs.fontWeight, 10) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const need = large ? 3 : 4.5;
    const r = ratio(f, base);
    if (r < need) out.contrast.push(`${desc(el)} ${r.toFixed(2)} < ${need} ("${(el.textContent || '').trim().slice(0, 24)}")`);
  }

  for (const el of all) {
    if (!vis(el)) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (el.closest('dialog:not([open])')) continue;
    const text = (el.textContent || '').trim();
    if (text && ['hidden', 'clip', 'auto', 'scroll'].includes(cs.overflowX) && cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') out.clipped.push(`${desc(el)} ${el.scrollWidth}>${el.clientWidth}`);
    if (text && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.clipped.push(`${desc(el)} ellipsis`);
    if (text && cs.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 2 && el.children.length === 0) out.clipped.push(`${desc(el)} height ${el.scrollHeight}>${el.clientHeight}`);
    if (r.right > vw + 1 && !el.closest('.sprite') && !el.closest('.edge')) out.overflow.push(`${desc(el)} right ${Math.round(r.right)} > ${vw}`);
    if (r.left < -1 && !el.closest('.edge')) out.overflow.push(`${desc(el)} left ${Math.round(r.left)}`);

    // touch targets
    if (el.matches('button, a[href], input:not([type=hidden]):not([type=checkbox]), select, textarea') && !el.closest('.skip') && !el.disabled) {
      if (r.height < minTap - 0.5) out.targets.push(`${desc(el)} h ${Math.round(r.height)} < ${minTap}`);
      if (el.matches('button') && r.width < minTap - 0.5) out.targets.push(`${desc(el)} w ${Math.round(r.width)} < ${minTap}`);
    }
    // shadows
    if (cs.boxShadow !== 'none' && r.bottom > 0 && r.top < vh) {
      out.shadowCount++;
      let depth = 0, n = el;
      while (n && n !== document.body) { if (getComputedStyle(n).boxShadow !== 'none') depth++; n = n.parentElement; }
      out.shadowDepth = Math.max(out.shadowDepth, depth);
    }
  }
  return out;
}

const srv = await startDevServer();
const browser = await chromium.launch();
const bad = {};
const note = (frame, screen, kind, list) => { for (const item of new Set(list)) { const k = `${kind}: ${item}`; ((bad[k] ||= {})[frame] ||= new Set()).add(screen); } };
let maxDepth = 0, maxCount = 0;

async function check(page, frame, tap, screen) {
  const o = await page.evaluate(audit, tap);
  note(frame, screen, 'overflow', o.overflow);
  note(frame, screen, 'clipped', o.clipped);
  note(frame, screen, 'contrast', o.contrast);
  note(frame, screen, 'non-solid', o.nonSolid);
  note(frame, screen, 'target', o.targets);
  maxDepth = Math.max(maxDepth, o.shadowDepth);
  maxCount = Math.max(maxCount, o.shadowCount);
}

let n = 0;
for (const [label, w, hgt, touch] of FRAME_LIST) {
  n++;
  const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, hasTouch: touch, isMobile: touch && w < 768 });
  const h = await newPage(browser, 'laptop', { ctx });
  const { page } = h;
  const phone = w < 768;
  const frameKey = phone ? 'phone' : 'laptop';
  const tap = touch ? 48 : 40;
  const email = `design${n}@example.com`;

  await page.goto(srv.base + '/');
  await check(page, label, tap, 'login');
  await page.goto(srv.base + '/assessor');
  await check(page, label, tap, 'assessor');
  await page.goto(srv.base + '/');
  await login(page, srv.base, `Design ${label}`, email);
  await page.waitForSelector('#btn-start');
  await check(page, label, tap, 'request');
  await page.click('#btn-logout');
  await check(page, label, tap, 'logout dialog (request)');
  await page.click('#dlg-logout .btn-line');
  await page.click('#btn-start');
  await page.waitForSelector('#screen-shift:not([hidden])');
  await page.waitForTimeout(250);
  await check(page, label, tap, 'sources list');
  for (const id of ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']) {
    await page.click(`.result[data-id=${id}]`);
    await page.waitForSelector('.pagepane .sp');
    await page.waitForTimeout(250);
    await check(page, label, tap, `source ${id}`);
    if (phone) await page.click('.back');
  }
  if (phone) {
    await page.click('#btn-reqbar');
    await page.waitForTimeout(250);
    await check(page, label, tap, 'request sheet');
    await page.click('#btn-req-close');
  }
  await go(page, frameKey, 'log');
  await page.waitForTimeout(150);
  await check(page, label, tap, 'log (empty rows)');
  await fillLog(page, frameKey);
  await go(page, frameKey, 'log');
  await check(page, label, tap, 'log (filled)');
  await go(page, frameKey, 'compare');
  await check(page, label, tap, 'compare');
  await fillCompare(page, frameKey);
  await go(page, frameKey, 'compare');
  await check(page, label, tap, 'compare (filled)');
  await go(page, frameKey, 'summary');
  await check(page, label, tap, 'summary');
  await fillSummary(page, frameKey);
  await go(page, frameKey, 'summary');
  await check(page, label, tap, 'summary (filled)');
  await page.click('#btn-reset-top, #btn-reset-dock', { trial: false }).catch(() => {});
  const resetOpen = await page.locator('#dlg-reset[open]').count();
  if (resetOpen) { await check(page, label, tap, 'reset dialog'); await page.click('#dlg-reset .btn-line'); }
  await page.click('#btn-logout');
  await check(page, label, tap, 'submit dialog');
  await page.click('#btn-logout-go');
  await page.waitForSelector('#screen-end:not([hidden])');
  await check(page, label, tap, 'end');
  const sc = await page.evaluate(() => window.__csp || []);
  ok(sc.length === 0 && h.problems.filter((p) => !/Failed to load resource/.test(p)).length === 0, `${label}: no CSP violations or console errors`);
  await ctx.close();
}

const keys = Object.keys(bad);
for (const k of keys) {
  const frames = Object.entries(bad[k]).map(([f, set]) => `${f} (${set.size} screens, e.g. ${[...set][0]})`);
  console.log('ISSUE ', k, '\n        ', frames.join('; '));
}
ok(keys.length === 0, `design audit: ${keys.length} distinct issues across ${FRAME_LIST.length} frames`);
console.log(`max shadow stack depth ${maxDepth}, max shadowed elements in one view ${maxCount}`);
ok(maxDepth <= 4, `shadow stack depth ${maxDepth} is at most 4`);

await browser.close();
await srv.close();
const r = results();
console.log(`\n${r.pass} passed, ${r.fail} failed`);
process.exit(r.fail ? 1 : 0);
