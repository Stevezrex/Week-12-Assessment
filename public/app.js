import { DATA } from './data.js';
import { mountArt, art } from './art.js';

// ---------- small helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const countWords = (v) => (v.trim() ? v.trim().split(/\s+/).length : 0);

// Cut a text at the end of its Nth word.
function clampWords(v, limit) {
  const re = /\S+/g;
  let m, n = 0, end = 0;
  while ((m = re.exec(v))) {
    n++;
    if (n === limit) end = m.index + m[0].length;
    if (n > limit) return v.slice(0, end);
  }
  return v;
}

const initials = (name) => {
  const w = name.trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '?';
  return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[w.length - 1][0]).toUpperCase();
};

// ---------- browser storage (may be blocked, so every call is guarded) ----------
const mem = new Map();
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return mem.get(k) ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { mem.set(k, v); } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } mem.delete(k); }
};

// ---------- answers ----------
const SRC = DATA.sources;
const OPT = DATA.options;
const CELL = DATA.compare.rows;
const SUMF = ['recommendation', 'risk', 'openItems', 'nextOwner', 'nextVerb', 'nextOutput', 'nextDeadline'];

function emptyAnswers() {
  const a = { opened: [], log: {}, trust: {}, compare: {}, summary: {} };
  for (const s of SRC) a.log[s.id] = { publisher: '', date: '', type: '', status: '', decision: '' };
  for (const o of OPT) {
    a.trust[o.key] = { source: '', reason: '' };
    a.compare[o.key] = {};
    for (const c of CELL) a.compare[o.key][c.key] = '';
  }
  for (const f of SUMF) a.summary[f] = '';
  return a;
}

// Fill gaps so a partly saved set always has every field.
function normalize(a) {
  const base = emptyAnswers();
  if (!a || typeof a !== 'object') return base;
  if (Array.isArray(a.opened)) base.opened = a.opened.filter((id) => SRC.some((s) => s.id === id));
  for (const s of SRC) Object.assign(base.log[s.id], (a.log && a.log[s.id]) || {});
  for (const o of OPT) {
    Object.assign(base.trust[o.key], (a.trust && a.trust[o.key]) || {});
    Object.assign(base.compare[o.key], (a.compare && a.compare[o.key]) || {});
  }
  Object.assign(base.summary, a.summary || {});
  return base;
}

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], obj)[last] = value;
}

const logFull = (r) => r && r.publisher.trim() && r.date.trim() && r.type && r.status && r.decision;
function progress(a) {
  const logged = a.opened.filter((id) => logFull(a.log[id])).length;
  const trust = OPT.filter((o) => a.trust[o.key].source && a.trust[o.key].reason.trim()).length;
  let cells = 0;
  for (const o of OPT) for (const c of CELL) if (String(a.compare[o.key][c.key]).trim()) cells++;
  const sum = SUMF.filter((f) => a.summary[f].trim()).length;
  return { opened: a.opened.length, logged, trust, cells, sum };
}
const isComplete = (a) => {
  const p = progress(a);
  return p.logged >= DATA.log.minComplete && p.trust === OPT.length && p.cells === OPT.length * CELL.length && p.sum === SUMF.length;
};

// ---------- state ----------
const S = {
  phase: 'login', // login, request, shift, end
  token: null, learnerId: null, name: '', attemptsUsed: 0, max: DATA.attempts,
  n: 0, rev: 0, dirty: false, resetUsed: false, answers: emptyAnswers(),
  view: 'sources', source: null, logCur: null,
  save: 'saved', stopped: null, inflight: false, timer: null, submitting: false, endKind: 'submitted'
};

const shell = $('#shell');
const phoneMQ = window.matchMedia('(max-width: 767px)');

