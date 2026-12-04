// Logic tests on an in memory store. Run with: node test/run.mjs
import { readFileSync } from 'node:fs';
import { MemStore } from './memstore.mjs';
import { DATA } from '../public/data.js';
import * as schema from '../netlify/lib/schema.mjs';
import { COLUMNS } from '../netlify/lib/csv.mjs';
import { FORM_FIELDS, FORM_NAME } from '../netlify/lib/forms.mjs';

process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret';
process.env.ASSESSOR_PASSCODE = 'a long passcode 1234';

const fns = {};
for (const f of ['login', 'start', 'save', 'reset', 'submit', 'assessor', 'export']) {
  fns[f] = (await import(`../netlify/functions/${f}.mjs`)).default;
}

// ---------- harness ----------
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const eq = (a, b, msg) => {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg || 'not equal'}\n   got      ${x}\n   expected ${y}`);
};
const ok = (v, msg) => { if (!v) throw new Error(msg || 'not true'); };

let store;
let formPosts;
let formMode; // 'ok', 'fail', 'failOnce'
let logs;
const realFetch = globalThis.fetch;
const realLog = console.log;

function fresh() {
  store = new MemStore();
  globalThis.__SIM_STORE__ = store;
  formPosts = [];
  formMode = 'ok';
  logs = [];
  console.log = (...a) => { logs.push(a.join(' ')); };
  globalThis.fetch = async (url, init) => {
    formPosts.push({ url: String(url), body: new URLSearchParams(init.body) });
    if (formMode === 'fail') return new Response('no', { status: 404 });
    if (formMode === 'failOnce' && formPosts.length === 1) return new Response('no', { status: 500 });
    return new Response('', { status: 303 });
  };
}

async function call(fn, { method = 'POST', body, token, cookie, query = '', ip = '10.0.0.1', raw } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = cookie;
  const req = new Request(`https://site.test/api/${fn}${query}`, {
    method, headers, body: method === 'GET' ? undefined : (raw !== undefined ? raw : JSON.stringify(body ?? {}))
  });
  const res = await fns[fn](req, { ip });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, data, text, headers: res.headers };
}

const decode = (t) => JSON.parse(Buffer.from(t.split('.')[0], 'base64url').toString());
async function login(name, email) {
  const r = await call('login', { body: { name, email } });
  return { ...r, token: r.data && r.data.token, id: r.data && r.data.token ? decode(r.data.token).l : null };
}
function filled() {
  const a = schema.emptyAnswers();
  a.opened = ['S1', 'S3', 'S6'];
  a.log.S1 = { publisher: 'Kestrel Air', date: '3 January 2027', type: 'Primary', status: 'Open', decision: 'Use' };
  a.log.S3 = { publisher: 'Sahel Coaches', date: '2 January 2027', type: 'Primary', status: 'Confirmed', decision: 'Use' };
  a.log.S6 = { publisher: 'Ridgeway Chauffeur Services', date: '2 January 2027', type: 'Primary', status: 'Confirmed', decision: 'Use' };
  a.trust = { flight: { source: 'S1', reason: 'Own page, dated.' }, coach: { source: 'S3', reason: 'Operator page.' }, car: { source: 'S6', reason: 'Signed quote.' } };
  a.compare.flight = { price: '₦148,000', total: '₦592,000', transfer: 'Not found', arrival: '9:00 am', luggage: '20 kg a bag', source: 'S1' };
  a.compare.coach = { price: '₦52,000', total: '₦208,000', transfer: 'Not found', arrival: '6:30 to 8:30 am', luggage: 'Not found', source: 'S3' };
  a.compare.car = { price: '₦96,250', total: '₦385,000', transfer: 'None', arrival: 'About 6:00 am', luggage: 'Four medium bags', source: 'S6' };
  a.summary = { recommendation: 'Coach. It costs ₦208,000.', risk: 'Long night on the road.', openItems: 'Coach luggage is not found.', nextOwner: 'The assistant', nextVerb: 'confirms', nextOutput: 'luggage rules', nextDeadline: 'Thursday 7 January' };
  return a;
}
async function startShift(token) {
  const r = await call('start', { token, body: {} });
  ok(r.status === 200, `start ${r.status}`);
  return r.data;
}

