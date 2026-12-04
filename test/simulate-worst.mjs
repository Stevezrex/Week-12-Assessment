// Worst case for 30 students x 3 attempts, run through the real functions on an in memory store.
// Every learner edits nonstop for 90 minutes, hops devices 5 times, resets once, and loads the site cold 6 times. Every call is billed at 0.5 s and 1 GB.
import { MemStore } from './memstore.mjs';
import { credits } from './credits.mjs';
import { emptyAnswers, sanitizeAnswers } from '../netlify/lib/schema.mjs';

process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret';
process.env.ASSESSOR_PASSCODE = 'a long passcode 1234';
const fns = {};
for (const f of ['login', 'start', 'save', 'reset', 'submit']) fns[f] = (await import(`../netlify/functions/${f}.mjs`)).default;
const STUDENTS = 30, ATTEMPTS = 3;
const MINUTES = Number(process.env.MINUTES || 90);
const STATIC_BYTES = 108829, STATIC_FILES = 6, COLD_LOADS = 6;

// the largest answers the server accepts
const big = (o) => (typeof o === 'string' ? 'x'.repeat(5000) : Array.isArray(o) ? o.map(big) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, big(v)])) : o);
const full = sanitizeAnswers(big(emptyAnswers()));
const payloadBytes = JSON.stringify({ n: 1, rev: 1000, answers: full }).length;

const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response('', { status: 303 });
const realLog = console.log; console.log = () => {};

async function run(savesPerAttempt, label) {
  const store = new MemStore();
  globalThis.__SIM_STORE__ = store;
  const tally = { calls: 0, errors: 0, out: 0, inn: 0, reads: 0, writes: 0 };
  const call = async (fn, body, token) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const b = JSON.stringify(body || {});
    const r0 = store.reads, w0 = store.writes;
    const res = await fns[fn](new Request('https://site.test/api/' + fn, { method: 'POST', headers, body: b }), { ip: '10.0.0.1' });
    const t = await res.text();
    tally.calls++; tally.inn += b.length; tally.out += t.length; tally.reads += store.reads - r0; tally.writes += store.writes - w0;
    if (res.status >= 400) tally.errors++;
    return { status: res.status, data: t ? JSON.parse(t) : null };
  };
  const perFn = {};
  for (let s = 1; s <= STUDENTS; s++) {
    for (let a = 1; a <= ATTEMPTS; a++) {
      let r = await call('login', { name: `Worst ${s}`, email: `worst${s}@example.com` });
      let token = r.data.token;
      r = await call('start', {}, token);
      let n = r.data.n, rev = 0;
      const hopAt = new Set([1, 2, 3, 4, 5].map((k) => Math.floor(savesPerAttempt * k / 6)));
      for (let i = 1; i <= savesPerAttempt; i++) {
        if (hopAt.has(i)) { r = await call('login', { name: `Worst ${s}`, email: `worst${s}@example.com` }); token = r.data.token; }
        rev++;
        r = await call('save', { n, rev, answers: full }, token);
        if (r.status !== 200) throw new Error('save failed ' + JSON.stringify(r));
      }
      if (a === 1) { r = await call('reset', { n, rev: rev + 1 }, token); rev += 2; }
      r = await call('submit', { n, rev: rev + 1, answers: full }, token);
      if (r.status !== 200) throw new Error('submit failed ' + JSON.stringify(r));
    }
  }
  const staticReq = STUDENTS * ATTEMPTS * COLD_LOADS * STATIC_FILES, staticBytes = STUDENTS * ATTEMPTS * COLD_LOADS * STATIC_BYTES;
  const res = credits({ computeSeconds: tally.calls * 0.5, memGB: 1, requests: tally.calls + staticReq, bytes: tally.out + tally.inn + staticBytes });
  console.log = realLog;
  console.log(`${label}: ${savesPerAttempt} saves per attempt, ${tally.calls} API calls in all (${(tally.calls / (STUDENTS * ATTEMPTS)).toFixed(0)} per attempt), ${tally.errors} errors, payload ${payloadBytes} B`);
  console.log('  ', JSON.stringify(res));
  console.log = () => {};
  return res;
}
const perAttemptMinutes = MINUTES;
const after = await run(Math.floor(perAttemptMinutes * 60 / 15), 'THIS BUILD (4 s wait, 15 s minimum gap)');
const before = await run(Math.floor(perAttemptMinutes * 60 / 2.1), 'BEFORE (2 s wait, no gap)');
console.log = realLog;
console.log(`\nworst case with this build: ${after.total} credits for the cohort, ${after.plusOneDeploy} with one deploy, ${after.ofFreePlan300} of the Free plan`);
console.log(`worst case before the change: ${before.total} credits, ${before.plusOneDeploy} with one deploy, ${before.ofFreePlan300} of the Free plan`);