function tokenPayload(t) {
  try { return JSON.parse(atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
}

function persist() {
  if (!S.token) return;
  store.set('wk12.session', JSON.stringify({
    token: S.token, learnerId: S.learnerId, name: S.name, attemptsUsed: S.attemptsUsed, max: S.max,
    phase: S.phase, n: S.n, resetUsed: S.resetUsed, view: S.view
  }));
  if (S.phase === 'shift') {
    store.set('wk12.copy', JSON.stringify({ learnerId: S.learnerId, n: S.n, base: S.rev, dirty: S.dirty, answers: S.answers }));
  }
}
const dropSession = () => store.del('wk12.session');
const dropCopy = () => store.del('wk12.copy');

// ---------- server ----------
async function api(path, body, keepalive) {
  try {
    const headers = { 'content-type': 'application/json' };
    if (S.token) headers.authorization = 'Bearer ' + S.token;
    const res = await fetch('/api/' + path, { method: 'POST', headers, body: JSON.stringify(body || {}), keepalive: keepalive === true });
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

// ---------- save status ----------
const STATUS_TEXT = { saved: 'Saved', saving: 'Saving', waiting: 'Waiting for signal', stopped: 'Not saving' };
function setStatus(state) {
  if (S.save === state && $('#status').dataset.state === state) return;
  S.save = state;
  for (const el of [$('#status'), $('#status2')]) {
    if (!el) continue;
    el.dataset.state = state;
    el.textContent = STATUS_TEXT[state];
  }
}

function changed() {
  S.dirty = true;
  persist();
  updateSubmitLabel();
  if (S.stopped) return;
  setStatus('saving');
  clearTimeout(S.timer);
  S.timer = setTimeout(flush, Math.max(SAVE_DELAY, lastSend + SAVE_GAP - Date.now()));
}

let queued = false;
// Save after 4 quiet seconds, and never more than once in 15 seconds. The copy on the device covers the gap.
const SAVE_DELAY = 4000;
const SAVE_GAP = 15000;
let lastSend = 0;
async function flush(keep) {
  clearTimeout(S.timer);
  S.timer = null;
  if (S.stopped || S.phase !== 'shift' || !S.token || !S.dirty) return;
  if (S.inflight) { queued = true; return; }
  S.inflight = true;
  lastSend = Date.now();
  setStatus('saving');
  const sent = JSON.stringify(S.answers);
  const rev = S.rev + 1;
  const n = S.n;
  const r = await api('save', { n, rev, answers: S.answers }, keep === true);
  S.inflight = false;
  if (S.phase !== 'shift' || S.n !== n) return;
  if (r.status === 200 && r.data) {
    const ignored = r.data.ignored === true;
    S.rev = Math.max(S.rev, r.data.rev || rev);
    if (!ignored && JSON.stringify(S.answers) === sent) { S.dirty = false; setStatus('saved'); }
    persist();
    if (ignored || queued) { queued = false; flush(); }
  } else if (r.status === 401) stop('auth');
  else if (r.status === 409) stop((r.data && r.data.error) || 'device');
  else if (r.status === 404) stop('lost');
  else setStatus('waiting');
}

window.addEventListener('online', () => { if (S.dirty) flush(); });
// A phone freezes timers when the learner leaves the page. Send what is waiting right then, once.
const leaveSave = () => { if (S.dirty && S.timer) flush(true); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leaveSave(); });
window.addEventListener('pagehide', leaveSave);

const STOP_TEXT = {
  auth: 'Your session has ended. Log in again to keep working. Your work is saved on this device.',
  device: 'This attempt is now open on another device. Log in again here to take it back.',
  submitted: 'This attempt was already submitted.',
  lost: 'This attempt could not be found. Log in again.'
};
function stop(reason) {
  S.stopped = reason;
  clearTimeout(S.timer);
  setStatus('stopped');
  if (reason === 'submitted') { dropCopy(); }
  const b = $('#banner');
  b.replaceChildren(STOP_TEXT[reason] || STOP_TEXT.lost, ' ',
    h('button', { type: 'button', class: 'btn', onclick: () => leave(reason !== 'submitted') }, 'Log in again'));
  b.hidden = false;
  $('#body').inert = true;
  $('#dock').inert = true;
}

// Back to the login screen. The saved copy stays unless the attempt is finished.
function leave(keepCopy) {
  clearTimeout(S.timer);
  dropSession();
  if (!keepCopy) dropCopy();
  Object.assign(S, {
    phase: 'login', token: null, learnerId: null, name: '', n: 0, rev: 0, dirty: false, stopped: null,
    inflight: false, submitting: false, answers: emptyAnswers(), source: null, logCur: null, view: 'sources'
  });
  $('#banner').hidden = true;
  $('#body').inert = false;
  $('#dock').inert = false;
  render();
}

// ---------- login, start, submit, reset ----------
async function doLogin(name, email, errEl, btn) {
  btn.disabled = true;
  errEl.textContent = '';
  const r = await api('login', { name, email });
  btn.disabled = false;
  if (r.status !== 200 || !r.data) {
    errEl.textContent = (r.data && r.data.message) || (r.status === 0 || r.status >= 500
      ? 'Could not reach the server. Check your signal and try again.' : 'Enter your name and a valid email address.');
    return;
  }
  const d = r.data;
  Object.assign(S, { token: d.token, learnerId: tokenPayload(d.token).l, name: d.name, attemptsUsed: d.attemptsUsed, max: d.max, stopped: null });
  let notice = '';
  if (d.attempt) {
    S.n = d.attempt.n;
    S.rev = d.attempt.rev;
    S.resetUsed = d.attempt.resetUsed;
    S.answers = normalize(d.attempt.answers);
    S.dirty = false;
    S.phase = 'shift';
    const copy = readCopy();
    if (copy && copy.learnerId === S.learnerId && copy.n === S.n && copy.dirty) {
      if (copy.base === S.rev) { S.answers = normalize(copy.answers); S.dirty = true; }
      else notice = 'Newer work was saved on another device, so the unsent changes on this device were dropped.';
    }
    dropCopy();
  } else {
    dropCopy();
    S.phase = S.attemptsUsed >= S.max ? 'end' : 'request';
    S.endKind = 'used';
  }
  S.view = 'sources';
  persist();
  render();
  if (notice) showNotice(notice);
  if (S.dirty) flush();
}

function readCopy() {
  try { return JSON.parse(store.get('wk12.copy')); } catch { return null; }
}

async function doStart(btn, errEl) {
  btn.disabled = true;
  errEl.textContent = '';
  const r = await api('start', {});
  btn.disabled = false;
  if (r.status === 200 && r.data) {
    Object.assign(S, { n: r.data.n, rev: r.data.rev, answers: normalize(r.data.answers), resetUsed: r.data.resetUsed, attemptsUsed: r.data.attemptsUsed, dirty: false, phase: 'shift', view: 'sources', source: null, logCur: null });
    persist();
    render();
  } else if (r.status === 401) stop('auth');
  else if (r.status === 409) stop('device');
  else if (r.status === 403) errEl.textContent = 'All attempts are used.';
  else errEl.textContent = 'Could not reach the server. Check your signal and try again.';
}

async function doSubmit(errEl, btns) {
  S.submitting = true;
  btns.forEach((b) => { b.disabled = true; });
  clearTimeout(S.timer);
  const r = await api('submit', { n: S.n, answers: S.answers });
  S.submitting = false;
  if (r.status === 200 && r.data) {
    S.attemptsUsed = r.data.attemptsUsed;
    S.endKind = 'submitted';
    dropSession();
    dropCopy();
    S.token = null;
    S.phase = 'end';
    closeDialogs();
    render();
    return;
  }
  btns.forEach((b) => { b.disabled = false; });
  closeDialogs();
  if (r.status === 401) stop('auth');
  else if (r.status === 409) stop((r.data && r.data.error) || 'device');
  else showNotice('Could not submit. Check your signal and try again. Your work is kept.');
}

async function doReset(errEl, btns) {
  btns.forEach((b) => { b.disabled = true; });
  clearTimeout(S.timer);
  const r = await api('reset', { n: S.n, rev: S.rev });
  btns.forEach((b) => { b.disabled = false; });
  if (r.status === 200 && r.data) {
    S.rev = r.data.rev;
    S.answers = normalize(r.data.answers);
    S.dirty = false;
    S.resetUsed = true;
    S.source = null;
    S.logCur = null;
    persist();
    setStatus('saved');
    closeDialogs();
    renderRequestPanels();
    updateResetButtons();
    updateSubmitLabel();
    setView('sources');
  } else if (r.status === 409 && r.data && r.data.error === 'reset_used') {
    S.resetUsed = true;
    closeDialogs();
    updateResetButtons();
  } else if (r.status === 401) { closeDialogs(); stop('auth'); }
  else if (r.status === 409) { closeDialogs(); stop((r.data && r.data.error) || 'device'); }
  else errEl.textContent = 'Could not reset. Check your signal and try again.';
}

// ---------- request text ----------
function requestBody(level) {
  const R = DATA.request;
  const wrap = h('div', { class: 'reqtext' });
  wrap.append(
    h('div', { class: 'reqhead' },
      h('span', { class: 'badge badge-clay', 'aria-hidden': 'true' }, DATA.people.manager.initials),
      h('div', {}, h(level, {}, R.subject), h('p', { class: 'small' }, `From ${R.from}`), h('p', { class: 'small' }, R.sent))),
    ...R.paragraphs.map((t) => h('p', {}, t)),
    h('h3', {}, R.factsHeading),
    h('ul', {}, ...R.facts.map((f) => h('li', {}, f)))
  );
  return wrap;
}

function renderRequestPanels() {
  const panel = $('#reqpanel');
  panel.replaceChildren(
    h('div', { class: 'row' },
      art('i-envelope', 'ico'),
      h('h2', {}, 'Request'),
      h('button', { type: 'button', class: 'btn btn-line reqtoggle', id: 'btn-reqtoggle', 'aria-expanded': 'true',
        onclick: (e) => {
          const open = panel.classList.toggle('collapsed');
          e.currentTarget.setAttribute('aria-expanded', String(!open));
          e.currentTarget.textContent = open ? 'Show request' : 'Hide request';
          $('.reqtext', panel).hidden = open;
        } }, 'Hide request')),
    requestBody('h3')
  );
  $('#dlg-request-body').replaceChildren(requestBody('h3'));
  $('#reqbar-text').textContent = `Request from ${DATA.people.manager.name}`;
}

// ---------- screens ----------
function renderLogin() {
  const err = h('p', { class: 'err', role: 'alert' });
  const name = h('input', { type: 'text', id: 'login-name', autocomplete: 'name', required: true, maxlength: '100' });
  const email = h('input', { type: 'email', id: 'login-email', autocomplete: 'email', required: true, maxlength: '254', inputmode: 'email' });
  const btn = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Log in');
  $('#screen-login').replaceChildren(
    h('form', { class: 'card top narrow', novalidate: true, onsubmit: (e) => { e.preventDefault(); doLogin(name.value, email.value, err, btn); } },
      h('div', { class: 'row' }, art('i-envelope', 'ico'), h('h1', {}, DATA.loginHeading)),
      h('p', { class: 'hint note' }, DATA.loginNote),
      h('div', { class: 'field note' }, h('label', { for: 'login-name' }, 'Name'), name),
      h('div', { class: 'field' }, h('label', { for: 'login-email' }, 'Email address'), email),
      btn, err)
  );
}

function renderRequestScreen() {
  const err = h('p', { class: 'err', role: 'alert' });
  const btn = h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-start', onclick: () => doStart(btn, err) }, 'Start shift');
  const P = DATA.people;
  $('#screen-request').replaceChildren(
    h('div', { class: 'narrow' },
      h('div', { class: 'card top' }, h('div', { class: 'row' }, art('i-envelope', 'ico'), h('h1', {}, 'Request')), h('div', { class: 'note' }, requestBody('h2'))),
      h('div', { class: 'card' },
        h('h2', {}, P.travellersHeading),
        h('ul', { class: 'people' }, ...P.travellers.map((t) => h('li', { class: 'person' },
          h('span', { class: `badge badge-${t.tone}`, 'aria-hidden': 'true' }, t.initials),
          h('span', {}, h('b', {}, t.name), h('span', { class: 'small' }, t.role)))))),
      h('div', { class: 'card pale' },
        h('p', { class: 'attempt' }, `Attempt ${S.attemptsUsed + 1} of ${S.max}`), h('div', { class: 'note' }, btn), err))
  );
}

function renderEnd() {
  const left = S.max - S.attemptsUsed;
  const used = S.endKind === 'used';
  $('#screen-end').replaceChildren(
    h('div', { class: 'narrow' },
      h('div', { class: 'card top endcard' },
        art('logo-bhf', 'logo logo-big on-light'),
        h('h1', {}, used ? 'All attempts are used.' : 'Thank you.'),
        used ? null : h('p', { class: 'note' }, DATA.endText),
        h('p', { class: 'note' }, `Attempts used: ${S.attemptsUsed} of ${S.max}.`),
        left > 0 && !used ? h('p', { class: 'hint' }, 'Log in again when you want to use another attempt.') : null,
        h('div', { class: 'note' }, h('button', { type: 'button', class: 'btn btn-primary', onclick: () => leave(false) }, 'Back to login'))))
  );
}

// ---------- tabs, dock, buttons ----------
const STAGES = [
  { id: 'sources', label: 'Sources', icon: 'i-sources', cls: 'st-sources' },
  { id: 'log', label: 'Log', icon: 'i-log', cls: 'st-log' },
  { id: 'compare', label: 'Compare', icon: 'i-scales', cls: 'st-compare' },
  { id: 'summary', label: 'Summary', icon: 'i-memo', cls: 'st-summary' }
];

function buildNav() {
  const mk = () => STAGES.map((s) => h('button', { type: 'button', class: `tab ${s.cls}`, 'data-view': s.id, onclick: () => setView(s.id, true) },
    h('span', { class: 'tile' }, art(s.icon, 'ico')), h('span', {}, s.label)));
  $('#tabs').replaceChildren(...mk());
  const rs = h('button', { type: 'button', class: 'rs', id: 'btn-reset-dock', onclick: openReset }, h('span', {}, 'Reset'));
  $('#dock').replaceChildren(...mk(), rs);
  $('#btn-reset-top').addEventListener('click', openReset);
  $('#btn-logout').addEventListener('click', openLogout);
  $('#btn-reqbar').addEventListener('click', () => $('#dlg-request').showModal());
  $('#btn-req-close').addEventListener('click', () => $('#dlg-request').close());
}

function updateResetButtons() {
  for (const b of [$('#btn-reset-top'), $('#btn-reset-dock')]) {
    if (!b) continue;
    b.disabled = S.resetUsed;
    const label = S.resetUsed ? 'Reset used' : 'Reset';
    if (b.id === 'btn-reset-dock') b.replaceChildren(h('span', {}, label)); else b.textContent = label;
  }
}

let submitLabel = '';
function updateSubmitLabel() {
  const b = $('#btn-logout');
  const label = S.phase === 'shift' && isComplete(S.answers) ? 'Submit and log out' : 'Log out';
  if (label === submitLabel) return;
  submitLabel = label;
  b.textContent = label;
  b.classList.toggle('ready', label !== 'Log out');
}

function setView(v, focus) {
  S.view = v;
  for (const id of STAGES.map((s) => s.id)) $(`#view-${id}`).hidden = id !== v;
  $$('.tab').forEach((t) => t.setAttribute('aria-current', String(t.dataset.view === v)));
  renderView(v);
  persist();
  const body = $('#body');
  body.scrollTop = 0;
  $('#main').scrollTop = 0;
  if (focus) { const t = $(`#view-${v} h2`); if (t) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); } }
}

function render(moveFocus = true) {
  const p = S.phase;
  shell.dataset.phase = p;
  const inShift = p === 'shift';
  $('#screen-login').hidden = p !== 'login';
  $('#screen-request').hidden = p !== 'request';
  $('#screen-shift').hidden = !inShift;
  $('#screen-end').hidden = p !== 'end';
  $('#badge').hidden = !(p === 'request' || inShift);
  $('#badge').textContent = initials(S.name);
  $('#badge').setAttribute('aria-label', `Logged in as ${S.name}`);
  $('#btn-logout').hidden = !(p === 'request' || inShift);
  $('#btn-reset-top').hidden = !inShift;
  $('#status').hidden = !inShift;
  $('#tabs').hidden = !inShift;
  $('#dock').hidden = !inShift;
  $('#reqbar').hidden = !inShift;
  $('#reqpanel').hidden = !inShift;
  submitLabel = '';
  updateSubmitLabel();
  if (p === 'request') renderRequestScreen();
  if (p === 'end') renderEnd();
  if (inShift) {
    renderRequestPanels();
    updateResetButtons();
    setStatus(S.dirty ? 'saving' : 'saved');
    setView(S.view || 'sources');
  }
  if (moveFocus) $('#main').focus({ preventScroll: true });
}

function showNotice(text) {
  const b = $('#banner');
  b.replaceChildren(text, ' ', h('button', { type: 'button', class: 'btn', onclick: () => { b.hidden = true; } }, 'Close'));
  b.hidden = false;
}

// ---------- field helpers ----------
function counter(limit) {
  return h('p', { class: 'count', 'aria-live': 'off' });
}
function updateCount(el, v, limit) {
  const n = countWords(v);
  const at = n >= limit;
  el.classList.toggle('at-limit', at);
  const text = at ? 'Limit reached' : `${n} of ${limit} words`;
  if (el.textContent !== text) el.textContent = text;
}

function bindText(el, path, limit, cnt) {
  el.value = getPath(S.answers, path) || '';
  el.classList.toggle('filled', !!el.value.trim());
  if (cnt) updateCount(cnt, el.value, limit);
  el.addEventListener('input', () => {
    let v = el.value;
    if (limit) { const c = clampWords(v, limit); if (c !== v) { v = c; el.value = c; } }
    setPath(S.answers, path, v);
    el.classList.toggle('filled', !!v.trim());
    if (cnt) updateCount(cnt, v, limit);
    changed();
  });
}

function bindSelect(el, path, hintEl, hints) {
  el.value = getPath(S.answers, path) || '';
  const showHint = () => { if (hintEl) hintEl.textContent = (hints && hints[el.value]) || ''; };
  el.classList.toggle('filled', !!el.value);
  showHint();
  el.addEventListener('change', () => {
    setPath(S.answers, path, el.value);
    el.classList.toggle('filled', !!el.value);
    showHint();
    changed();
  });
}

function chipFor(input, value, label) {
  return h('button', { type: 'button', class: 'chip', onclick: () => {
    input.value = value;
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  } }, label);
}

const sortedOpened = () => SRC.map((s) => s.id).filter((id) => S.answers.opened.includes(id));
const srcOf = (id) => SRC.find((s) => s.id === id);

function selectEl(id, options, placeholder) {
  return h('select', { id }, h('option', { value: '' }, placeholder), ...options.map((o) => h('option', { value: o.value }, o.label)));
}

function field(label, control, extra) {
  return h('div', { class: 'field' }, h('label', { for: control.id }, label), control, extra);
}

// ---------- Sources ----------
function renderView(id) {
  if (id === 'sources') renderSources();
  if (id === 'log') renderLog();
  if (id === 'compare') renderCompare();
  if (id === 'summary') renderSummary();
}

function openSource(id) {
  if (!S.answers.opened.includes(id)) { S.answers.opened.push(id); changed(); }
  S.source = id;
  renderSources(true);
  if (phoneMQ.matches) { $('#body').scrollTop = 0; const b = $('.back'); if (b) b.focus({ preventScroll: true }); }
  else { const r = $('.result[aria-current="true"]'); if (r) r.focus({ preventScroll: true }); }
}

function renderSources(animate) {
  const root = $('#view-sources');
  const results = h('ul', { class: 'results' }, ...SRC.map((s) => h('li', {},
    h('button', { type: 'button', class: 'result', 'data-id': s.id, 'aria-current': S.source === s.id ? 'true' : null, onclick: () => openSource(s.id) },
      h('span', { class: 'r-title' }, s.title),
      h('span', { class: 'r-site' }, s.site),
      h('span', { class: 'r-date' }, s.date),
      h('span', { class: 'r-line' }, s.lines[0])))));
  const pane = h('div', { class: 'pagepane' });
  if (S.source) {
    const s = srcOf(S.source);
    pane.append(
      h('button', { type: 'button', class: 'back', onclick: () => { S.source = null; renderSources(); } }, art('i-back', 'ico-i'), 'Back to list'),
      pageFor(s));
    if (animate) pane.classList.add('sheetin');
  } else {
    pane.append(h('p', { class: 'emptypane' }, DATA.sourcesEmpty));
  }
  root.replaceChildren(
    h('div', { class: 'card top st-sources' }, h('h2', {}, DATA.sourcesHeading), h('p', { class: 'hint' }, DATA.sourcesNote(SRC.length))),
    h('div', { class: 'res-wrap' + (S.source ? ' reading' : '') }, results, pane));
}

// ---------- source pages: drawn imitations, system fonts ----------
function sr(t) { return h('h3', { class: 'sr' }, t); }
function navEl(arr) { return h('nav', { class: 'sp-nav drawn', 'aria-hidden': 'true' }, ...(arr || []).map((t) => h('span', {}, t))); }
function foot(src) {
  const c = src.chrome || {};
  return h('div', { class: 'sp-foot' },
    c.showDate ? h('span', { class: 'upd' }, src.date) : null,
    ...(c.footer || []).map((t) => h('span', { class: 'drawn', 'aria-hidden': 'true' }, t)));
}

function pageFor(src) {
  const L = src.lines, c = src.chrome || {};
  switch (src.id) {
    case 'S1': {
      const codes = L[0].match(/\(([A-Z]{3})\)[^(]*\(([A-Z]{3})\)/);
      const times = L[1].match(/Departs\s+(\d{1,2}:\d\d\s*[ap]m)\.\s*Arrives\s+(\d{1,2}:\d\d\s*[ap]m)/i);
      const card = h('div', { class: 's1-card' });
      if (codes && times) {
        card.append(h('div', { class: 's1-route', 'aria-hidden': 'true' },
          h('div', { class: 's1-code' }, codes[1], h('span', {}, times[1])),
          h('div', { class: 's1-arc' }, art('i-plane', 'ico')),
          h('div', { class: 's1-code' }, codes[2], h('span', {}, times[2]))));
      }
      card.append(h('p', {}, L[0]), h('p', {}, L[1]));
      return h('article', { class: 'sp sp-s1' }, sr(src.heading),
        h('div', { class: 'sp-bar' }, art('logo-kes', 'logo'), navEl(c.nav)),
        h('div', { class: 'sp-body' }, card, h('p', { class: 's1-fare' }, L[2]), h('p', {}, L[3]), h('p', { class: 'small' }, L[4])),
        foot(src));
    }
    case 'S2':
      return h('article', { class: 'sp sp-s2' }, sr(src.heading),
        h('div', { class: 'sp-bar' }, art('logo-rf', 'logo'), navEl(c.nav)),
        h('div', { class: 'sp-body' },
          h('div', { class: 's2-search drawn', 'aria-hidden': 'true' }, art('i-search', 'ico-i'), h('span', {}, c.search)),
          h('p', {}, L[0]),
          h('div', { class: 's2-card' },
            h('p', { class: 't' }, L[1]), h('p', { class: 's2-fare' }, L[2]), h('p', {}, L[3]), h('p', {}, L[4]),
            h('span', { class: 's2-btn drawn', 'aria-hidden': 'true' }, c.button)),
          h('p', { class: 'small' }, L[5])),
        foot(src));
    case 'S3':
      return h('article', { class: 'sp sp-s3' }, sr(src.heading),
        h('div', { class: 'sp-bar' }, art('logo-sc', 'logo'), navEl(c.nav)),
        h('div', { class: 'sp-body' },
          art('d-coach', 's3-art'),
          h('p', {}, h('strong', {}, L[0])),
          h('div', { class: 's3-ticket' }, h('p', {}, L[1]), h('p', { class: 's3-fare' }, L[2]), h('p', {}, L[3])),
          h('p', {}, L[4]), h('p', {}, L[5])),
        foot(src));
    case 'S4':
      return h('article', { class: 'sp sp-s4' }, sr(src.heading),
        h('div', { class: 's4-top drawn', 'aria-hidden': 'true' }, art('i-back', 'ico-i'), h('span', { class: 's4-dot' })),
        h('div', { class: 's4-chat' },
          h('div', { class: 's4-bubble' },
            h('p', { class: 's4-fwd' }, art('i-fwd', 'ico-i'), L[0]),
            h('p', {}, L[1]), h('p', {}, L[2]), h('p', {}, L[3]))));
    case 'S5':
      return h('article', { class: 'sp sp-s5' },
        h('div', { class: 's5-sheet' }, h('p', {}, L[0]), h('h3', {}, src.heading), ...L.slice(1).map((t) => h('p', {}, t))));
    case 'S6': {
      const rows = L.slice(1, 10).map((t) => {
        const m = t.match(/^(.*?:)\s+(₦[\d,]+\.?)$/);
        if (!m) return h('p', { class: 'one' }, t);
        return /^Total/.test(t) ? null : h('p', {}, h('span', {}, m[1]), ' ', h('span', {}, m[2]));
      });
      const totalLine = L.find((t) => /^Total/.test(t));
      const tm = totalLine && totalLine.match(/^(.*?:)\s+(₦[\d,]+\.?)$/);
      return h('article', { class: 'sp sp-s6' }, sr(src.heading),
        h('div', { class: 'sp-bar' }, art('logo-rw', 'logo')),
        h('div', { class: 'sp-body' },
          h('p', { class: 'one' }, h('strong', {}, L[0])),
          h('div', { class: 's6-lines' }, ...rows),
          tm ? h('div', { class: 's6-total' }, h('span', {}, tm[1]), ' ', h('span', {}, tm[2])) : null,
          h('p', {}, L[10]), h('p', {}, L[11]),
          h('div', { class: 's6-sign' }, art('d-sig', null), h('p', {}, L[12]))));
    }
    default:
      return h('article', { class: 'sp' }, sr(src.heading), h('div', { class: 'sp-body' }, ...L.map((t) => h('p', {}, t))));
  }
}

// ---------- Log ----------
function renderLog() {
  const root = $('#view-log');
  const opened = sortedOpened();
  const T = DATA.log;
  if (!S.logCur || !opened.includes(S.logCur)) S.logCur = opened[0] || null;

  const head = h('div', { class: 'card top st-log' }, h('h2', {}, T.heading),
    opened.length ? null : h('p', { class: 'hint' }, T.empty));

  let logPart = null;
  if (opened.length) {
    const nav = h('div', { class: 'log-nav', role: 'group', 'aria-label': 'Opened sources' },
      ...opened.map((id) => h('button', { type: 'button', class: 'pick', 'aria-current': String(id === S.logCur), 'aria-label': `${id} ${srcOf(id).site}`, onclick: () => { S.logCur = id; renderLog(); } }, id)));
    const rows = h('div', { class: 'log-rows' }, ...opened.map((id) => logRow(id, T)));
    logPart = h('div', { class: 'log-wrap' }, nav, rows);
  }

  const trust = h('div', { class: 'card' }, h('h2', {}, DATA.trust.heading),
    h('div', { class: 'trust' }, ...OPT.map((o) => trustRow(o, opened))));
  root.replaceChildren(...[head, logPart, trust].filter(Boolean));
}

function logRow(id, T) {
  const src = srcOf(id);
  const path = (f) => `log.${id}.${f}`;
  const pub = h('input', { type: 'text', id: `log-${id}-publisher`, maxlength: '120', autocomplete: 'off' });
  const date = h('input', { type: 'text', id: `log-${id}-date`, maxlength: '60', autocomplete: 'off' });
  const type = selectEl(`log-${id}-type`, T.types.map((v) => ({ value: v, label: v })), T.unset);
  const status = selectEl(`log-${id}-status`, T.statuses.map((v) => ({ value: v, label: v })), T.unset);
  const decision = selectEl(`log-${id}-decision`, T.decisions.map((v) => ({ value: v, label: v })), T.unset);
  bindText(pub, path('publisher'));
  bindText(date, path('date'));
  bindSelect(type, path('type'));
  bindSelect(status, path('status'));
  bindSelect(decision, path('decision'));
  return h('section', { class: 'card log-row' + (id === S.logCur ? ' cur' : ''), 'data-src': id, 'aria-label': `${id} ${src.title}` },
    h('h3', {}, `${id}: ${src.title}`),
    h('div', { class: 'grid' },
      field(T.fields.publisher, pub),
      h('div', { class: 'field fill' }, h('label', { for: date.id }, T.fields.date), h('div', { class: 'fill-row' }, date, chipFor(date, T.noDate, T.noDate))),
      field(T.fields.type, type),
      field(T.fields.status, status),
      field(T.fields.decision, decision)));
}

function trustRow(o, opened) {
  const base = `trust-${o.key}`;
  const sel = selectEl(`${base}-source`, opened.map((id) => ({ value: id, label: `${id} ${srcOf(id).site}` })), opened.length ? DATA.log.unset : DATA.trust.noSources);
  const reason = h('textarea', { id: `${base}-reason`, rows: '3' });
  const cnt = counter();
  bindSelect(sel, `trust.${o.key}.source`);
  bindText(reason, `trust.${o.key}.reason`, DATA.trust.reasonLimit, cnt);
  const icon = { flight: 'i-plane', coach: 'i-coach', car: 'i-car' }[o.key];
  return h('div', { class: 'trow' },
    h('div', { class: 'head' }, art(icon, 'ico'), h('h3', {}, o.label)),
    field(DATA.trust.sourceLabel, sel),
    h('div', { class: 'field' }, h('label', { for: reason.id }, DATA.trust.reasonLabel), reason, cnt));
}

// ---------- Compare ----------
function renderCompare() {
  const root = $('#view-compare');
  const opened = sortedOpened();
  const nav = h('div', { class: 'optnav card', role: 'group', 'aria-label': 'Options' },
    ...OPT.map((o) => h('button', { type: 'button', class: 'pick', onclick: () => { const t = $(`#opt-${o.key}`); t.scrollIntoView({ block: 'start' }); t.focus({ preventScroll: true }); } }, o.label)));
  const cards = OPT.map((o) => {
    const icon = { flight: 'i-plane', coach: 'i-coach', car: 'i-car' }[o.key];
    return h('section', { class: 'opt', id: `opt-${o.key}`, tabindex: '-1', 'aria-label': o.label },
      h('div', { class: 'head' }, art(icon, 'ico'), h('h3', {}, o.label)),
      ...CELL.map((c) => {
        const id = `cmp-${o.key}-${c.key}`;
        const path = `compare.${o.key}.${c.key}`;
        let ctl;
        if (c.key === 'source') {
          ctl = selectEl(id, [...opened.map((sid) => ({ value: sid, label: `${sid} ${srcOf(sid).site}` })), { value: DATA.compare.notFound, label: DATA.compare.notFound }], DATA.log.unset);
          bindSelect(ctl, path);
        } else {
          ctl = h('input', { type: 'text', id, maxlength: String(DATA.compare.cellMax), autocomplete: 'off', class: ['price', 'total', 'arrival'].includes(c.key) ? 'big' : null });
          bindText(ctl, path);
        }
        return h('div', { class: 'cell' }, h('label', { for: id }, c.label), h('div', { class: 'fill-row' }, ctl, chipFor(ctl, DATA.compare.notFound, DATA.compare.notFound)));
      }));
  });
  root.replaceChildren(
    h('div', { class: 'card top st-compare' }, h('h2', {}, DATA.compare.heading)),
    nav, h('div', { class: 'opts' }, ...cards));
}

// ---------- Summary ----------
function renderSummary() {
  const root = $('#view-summary');
  const M = DATA.summary;
  const mkArea = (key, spec) => {
    const ta = h('textarea', { id: `sum-${key}`, rows: key === 'recommendation' ? '6' : '3' });
    const cnt = counter();
    bindText(ta, `summary.${key}`, spec.limit, cnt);
    return h('div', { class: 'field' }, h('label', { for: ta.id }, spec.label), ta, cnt);
  };
  const header = h('div', { class: 'sumhead' },
    art('logo-bhf', 'logo on-light'),
    h('p', { class: 'for' }, M.header),
    h('p', {}, h('b', {}, M.toLabel + ': '), M.toName),
    h('p', {}, h('b', {}, M.fromLabel + ': '), S.name));
  const left = h('div', { class: 'card top st-summary' }, header, mkArea('recommendation', M.recommendation), mkArea('risk', M.risk), mkArea('openItems', M.openItems));
  const nextFields = M.next.map((f) => {
    const input = h('input', { type: 'text', id: `sum-${f.key}`, maxlength: String(M.nextMax), autocomplete: 'off' });
    bindText(input, `summary.${f.key}`);
    return field(f.label, input);
  });
  const right = h('div', { class: 'card' }, h('h2', {}, M.nextLabel), h('div', { class: 'next' }, ...nextFields));
  root.replaceChildren(h('div', { class: 'summary-wrap' }, h('div', { class: 'sum-grid' }, left, right)));
}

// ---------- dialogs ----------
function closeDialogs() { $$('dialog').forEach((d) => { if (d.open) d.close(); }); }

function openLogout() {
  const body = $('#dlg-logout-body');
  const err = h('p', { class: 'err', role: 'alert' });
  if (S.phase === 'request') {
    body.replaceChildren(
      h('h2', { id: 'dlg-logout-title' }, 'Log out?'),
      h('p', {}, 'You have not started a shift, so no attempt is used.'),
      h('div', { class: 'acts' },
        h('button', { type: 'button', class: 'btn btn-line', onclick: closeDialogs }, 'Cancel'),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { closeDialogs(); leave(false); } }, 'Log out')));
    $('#dlg-logout').showModal();
    return;
  }
  const p = progress(S.answers);
  const done = isComplete(S.answers);
  const keep = h('button', { type: 'button', class: 'btn btn-line', onclick: closeDialogs }, 'Keep working');
  const go = h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-logout-go', onclick: () => doSubmit(err, [go, keep]) }, done ? 'Submit and log out' : 'Log out');
  body.replaceChildren(
    h('h2', { id: 'dlg-logout-title' }, done ? 'Submit and log out?' : 'Log out now?'),
    h('p', {}, 'Your work so far:'),
    h('ul', {},
      h('li', {}, `Sources logged in full: ${p.logged} of ${SRC.length}`),
      h('li', {}, `Sources relied on, with a reason: ${p.trust} of ${OPT.length}`),
      h('li', {}, `Compare cells filled: ${p.cells} of ${OPT.length * CELL.length}`),
      h('li', {}, `Summary fields filled: ${p.sum} of ${SUMF.length}`)),
    h('p', { class: 'note' }, 'This attempt is used when you log out. Closing the page or logging in on another device does not submit it. Your work stays saved and the attempt stays open.'),
    err, h('div', { class: 'acts' }, keep, go));
  $('#dlg-logout').showModal();
}