// ---------- identity (framework section 7) ----------
test('login: new learner, same learner again, word order and accents', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  eq(a.status, 200);
  eq(a.data.attemptsUsed, 0);
  const b = await login('Obi, Ada', 'ada@example.com');
  eq(b.id, a.id, 'Obi, Ada is the same learner');
  const c = await login('ADA  OBI', 'Ada@Example.com');
  eq(c.id, a.id, 'case and spaces');
  const d = await login('Ọlá Adé', 'ola@example.com');
  const e = await login('ola ade', 'ola@example.com');
  eq(d.id, e.id, 'accents');
  const f = await login("D'Arcy Nwosu", 'darcy@example.com');
  const g = await login('Darcy Nwosu', 'darcy@example.com');
  eq(f.id, g.id, 'apostrophe');
});

test('login: name matches and email is new links the email, attempts carry over', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  await startShift(a.token);
  const b = await login('ada obi', 'ada.work@example.com');
  eq(b.status, 200);
  eq(b.id, a.id);
  eq(b.data.attemptsUsed, 1);
  ok(b.data.attempt && b.data.attempt.n === 1, 'open attempt returned');
  const c = await login('Ada Obi', 'ada.work@example.com');
  eq(c.id, a.id, 'new email now works');
});

test('login: email matches with another spelling is the same learner, first spelling kept', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const b = await login('Adaeze Obi', 'ada@example.com');
  eq(b.id, a.id);
  eq(b.data.name, 'Ada Obi');
});

test('login: name matches one learner, email belongs to another is refused', async () => {
  await login('Ada Obi', 'ada@example.com');
  await login('Tunde Bello', 'tunde@example.com');
  const r = await login('Ada Obi', 'tunde@example.com');
  eq(r.status, 409);
  eq(r.data.message, 'This email is registered to another learner. Use the name and email you first registered.');
  ok(!r.token, 'no token');
});

test('login: neither matches is a new learner', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const b = await login('Tunde Bello', 'tunde@example.com');
  ok(a.id !== b.id);
});

test('login: malformed input is refused before any Blob read', async () => {
  store.resetCounts();
  for (const body of [{}, { name: 'A', email: 'a@b.co' }, { name: 'Ada Obi', email: 'nope' }, { name: 5, email: 'a@b.co' }]) {
    const r = await call('login', { body });
    eq(r.status, 400);
  }
  eq((await call('login', { raw: '{bad' })).status, 400);
  eq(store.reads + store.writes, 0, 'store untouched');
});

test('login: a second device takes the attempt', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  const b = await login('Ada Obi', 'ada@example.com');
  const r1 = await call('save', { token: a.token, body: { n: s.n, rev: 1, answers: filled() } });
  eq(r1.status, 409);
  eq(r1.data.error, 'device');
  const r2 = await call('save', { token: b.token, body: { n: s.n, rev: 1, answers: filled() } });
  eq(r2.status, 200);
});

// ---------- attempts ----------
test('start: counts an attempt, repeat call returns the open one, fourth is refused', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  eq(a.data.attemptsUsed, 0, 'login uses none');
  const s1 = await startShift(a.token);
  eq(s1.n, 1);
  eq(s1.attemptsUsed, 1);
  const again = await startShift(a.token);
  eq(again.n, 1);
  eq(again.attemptsUsed, 1, 'no second attempt');
  for (let n = 1; n <= 3; n++) {
    if (n > 1) { const s = await startShift(a.token); eq(s.n, n); }
    const r = await call('submit', { token: a.token, body: { n, answers: filled() } });
    eq(r.status, 200);
    eq(r.data.attemptsUsed, n);
  }
  const fourth = await call('start', { token: a.token, body: {} });
  eq(fourth.status, 403);
  eq(fourth.data.error, 'no_attempts');
});

