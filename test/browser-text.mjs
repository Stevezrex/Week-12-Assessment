// Leftover text audit. Reads everything a learner can reach and fails on build commentary:
// simulation or fiction notices, timing advice, teaching hints, answer language, assessor words,
// dashes, hyphens and spelling that break the build rules.
import { chromium, ok, eq, results, newPage, login, startShift, go, openAllSources, fillLog, fillCompare, fillSummary } from './browser-lib.mjs';
import { startDevServer } from './dev-server.mjs';
import { DATA } from '../public/data.js';
import fs from 'node:fs';

const BANNED = [
  ['simulation notice', /simulat|exercise|fictional|fictitious|invented|illustration|pretend|role.?play|\bdemo\b|mock|scenario|training|practi[sc]e/i],
  ['timing advice', /spend\b[^.]{0,40}\bminutes?|\bno more than\b|finish sooner|take your time|built to take|\b\d+ minutes (to|for) (finish|complete|do)\b|\bbudgeted\b/i],
  ['pack wording', /\bthe pack\b|\bpack\b/i],
  ['quiz or answer language', /\bquiz\b|\bquestions?\b|\banswers?\b|\bhints?\b|\btips?\b|\bguide\b|\bcorrect\b|\bincorrect\b|\bright answer\b/i],
  ['marking words', /\brubric\b|\bmarker\b|\bmarked\b|\bmarks?\b|\bscore\b|\bgrade\b|\bassessor\b|\bassessment\b/i],
  ['course labels', /\bweek\s*(12|twelve)\b|\bslide\b|\blive session\b|\blearner\b|\bstudent\b|\btrainee\b/i],
  ['build commentary', /no sender|unknown sender|not a real|for illustration|sample data|placeholder|lorem|todo|tbd/i],
  ['instructing the learner how to think', /you should|make sure|remember to|try to|don.?t forget|be sure to|the key is|look for|watch out/i],
  ['dash', /[–—]/],
  ['hyphen between letters or digits', /[A-Za-z0-9]-[A-Za-z0-9]/],
  ['spelling', /\b(program(me)|organis\w*|analys(e|ed|es)\b|colourize|recognis\w*|summaris\w*|prioritis\w*)/i]
];

function audit(label, text) {
  const hits = [];
  for (const [name, re] of BANNED) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    for (const m of text.matchAll(g)) {
      const i = m.index;
      hits.push(`${name}: "${m[0]}" in ...${text.slice(Math.max(0, i - 40), i + 60).replace(/\s+/g, ' ')}...`);
    }
  }
  ok(hits.length === 0, `${label}: no leftover text${hits.length ? '\n   ' + [...new Set(hits)].slice(0, 12).join('\n   ') : ''}`);
}

// Everything in the page: all text (open or closed dialogs), attributes a person can hear or see, option labels, the tab title.
const grab = (page) => page.evaluate(() => {
  const out = [document.title, document.body.textContent];
  for (const el of document.querySelectorAll('[aria-label],[placeholder],[title],[alt],[aria-description]')) {
    for (const a of ['aria-label', 'placeholder', 'title', 'alt', 'aria-description']) { const v = el.getAttribute(a); if (v) out.push(v); }
  }
  for (const o of document.querySelectorAll('option')) out.push(o.textContent);
  return out.join('\n');
});

const srv = await startDevServer();
const browser = await chromium.launch();

// ---- static scan: every phrase written in the learner facing files
{
  const strings = [];
  for (const f of ['public/app.js', 'public/data.js']) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
      const s = (m[1] ?? m[2]).replace(/\\'/g, "'");
      // phrases only: a space, a letter, and not a selector, class list or URL
      if (/[A-Za-z]{2,} [A-Za-z]/.test(s) && !/^[.#\[]|^\/|^https?:|^data:|\bclass\b|^[a-z0-9 _:.-]+$/.test(s)) strings.push(s);
    }
  }
  audit(`static strings (${strings.length})`, strings.join('\n'));
}

// ---- rendered pages, every screen and dialog, three frames
for (const frame of ['phone', 'tablet', 'laptop']) {
  const h = await newPage(browser, frame);
  const { page } = h;
  const seen = [];
  await page.goto(srv.base + '/');
  seen.push(['login', await grab(page)]);
  await login(page, srv.base, `Text Audit ${frame}`, `text-${frame}@example.com`);
  await page.waitForSelector('#btn-start');
  seen.push(['start', await grab(page)]);
  await startShift(page);
  if (frame === 'phone') { await page.click('#btn-reqbar'); seen.push(['request sheet', await grab(page)]); await page.click('#btn-req-close'); }
  seen.push(['sources, empty', await grab(page)]);
  await openAllSources(page, frame);
  for (const s of DATA.sources) {
    await page.click(`.result[data-id=${s.id}]`);
    await page.waitForSelector('.pagepane .sp');
    seen.push([`source ${s.id}`, await grab(page)]);
    if (frame === 'phone') await page.click('.back');
  }
  await go(page, frame, 'log'); seen.push(['log, empty', await grab(page)]);
  await fillLog(page, frame); seen.push(['log, filled', await grab(page)]);
  await fillCompare(page, frame); seen.push(['compare', await grab(page)]);
  await fillSummary(page, frame); seen.push(['summary', await grab(page)]);
  await page.click('#btn-logout'); seen.push(['log out dialog', await grab(page)]);
  await page.keyboard.press('Escape');
  await page.click(frame === 'phone' ? '#btn-reset-dock' : '#btn-reset-top'); seen.push(['reset dialog', await grab(page)]);
  await page.keyboard.press('Escape');
  await page.click('#btn-logout'); await page.click('#btn-logout-go');
  await page.waitForSelector('#screen-end:not([hidden])');
  seen.push(['end', await grab(page)]);
  for (const [name, text] of seen) audit(`${frame} ${name}`, text);
  eq(await page.title(), 'Bright Harvest Foods', `${frame}: tab title is the company name`);
  await h.ctx.close();
}

// ---- named leftovers that must be gone
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Gone Check', 'gone@example.com');
  await page.waitForSelector('#btn-start');
  const start = await grab(page);
  ok(/Attempt 1 of 3/.test(start), 'start: shows the attempt number');
  ok(!/Illustration only|invented|90 minutes|You can finish sooner|counts at Start/i.test(start), 'start: notice and timing lines are gone');
  await startShift(page);
  await openAllSources(page, 'laptop');
  await page.click('.result[data-id=S4]');
  await page.waitForSelector('.pagepane .sp');
  ok(!/No sender/i.test(await page.locator('.pagepane').innerText()), 'S4: no sender commentary on the forwarded message');
  await go(page, 'laptop', 'log');
  eq(await page.locator('.log-row .hint').count(), 0, 'log: no definitions under the lists');
  eq(await page.locator('.log-row .field').first().locator('label').first().innerText(), 'Publisher', 'log: first label is Publisher');
  const labels = await page.locator('.log-row').first().locator('label').allInnerTexts();
  eq(labels.join('|'), 'Publisher|Date shown|Source type|Status|Decision', 'log: labels read as record settings');
  await h.ctx.close();
}

await browser.close();
await srv.close();
const r = results();
console.log(`\n${r.pass} passed, ${r.fail} failed`);
process.exit(r.fail ? 1 : 0);