function openReset() {
  if (S.resetUsed) return;
  const body = $('#dlg-reset-body');
  const err = h('p', { class: 'err', role: 'alert' });
  const no = h('button', { type: 'button', class: 'btn btn-line', onclick: closeDialogs }, 'Cancel');
  const yes = h('button', { type: 'button', class: 'btn btn-primary', id: 'btn-reset-go', onclick: () => doReset(err, [yes, no]) }, 'Reset');
  body.replaceChildren(
    h('h2', { id: 'dlg-reset-title' }, 'Reset this shift?'),
    h('p', {}, 'Reset clears all your work and restarts the shift. It uses no attempt. You can reset once in each attempt.'),
    err, h('div', { class: 'acts' }, no, yes));
  $('#dlg-reset').showModal();
}

// ---------- phone keyboard: the dock steps aside while a text field has focus ----------
const isTextField = (el) => el && ((el.tagName === 'INPUT' && /^(text|email)$/.test(el.type)) || el.tagName === 'TEXTAREA');
document.addEventListener('focusin', (e) => {
  if (!phoneMQ.matches || !isTextField(e.target)) return;
  shell.classList.add('typing');
  setTimeout(() => { if (document.activeElement === e.target) e.target.scrollIntoView({ block: 'center' }); }, 300);
});
document.addEventListener('focusout', (e) => {
  if (isTextField(e.relatedTarget)) return;
  shell.classList.remove('typing');
});