test('log out early: partial work is stored and the attempt is used', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  const part = schema.emptyAnswers();
  part.opened = ['S1'];
  part.log.S1.publisher = 'Kestrel Air';
  const r = await call('submit', { token: a.token, body: { n: s.n, answers: part } });
  eq(r.status, 200);
  eq(r.data.attemptsUsed, 1);
  const rec = JSON.parse(store.m.get(`learner/${a.id}`).data);
  eq(rec.attempts[0].status, 'submitted');
  eq(rec.attempts[0].answers.log.S1.publisher, 'Kestrel Air');
  const b = await login('Ada Obi', 'ada@example.com');
  eq(b.data.attemptsUsed, 1);
  eq(b.data.attempt, null);
});

test('save: older revision ignored, newer saved, save after submit refused', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  const one = filled(); one.summary.risk = 'one';
  const two = filled(); two.summary.risk = 'two';
  eq((await call('save', { token: a.token, body: { n: s.n, rev: 2, answers: two } })).data.rev, 2);
  const late = await call('save', { token: a.token, body: { n: s.n, rev: 1, answers: one } });
  eq(late.status, 200);
  eq(late.data.ignored, true);
  let rec = JSON.parse(store.m.get(`learner/${a.id}`).data);
  eq(rec.attempts[0].answers.summary.risk, 'two');
  await call('submit', { token: a.token, body: { n: s.n, answers: two } });
  const after = await call('save', { token: a.token, body: { n: s.n, rev: 9, answers: one } });
  eq(after.status, 409);
  eq(after.data.error, 'submitted');
});

test('save and submit: bad token, expired token, altered token and malformed body', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  eq((await call('save', { body: { n: 1, rev: 1, answers: {} } })).status, 401);
  eq((await call('save', { token: a.token + 'x', body: { n: 1, rev: 1, answers: {} } })).status, 401);
  const { sign } = await import('../netlify/lib/session.mjs');
  const old = sign({ k: 'l', l: a.id, d: 'x', e: 1 }, process.env.SESSION_SECRET);
  eq((await call('save', { token: old, body: { n: 1, rev: 1, answers: {} } })).status, 401);
  const wrongKind = sign({ k: 'a', e: Math.floor(Date.now() / 1000) + 99 }, process.env.SESSION_SECRET);
  eq((await call('save', { token: wrongKind, body: { n: 1, rev: 1, answers: {} } })).status, 401);
  store.resetCounts();
  const bad = [
    { n: 0, rev: 1, answers: {} }, { n: 1, rev: 0, answers: {} }, { n: 1, rev: 1.5, answers: {} },
    { n: 1, rev: 1, answers: 'x' }, { n: 1, rev: 1, answers: { log: 3 } }, { n: 1, rev: 1, answers: { summary: { risk: 5 } } }
  ];
  for (const body of bad) eq((await call('save', { token: a.token, body })).status, 400, JSON.stringify(body));
  eq((await call('save', { token: a.token, raw: 'x' })).status, 400);
  eq(store.reads + store.writes, 0, 'malformed requests read nothing');
  eq((await call('submit', { token: a.token, body: { n: 1 } })).status, 400, 'submit needs the answers');
});

test('save: long text is cut, unknown list values are emptied, control characters removed', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  const x = filled();
  x.summary.recommendation = 'a'.repeat(5000);
  x.log.S1.type = 'Made up';
  x.trust.car.reason = 'one\u0000two';
  await call('save', { token: a.token, body: { n: s.n, rev: 1, answers: x } });
  const rec = JSON.parse(store.m.get(`learner/${a.id}`).data);
  eq(rec.attempts[0].answers.summary.recommendation.length, 1000);
  eq(rec.attempts[0].answers.log.S1.type, '');
  eq(rec.attempts[0].answers.trust.car.reason, 'one two');
});

test('reset: clears work, uses no attempt, second reset refused, in flight save ignored', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  await call('save', { token: a.token, body: { n: s.n, rev: 3, answers: filled() } });
  const r = await call('reset', { token: a.token, body: { n: s.n, rev: 4 } });
  eq(r.status, 200);
  ok(r.data.rev > 4, 'revision above any save in flight');
  eq(r.data.answers, schema.emptyAnswers());
  const inflight = await call('save', { token: a.token, body: { n: s.n, rev: 4, answers: filled() } });
  eq(inflight.data.ignored, true);
  let rec = JSON.parse(store.m.get(`learner/${a.id}`).data);
  eq(rec.attempts.length, 1, 'no attempt used');
  eq(rec.attempts[0].answers, schema.emptyAnswers());
  const second = await call('reset', { token: a.token, body: { n: s.n, rev: r.data.rev } });
  eq(second.status, 409);
  eq(second.data.error, 'reset_used');
  const next = await call('save', { token: a.token, body: { n: s.n, rev: r.data.rev + 1, answers: filled() } });
  eq(next.data.ok, true);
});

