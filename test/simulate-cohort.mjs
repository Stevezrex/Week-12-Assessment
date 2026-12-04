// 30 students, 3 full attempts each. Real browsers and real functions, with a fake clock so a 50 minute attempt runs in seconds.
// Prints calls, requests, bytes and credits for the average case. The worst case is in test/simulate-worst.mjs.
import { chromium, FRAMES, login, startShift, openAllSources, fillLog, fillCompare, fillSummary, go } from './browser-lib.mjs';
import { startDevServer } from './dev-server.mjs';
import { MemStore } from './memstore.mjs';
import { RATES, credits } from './credits.mjs';

const STUDENTS = Number(process.env.STUDENTS || 30);
const ATTEMPTS = 3;
const CONCURRENCY = Number(process.env.CONCURRENCY || 10);
const BLOB_MS = Number(process.env.BLOB_MS || 40);
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const between = (a, b) => a + rnd() * (b - a);

const srv = await startDevServer({ store: new MemStore({ latency: BLOB_MS }) });
const browser = await chromium.launch();
const stat = { statics: [], reloads: 0, logins: 0, deviceHops: 0, attempts: 0, virtualMs: 0 };

async function student(i) {
  const f = FRAMES[i % 3 === 0 ? 'phone' : 'laptop'];
  const frame = i % 3 === 0 ? 'phone' : 'laptop';
  const ctx = await browser.newContext({ viewport: f.viewport, ...f.opts });
  const page = await ctx.newPage();
  page.on('response', async (r) => {
    const u = new URL(r.url());
    if (u.origin !== srv.base || u.pathname.startsWith('/api/')) return;
    let n = 0; try { n = (await r.body()).length; } catch { /* none */ }
    stat.statics.push({ path: u.pathname, bytes: n, revalidate: stat.seen?.[i + u.pathname] === true });
    (stat.seen ||= {})[i + u.pathname] = true;
  });
  await page.clock.install({ time: new Date() });
  const wait = async (ms) => { stat.virtualMs += ms; await page.clock.runFor(ms); await page.waitForTimeout(25); };
  // Every field edit is followed by thinking time, as a careful learner works.
  for (const m of ['fill', 'selectOption']) {
    const o = page[m].bind(page);
    page[m] = async (...a) => { const r = await o(...a); await wait(between(10000, 60000)); return r; };
  }
  const click = page.click.bind(page);
  const name = `Student ${String(i + 1).padStart(2, '0')}`, email = `student${i + 1}@example.com`;
  for (let a = 1; a <= ATTEMPTS; a++) {
    await login(page, srv.base, name, email); stat.logins++;
    await startShift(page);
    stat.attempts++;
    // read the sources, about a minute each
    for (const id of ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']) {
      await click(`.result[data-id=${id}]`); await page.waitForSelector('.pagepane .sp');
      await wait(between(30000, 90000));
      if (frame === 'phone') await click('.back');
    }
    await fillLog(page, frame);
    await fillCompare(page, frame);
    // one reload in the middle, as a learner would after a dropped signal
    await page.reload(); stat.reloads++;
    await page.waitForSelector('#screen-shift:not([hidden])');
    // a second device in one attempt in ten
    if (rnd() < 0.1) { stat.deviceHops++; const p2 = await ctx.newPage(); await p2.close(); }
    await fillSummary(page, frame);
    // revisit: a second pass over 15 fields
    await go(page, frame, 'summary');
    for (const sel of ['#sum-recommendation', '#sum-risk', '#sum-openItems', '#sum-nextOwner', '#sum-nextVerb', '#sum-nextOutput', '#sum-nextDeadline']) await page.fill(sel, 'Revised ' + a);
    await go(page, frame, 'compare');
    for (const k of ['flight', 'coach', 'car']) await page.fill(`#cmp-${k}-arrival`, 'Revised');
    await go(page, frame, 'log');
    for (const id of ['S1', 'S2', 'S3', 'S4', 'S5']) {
      const pick = page.locator(`.log-nav .pick:has-text("${id}")`);
      if (await pick.isVisible()) await pick.click();
      await page.fill(`#log-${id}-publisher`, 'Revised publisher');
    }
    await wait(20000);
    await click('#btn-logout'); await click('#btn-logout-go');
    await page.waitForSelector('#screen-end:not([hidden])');
    await click('#screen-end .btn-primary');
  }
  await ctx.close();
}

const t0 = Date.now();
let next = 0;
await Promise.all(Array.from({ length: CONCURRENCY }, async () => { while (next < STUDENTS) { const i = next++; await student(i); process.stdout.write('.'); } }));
console.log(`\nran ${STUDENTS} students x ${ATTEMPTS} attempts in ${((Date.now() - t0) / 1000).toFixed(0)} s real time`);
await browser.close(); await srv.close();

const calls = srv.log.calls;
const by = {};
for (const c of calls) { const b = (by[c.fn] ||= { n: 0, ms: 0, out: 0, inn: 0, reads: 0, writes: 0 }); b.n++; b.ms += c.ms; b.out += c.bytesOut; b.inn += c.bytesIn; b.reads += c.reads; b.writes += c.writes; }
console.log('\nserver calls');
for (const [k, b] of Object.entries(by)) console.log(' ', k.padEnd(8), String(b.n).padStart(6), ' avg ms', (b.ms / b.n).toFixed(0).padStart(4), ' reads', b.reads, ' writes', b.writes);
const attempts = stat.attempts;
console.log(`\nattempts ${attempts}, saves per attempt ${(by.save.n / attempts).toFixed(1)}, API calls per attempt ${(calls.length / attempts).toFixed(1)}, virtual time per attempt ${(stat.virtualMs / attempts / 60000).toFixed(0)} min`);
console.log('forms rows posted', srv.log.forms.length);

// Static files. A request for a file already fetched in this browser is a revalidation. Netlify answers it with a 304 of about 400 bytes.
let staticReq = 0, staticBytes = 0;
for (const s of stat.statics) { staticReq++; staticBytes += s.revalidate ? 400 : s.bytes; }
const apiOut = calls.reduce((a, c) => a + c.bytesOut, 0), apiIn = calls.reduce((a, c) => a + c.bytesIn, 0);
const avgMs = calls.reduce((a, c) => a + c.ms, 0) / calls.length;
const COLD = 0.15, COLD_MS = 300;
const billedSeconds = calls.reduce((a, c) => a + c.ms / 1000, 0) + calls.length * COLD * COLD_MS / 1000;
const r = credits({ computeSeconds: billedSeconds, memGB: 1, requests: calls.length + staticReq, bytes: apiOut + staticBytes });
console.log(`\nstatic requests ${staticReq}, static bytes ${staticBytes}, API bytes out ${apiOut}, in ${apiIn}, avg call ${avgMs.toFixed(0)} ms, billed compute ${billedSeconds.toFixed(0)} s`);
console.log('AVERAGE CASE credits', JSON.stringify(r));