// ---------- start up ----------
function restore() {
  let s;
  try { s = JSON.parse(store.get('wk12.session')); } catch { s = null; }
  if (!s || !s.token) return false;
  const p = tokenPayload(s.token);
  if (!p || p.e < Date.now() / 1000) { dropSession(); return false; }
  Object.assign(S, { token: s.token, learnerId: s.learnerId, name: s.name, attemptsUsed: s.attemptsUsed, max: s.max, phase: s.phase, n: s.n, resetUsed: !!s.resetUsed, view: s.view || 'sources' });
  if (s.phase === 'shift') {
    const c = readCopy();
    if (!c || c.learnerId !== s.learnerId || c.n !== s.n) { dropSession(); S.token = null; S.phase = 'login'; return false; }
    S.answers = normalize(c.answers);
    S.rev = c.base || 0;
    S.dirty = !!c.dirty;
  } else if (s.phase !== 'request') { dropSession(); S.token = null; S.phase = 'login'; return false; }
  return true;
}

mountArt();
buildNav();
renderLogin();
// The status pill also shows in the phone request bar.
const s2 = h('span', { class: 'status', id: 'status2', 'data-state': 'saved', role: 'status', 'aria-live': 'polite' }, 'Saved');
$('#reqbar').append(s2);
restore();
render(false);
if (S.phase === 'shift' && S.dirty) flush();