// ---------- submit and Forms ----------
test('submit: posts one Forms row with the four fields and saves the status', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  const r = await call('submit', { token: a.token, body: { n: s.n, answers: filled() } });
  eq(r.status, 200);
  eq(formPosts.length, 1);
  const p = formPosts[0];
  eq(p.url, 'https://site.test/');
  eq(p.body.get('form-name'), FORM_NAME);
  eq([...p.body.keys()].sort(), ['form-name', ...FORM_FIELDS].sort());
  eq(p.body.get('name'), 'Ada Obi');
  eq(p.body.get('email'), 'ada@example.com');
  eq(p.body.get('attempt'), '1');
  ok(/^\d{4}-\d\d-\d\dT/.test(p.body.get('submitted_at')));
  const rec = JSON.parse(store.m.get(`learner/${a.id}`).data);
  eq(rec.attempts[0].forms.status, 'ok');
});

test('submit twice at once: one record, one Forms row, same answer both times', async () => {
  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  const [x, y] = await Promise.all([
    call('submit', { token: a.token, body: { n: s.n, answers: filled() } }),
    call('submit', { token: a.token, body: { n: s.n, answers: filled() } })
  ]);
  eq(x.status, 200); eq(y.status, 200);
  eq(x.data.attemptsUsed, 1); eq(y.data.attemptsUsed, 1);
  eq(formPosts.length, 1, 'one row');
  const rec = JSON.parse(store.m.get(`learner/${a.id}`).data);
  eq(rec.attempts.filter((t) => t.status === 'submitted').length, 1);
  const again = await call('submit', { token: a.token, body: { n: s.n, answers: filled() } });
  eq(again.status, 200);
  eq(formPosts.length, 1, 'a later submit posts nothing');
});

test('forms: one retry, and a failed post never fails the submission', async () => {
  formMode = 'failOnce';
  let a = await login('Ada Obi', 'ada@example.com');
  let s = await startShift(a.token);
  let r = await call('submit', { token: a.token, body: { n: s.n, answers: filled() } });
  eq(r.status, 200);
  eq(formPosts.length, 2, 'retried once');
  eq(JSON.parse(store.m.get(`learner/${a.id}`).data).attempts[0].forms.status, 'ok');

  formPosts.length = 0; logs.length = 0; formMode = 'fail';
  a = await login('Tunde Bello', 'tunde@example.com');
  s = await startShift(a.token);
  r = await call('submit', { token: a.token, body: { n: s.n, answers: filled() } });
  eq(r.status, 200);
  eq(formPosts.length, 2, 'two tries, no more');
  eq(JSON.parse(store.m.get(`learner/${a.id}`).data).attempts[0].forms.status, 'failed');
  ok(logs.some((l) => l.includes('[submit] step=forms') && l.includes('status=404')), 'reason logged with status');
  ok(!logs.some((l) => /tunde|@example/i.test(l)), 'no name or email in logs');
});

test('failed calls log a reason and no personal data', async () => {
  await login('Ada Obi', 'ada@example.com');
  logs.length = 0;
  const saved = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;
  eq((await call('login', { body: { name: 'Ada Obi', email: 'ada@example.com' } })).status, 500);
  process.env.SESSION_SECRET = saved;
  ok(logs.some((l) => l.startsWith('[login] step=env reason=')), 'env failure logged');
  ok(!logs.some((l) => /ada|@/i.test(l.replace('SESSION_SECRET', ''))), 'no personal data');
});

