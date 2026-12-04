import { createRequire } from 'node:module';
const require = createRequire('/usr/local/lib/node_modules_global/');
export const { chromium } = require('playwright');

export const FRAMES = {
  phone: { viewport: { width: 390, height: 844 }, opts: { hasTouch: true, isMobile: true, deviceScaleFactor: 1 } },
  tablet: { viewport: { width: 820, height: 1180 }, opts: { hasTouch: true, deviceScaleFactor: 1 } },
  laptop: { viewport: { width: 1366, height: 768 }, opts: {} }
};

let pass = 0, fail = 0;
export const results = () => ({ pass, fail });
export function ok(cond, msg) {
  if (cond) { pass++; console.log('PASS ', msg); } else { fail++; console.log('FAIL ', msg); }
}
export function eq(a, b, msg) { ok(a === b, `${msg}${a === b ? '' : ` (got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)})`}`); }

export async function newPage(browser, frame = 'laptop', extra = {}) {
  const f = FRAMES[frame];
  const ctx = extra.ctx || await browser.newContext({ viewport: f.viewport, ...f.opts });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  });
  return { ctx, page, problems, frame };
}

export async function login(page, base, name, email) {
  await page.goto(base + '/');
  await page.fill('#login-name', name);
  await page.fill('#login-email', email);
  await page.click('#screen-login button[type=submit]');
}

export async function startShift(page) {
  await page.waitForSelector('#btn-start');
  await page.click('#btn-start');
  await page.waitForSelector('#screen-shift:not([hidden])');
}

export const nav = (frame, view) => `${frame === 'phone' ? '#dock' : '#tabs'} .tab[data-view=${view}]`;
// The phone dock hides while a text field has focus, so a person taps elsewhere first.
export async function go(page, frame, view) {
  await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
  await page.click(nav(frame, view));
}

export async function openAllSources(page, frame) {
  for (const id of ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']) {
    await page.click(`.result[data-id=${id}]`);
    await page.waitForSelector('.pagepane .sp');
    if (frame === 'phone') await page.click('.back');
  }
}

const LOG = {
  S1: ['Kestrel Air', '3 January 2027', 'Primary', 'Confirmed', 'Use'],
  S2: ['RoadFare', 'No date shown', 'Tertiary', 'Open', 'Use with qualification'],
  S3: ['Sahel Coaches', '2 January 2027', 'Primary', 'Confirmed', 'Use'],
  S4: ['Unknown', 'No date shown', 'Cannot tell', 'Open', 'Exclude'],
  S5: ['Sahel Coaches', '1 March 2025', 'Primary', 'Open', 'Exclude'],
  S6: ['Ridgeway Chauffeur Services', '2 January 2027', 'Primary', 'Confirmed', 'Use']
};

export async function fillLog(page, frame, ids = Object.keys(LOG)) {
  await go(page, frame, 'log');
  for (const id of ids) {
    const pick = page.locator(`.log-nav .pick:has-text("${id} ")`);
    if (await pick.isVisible()) await pick.click();
    const [pub, date, type, status, decision] = LOG[id];
    await page.fill(`#log-${id}-publisher`, pub);
    await page.fill(`#log-${id}-date`, date);
    await page.selectOption(`#log-${id}-type`, type);
    await page.selectOption(`#log-${id}-status`, status);
    await page.selectOption(`#log-${id}-decision`, decision);
  }
  const src = { flight: 'S1', coach: 'S3', car: 'S6' };
  for (const k of Object.keys(src)) {
    await page.selectOption(`#trust-${k}-source`, src[k]);
    await page.fill(`#trust-${k}-reason`, 'The operator publishes its own fare.');
  }
}

export async function fillCompare(page, frame) {
  await go(page, frame, 'compare');
  const vals = {
    flight: ['₦148,000', '₦592,000', '₦8,000', '9:00 am', 'One bag free', 'S1'],
    coach: ['₦52,000', '₦208,000', '₦8,000', 'Not found', 'Not found', 'S3'],
    car: ['₦96,250', '₦385,000', 'None', 'Not found', 'Four bags', 'S6']
  };
  for (const [k, row] of Object.entries(vals)) {
    const keys = ['price', 'total', 'transfer', 'arrival', 'luggage', 'source'];
    for (let i = 0; i < 6; i++) {
      const sel = `#cmp-${k}-${keys[i]}`;
      if (keys[i] === 'source') await page.selectOption(sel, row[i]);
      else await page.fill(sel, row[i]);
    }
  }
}

export async function fillSummary(page, frame) {
  await go(page, frame, 'summary');
  await page.fill('#sum-recommendation', 'Coach. It costs ₦208,000 and fits the budget.');
  await page.fill('#sum-risk', 'Traffic can delay the coach.');
  await page.fill('#sum-openItems', 'Arrival time is not confirmed.');
  await page.fill('#sum-nextOwner', 'Mrs Eze');
  await page.fill('#sum-nextVerb', 'Approve');
  await page.fill('#sum-nextOutput', 'Booking for four seats');
  await page.fill('#sum-nextDeadline', 'Friday 8 January');
}

export async function fullShift(page, frame) {
  await openAllSources(page, frame);
  await fillLog(page, frame);
  await fillCompare(page, frame);
  await fillSummary(page, frame);
}