// ---------- export and assessor ----------
async function assessorCookie(ip) {
  const r = await call('assessor', { body: { passcode: process.env.ASSESSOR_PASSCODE }, ip });
  eq(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}

test('assessor: sign in sets a secure cookie, wrong passcode and lockout', async () => {
  const r = await call('assessor', { body: { passcode: process.env.ASSESSOR_PASSCODE } });
  eq(r.status, 200);
  const sc = r.headers.get('set-cookie');
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=28800']) ok(sc.includes(flag), flag);
  for (let i = 0; i < 5; i++) eq((await call('assessor', { body: { passcode: 'wrong' }, ip: '9.9.9.9' })).status, 401);
  eq((await call('assessor', { body: { passcode: process.env.ASSESSOR_PASSCODE }, ip: '9.9.9.9' })).status, 429, 'locked even with the right passcode');
  eq((await call('assessor', { body: { passcode: process.env.ASSESSOR_PASSCODE }, ip: '8.8.8.8' })).status, 200, 'another address is not locked');
});

test('export: needs a valid cookie', async () => {
  eq((await call('export', { method: 'GET' })).status, 401);
  eq((await call('export', { method: 'GET', cookie: 'wk12_assessor=abc.def' })).status, 401);
  const { sign } = await import('../netlify/lib/session.mjs');
  const expired = sign({ k: 'a', e: 5 }, process.env.SESSION_SECRET);
  eq((await call('export', { method: 'GET', cookie: `wk12_assessor=${expired}` })).status, 401);
  const learnerTok = sign({ k: 'l', l: 'x', d: 'y', e: Math.floor(Date.now() / 1000) + 99 }, process.env.SESSION_SECRET);
  eq((await call('export', { method: 'GET', cookie: `wk12_assessor=${learnerTok}` })).status, 401, 'learner token is not an assessor cookie');
  const c = await assessorCookie();
  const tampered = c.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A'));
  eq((await call('export', { method: 'GET', cookie: tampered })).status, 401);
});

const parseCsv = (t) => {
  const rows = []; let row = [], cur = '', q = false;
  t = t.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
};

test('export: 42 columns in the plan order, header only before any learner, then one row per submitted attempt', async () => {
  const cookie = await assessorCookie();
  let r = await call('export', { method: 'GET', cookie });
  eq(r.status, 200);
  ok(r.headers.get('content-type').startsWith('text/csv'));
  ok(r.headers.get('content-disposition').startsWith('attachment'));
  let rows = parseCsv(r.text);
  eq(rows.length, 1, 'header only');
  eq(rows[0].length, 42);
  eq(rows[0], COLUMNS);
  eq(rows[0].slice(0, 5), ['name', 'email', 'attempt', 'submitted_at', 'sources_opened']);
  eq(rows[0].slice(5, 11), ['log_s1', 'log_s2', 'log_s3', 'log_s4', 'log_s5', 'log_s6']);
  eq(rows[0].slice(11, 17), ['trust_flight', 'reason_flight', 'trust_coach', 'reason_coach', 'trust_car', 'reason_car']);
  eq(rows[0].slice(17, 23), ['flight_price', 'flight_total', 'flight_transfer', 'flight_arrival', 'flight_luggage', 'flight_source']);
  eq(rows[0].slice(35), ['recommendation', 'risk', 'open_items', 'next_owner', 'next_verb', 'next_output', 'next_deadline']);

  const a = await login('Ada Obi', 'ada@example.com');
  const s = await startShift(a.token);
  const x = filled();
  x.summary.recommendation = 'Coach, "premium".\nSecond line.';
  x.summary.risk = '=HYPERLINK("http://bad")';
  await call('submit', { token: a.token, body: { n: s.n, answers: x } });
  const b = await login('Tunde Bello', 'tunde@example.com');
  await startShift(b.token); // open draft

  r = await call('export', { method: 'GET', cookie });
  rows = parseCsv(r.text);
  eq(rows.length, 2, 'open draft not exported by default');
  const row = Object.fromEntries(rows[0].map((c, i) => [c, rows[1][i]]));
  eq(row.name, 'Ada Obi');
  eq(row.email, 'ada@example.com');
  eq(row.attempt, '1');
  eq(row.sources_opened, 'S1;S3;S6');
  eq(row.log_s1, 'Kestrel Air / 3 January 2027 / Primary / Open / Use');
  eq(row.log_s2, '', 'blank if not opened');
  eq(row.trust_coach, 'S3');
  eq(row.coach_luggage, 'Not found');
  eq(row.car_transfer, 'None');
  eq(row.recommendation, 'Coach, "premium".\nSecond line.');
  ok(row.risk.startsWith("'="), 'formula guarded');

  r = await call('export', { method: 'GET', cookie, query: '?drafts=1' });
  rows = parseCsv(r.text);
  eq(rows[0].length, 43);
  eq(rows[0][42], 'status');
  eq(rows.length, 3);
  eq(rows.map((q) => q[42]).slice(1).sort(), ['open', 'submitted']);
});

test('export: 100 fake attempts finish in batches of 25', async () => {
  store = new MemStore({ latency: 20 });
  globalThis.__SIM_STORE__ = store;
  const answers = filled();
  for (let i = 0; i < 100; i++) {
    const id = `id${String(i).padStart(3, '0')}`;
    await store.setJSON(`learner/${id}`, {
      v: 1, id, name: `Learner ${String(i).padStart(3, '0')}`, firstEmail: `l${i}@example.com`, emails: [`l${i}@example.com`],
      device: 'd', attempts: [{ n: 1, status: 'submitted', device: 'd', rev: 3, answers, startedAt: 'x', submittedAt: '2027-01-05T10:00:00.000Z', resetUsed: false, forms: { status: 'ok' } }]
    });
  }
  const cookie = await assessorCookie();
  store.resetCounts();
  const t0 = Date.now();
  const r = await call('export', { method: 'GET', cookie });
  const ms = Date.now() - t0;
  eq(parseCsv(r.text).length, 101);
  eq(store.reads, 100, 'one read per learner');
  ok(ms < 1500, `took ${ms} ms with 20 ms per read`);
});

// ---------- content checks ----------
test('data.js: every weekday matches its date', async () => {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const text = JSON.stringify(DATA);
  const re = /\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\s+(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+(\d{4}))?/g;
  let m, n = 0;
  while ((m = re.exec(text))) {
    const d = new Date(Date.UTC(Number(m[4] || 2027), months.indexOf(m[3]), Number(m[2])));
    eq(days[d.getUTCDay()], m[1], m[0]);
    n++;
  }
  ok(n >= 7, `only ${n} dated weekdays found`);
});

const money = (s) => Number(s.replace(/[^\d]/g, ''));
const src = (id) => DATA.sources.find((s) => s.id === id);
const lineWith = (id, re) => src(id).lines.find((l) => re.test(l));
const mins = (t) => { const m = t.match(/(\d{1,2}):(\d\d)\s*(am|pm)/i); return ((Number(m[1]) % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0)) * 60 + Number(m[2]); };

test('data.js: every figure in the marker key matches the pages and the request', async () => {
  const budget = money(DATA.request.paragraphs[0].match(/₦[\d,]+/)[0]);
  eq(budget, 600000);
  const flight = money(lineWith('S1', /Economy fare/).match(/₦[\d,]+/)[0]);
  const coach = money(lineWith('S3', /^Fare/).match(/₦[\d,]+/)[0]);
  const car = money(lineWith('S6', /^Total/).match(/₦[\d,]+/)[0]);
  eq([flight, flight * 4, budget - flight * 4], [148000, 592000, 8000]);
  eq([coach, coach * 4], [52000, 208000]);
  eq([car, car / 4], [385000, 96250]);
  const hire = money(lineWith('S6', /^Car hire/).match(/at (₦[\d,]+)/)[1]);
  eq(2 * hire + money(lineWith('S6', /^Fuel/).match(/₦[\d,]+/)[0]) + money(lineWith('S6', /^Driver allowance/).match(/₦[\d,]+/)[0]), car, 'quote lines add to the total');
  ok(car < budget && coach * 4 < budget, 'coach and car fit');
  // planted conflicts
  eq(money(lineWith('S2', /^From/).match(/₦[\d,]+/)[0]), 48500);
  eq(money(lineWith('S4', /₦/).match(/₦[\d,]+/)[0]), 95000);
  eq(money(lineWith('S5', /^Executive/).match(/₦[\d,]+/)[0]), 38000);
  // arrival
  const meeting = mins(DATA.request.paragraphs[0]);
  const exit = Number(DATA.request.facts.find((f) => /leave the airport/.test(f)).match(/(\d+) minutes/)[1]);
  const drive = Number(DATA.request.facts.find((f) => /airport to the venue/.test(f)).match(/(\d+) minutes/)[1]);
  const park = Number(DATA.request.facts.find((f) => /coach park/.test(f)).match(/(\d+) minutes/)[1]);
  eq(mins(lineWith('S1', /^Departs/)) , 6 * 60 + 30);
  eq(mins(lineWith('S1', /Arrives/).replace(/.*Arrives/, 'Arrives')) + exit + drive, meeting, 'flight lands with no margin');
  const dep = mins(lineWith('S3', /^Departs/));
  eq([(dep + 10 * 60) % 1440 + park, (dep + 12 * 60) % 1440 + park], [6 * 60 + 30, 8 * 60 + 30], 'coach 6:30 to 8:30 am');
  eq((mins(lineWith('S6', /pickup/)) + 10 * 60) % 1440, 6 * 60, 'car about 6:00 am');
  // quote expiry: 7 days from 2 January is Saturday 9 January, after the Friday 8 January decision
  const expiry = new Date(Date.UTC(2027, 0, 2 + 7));
  eq(expiry.getUTCDay(), 6);
});

test('data.js: lists and limits match the server schema', async () => {
  eq(DATA.sources.map((s) => s.id), schema.SOURCE_IDS);
  eq(DATA.log.types, schema.TYPES);
  eq(DATA.log.statuses, schema.STATUSES);
  eq(DATA.log.decisions, schema.DECISIONS);
  eq(DATA.options.map((o) => o.key), schema.OPTIONS);
  eq(DATA.compare.rows.map((r) => r.key), schema.CELLS);
  eq(DATA.compare.notFound, schema.NOT_FOUND);
  eq([DATA.summary.recommendation.key, ...Object.keys(DATA.summary)].length > 0, true);
  eq(DATA.summary.next.map((n) => n.key), schema.SUMMARY_FIELDS.slice(3));
  eq([DATA.trust.reasonLimit, DATA.summary.recommendation.limit, DATA.summary.risk.limit, DATA.summary.openItems.limit], [40, 100, 40, 40]);
  eq(DATA.attempts, schema.MAX_ATTEMPTS);
  eq(DATA.minutes, null);
  eq(DATA.compare.rows.length * DATA.options.length, 18);
  eq(DATA.log.hints, undefined);
  eq(DATA.notice, undefined);
  eq(DATA.timeNote, undefined);
  eq(DATA.startNote, undefined);
});

test('data.js: no en dash, em dash, or hyphen in learner facing text, and British spelling', async () => {
  const strings = [];
  (function walk(v) { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(DATA);
  for (const s of strings) {
    ok(!/[–—]/.test(s), `dash in: ${s}`);
    ok(!/\w-\w/.test(s), `hyphen in: ${s}`);
    ok(!/\b(program(me)|organis|analys(e|ed|es)\b|colour?ize)/i.test(s), `spelling in: ${s}`);
  }
});

test('hidden Forms definition in index.html matches what the function posts', async () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const form = html.match(/<form[^>]*data-netlify="true"[^>]*>([\s\S]*?)<\/form>/);
  ok(form, 'hidden form present');
  ok(/name="week12"/.test(form[0]) && /hidden/.test(form[0].split('>')[0]), 'named and hidden');
  const names = [...form[1].matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  eq(names, FORM_FIELDS);
  eq(FORM_NAME, 'week12');
});

// ---------- run ----------
let failed = 0;
for (const t of tests) {
  fresh();
  try { await t.fn(); realLog(`PASS  ${t.name}`); }
  catch (e) { failed++; realLog(`FAIL  ${t.name}\n   ${e.message}`); }
}
console.log = realLog;
globalThis.fetch = realFetch;
realLog(`\n${tests.length - failed} of ${tests.length} passed`);
process.exit(failed ? 1 : 0);
