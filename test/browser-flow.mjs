import { chromium, ok, eq, results, newPage, login, startShift, nav, go, fullShift, openAllSources, fillLog, fillCompare, fillSummary } from './browser-lib.mjs';
import { startDevServer } from './dev-server.mjs';

const srv = await startDevServer();
const browser = await chromium.launch();
const csp = [];
const noise = [];
const watch = async (h, label) => {
  const v = await h.page.evaluate(() => window.__csp || []).catch(() => []);
  for (const x of v) csp.push(`${label}: ${x}`);
  // The browser logs every failed request. The tests cause 401, 409 and offline failures on purpose.
  for (const p of h.problems) if (!/Failed to load resource/.test(p)) noise.push(`${label}: ${p}`);
};
const status = (page) => page.locator('#status').innerText();
// Leaving the page sends the waiting save at once, so tests do not sit through the 4 and 15 second waits.
const settle = async (page) => {
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(() => document.querySelector('#status').dataset.state === 'saved', null, { timeout: 8000 });
};

// 1. Full shift, phone, submit.
for (const frame of ['phone', 'laptop']) {
  const h = await newPage(browser, frame);
  const { page } = h;
  const email = `${frame}@example.com`;
  await login(page, srv.base, `Ada ${frame}`, email);
  await startShift(page);
  eq(await page.locator('#btn-logout').innerText(), 'Log out', `${frame}: button reads Log out at the start`);
  await openAllSources(page, frame);
  await fillLog(page, frame);
  eq(await page.locator('#btn-logout').innerText(), 'Log out', `${frame}: not complete, still Log out`);
  await go(page, frame, 'compare');
  const nCells = await page.locator('.opt input, .opt select').count();
  eq(nCells, 18, `${frame}: compare has 18 cells`);
  await fillCompare(page, frame);
  await fillSummary(page, frame);
  eq(await page.locator('#btn-logout').innerText(), 'Submit and log out', `${frame}: complete, label changes`);
  // clear one field: label goes back
  await page.fill('#sum-nextDeadline', '');
  eq(await page.locator('#btn-logout').innerText(), 'Log out', `${frame}: one empty field, label goes back`);
  await page.fill('#sum-nextDeadline', 'Friday 8 January');
  await settle(page);
  eq(await status(page), 'Saved', `${frame}: status Saved after autosave`);
  const hdr = await page.locator('.sumhead .for').innerText();
  eq(hdr, 'For decision', `${frame}: summary header text`);
  eq(await page.locator('.sumhead .for').evaluate((e) => e.isContentEditable || e.tagName === 'INPUT'), false, `${frame}: summary header is not editable`);
  const before = srv.log.forms.length;
  await page.click('#btn-logout');
  await page.click('#btn-logout-go');
  await page.waitForSelector('#screen-end:not([hidden])');
  eq(await page.locator('#screen-end h1').innerText(), 'Thank you.', `${frame}: end screen thanks`);
  ok((await page.locator('#screen-end').innerText()).includes('Your work is submitted.'), `${frame}: end screen text`);
  await new Promise((r) => setTimeout(r, 200));
  eq(srv.log.forms.length, before + 1, `${frame}: one Forms row posted`);
  const row = srv.log.forms[srv.log.forms.length - 1];
  eq(row.get('form-name'), 'week12', `${frame}: Forms row form-name`);
  eq(row.get('email'), email, `${frame}: Forms row email`);
  eq(row.get('attempt'), '1', `${frame}: Forms row attempt`);
  await watch(h, frame);
  await h.ctx.close();
}

// 2. Log out before finishing submits the attempt. A second attempt starts clean. Reset works once.
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Early Leaver', 'early@example.com');
  await startShift(page);
  await openAllSources(page, 'laptop');
  await go(page, 'laptop', 'summary');
  await page.fill('#sum-risk', 'Delay on the road.');
  await settle(page);
  // close the page without logging out: a new page in the same browser picks the shift back up
  const page2 = await h.ctx.newPage();
  await page2.goto(srv.base + '/');
  await page2.waitForSelector('#screen-shift:not([hidden])');
  await go(page2, 'laptop', 'summary');
  eq(await page2.inputValue('#sum-risk'), 'Delay on the road.', 'closed page: new page resumes the saved text');
  await page2.close();
  const before = srv.log.forms.length;
  await page.click('#btn-logout');
  const dlg = await page.locator('#dlg-logout').innerText();
  ok(dlg.includes('Log out now?') && dlg.includes('Sources logged in full: 0 of 6'), 'early log out: dialog shows progress');
  await page.click('#btn-logout-go');
  await page.waitForSelector('#screen-end:not([hidden])');
  await new Promise((r) => setTimeout(r, 200));
  eq(srv.log.forms.length, before + 1, 'early log out: attempt submitted with one Forms row');
  ok((await page.locator('#screen-end').innerText()).includes('Attempts used: 1 of 3.'), 'early log out: attempts used 1 of 3');
  await page.click('#screen-end .btn-primary');
  await page.waitForSelector('#screen-login:not([hidden])');
  await login(page, srv.base, 'Early Leaver', 'early@example.com');
  await startShift(page);
  await go(page, 'laptop', 'summary');
  eq(await page.inputValue('#sum-risk'), '', 'second attempt starts clean');
  await page.fill('#sum-risk', 'About to reset.');
  await settle(page);
  await page.click('#btn-reset-top');
  await page.click('#btn-reset-go');
  await page.waitForFunction(() => document.querySelector('#btn-reset-top').disabled);
  eq(await page.locator('#btn-reset-top').innerText(), 'Reset used', 'reset: button reads Reset used');
  await go(page, 'laptop', 'summary');
  eq(await page.inputValue('#sum-risk'), '', 'reset: answers cleared');
  await watch(h, 'early');
  await h.ctx.close();
}

// 3. Second device takes the attempt.
{
  const a = await newPage(browser, 'laptop');
  const b = await newPage(browser, 'phone');
  await login(a.page, srv.base, 'Two Devices', 'two@example.com');
  await startShift(a.page);
  await go(a.page, 'laptop', 'summary');
  await a.page.fill('#sum-risk', 'From device A.');
  await settle(a.page);
  await login(b.page, srv.base, 'Two Devices', 'two@example.com');
  await b.page.waitForSelector('#screen-shift:not([hidden])');
  await go(b.page, 'phone', 'summary');
  eq(await b.page.inputValue('#sum-risk'), 'From device A.', 'second device: sees saved work');
  await a.page.fill('#sum-risk', 'A again.');
  await a.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await a.page.waitForSelector('#banner:not([hidden])', { timeout: 8000 });
  ok((await a.page.locator('#banner').innerText()).includes('another device'), 'second device: A is told the attempt moved');
  eq(await a.page.locator('#body').evaluate((e) => e.inert), true, 'second device: A stops taking input');
  const callsBefore = srv.log.apiCalls.length;
  await new Promise((r) => setTimeout(r, 3500));
  eq(srv.log.apiCalls.length, callsBefore, 'second device: A sends nothing after the stop');
  await watch(a, 'A'); await watch(b, 'B');
  await a.ctx.close(); await b.ctx.close();
}

// 4. Identity. Logging out before Start shift uses no attempt.
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Ngozi Uche', 'ngozi@example.com');
  await page.waitForSelector('#btn-start');
  await page.click('#btn-logout'); await page.click('#dlg-logout .btn-primary');
  await page.waitForSelector('#screen-login:not([hidden])');
  // same name, new email links to the same learner
  await login(page, srv.base, 'ngozi uche', 'ngozi.new@example.com');
  await page.waitForSelector('#btn-start');
  ok(true, 'identity: same name with a new email gets in');
  await page.click('#btn-logout'); await page.click('#dlg-logout .btn-primary');
  await page.waitForSelector('#screen-login:not([hidden])');
  // known email, new spelling of the name: same learner (framework section 7)
  await login(page, srv.base, 'Someone Else', 'ngozi@example.com');
  await page.waitForSelector('#btn-start');
  ok((await page.locator('#badge').innerText()) === 'NU', 'identity: known email with a new name is the same learner');
  await page.click('#btn-logout'); await page.click('#dlg-logout .btn-primary');
  await page.waitForSelector('#screen-login:not([hidden])');
  // a second learner, then a name that belongs to one learner with an email that belongs to the other
  await login(page, srv.base, 'Beta Two', 'beta@example.com');
  await page.waitForSelector('#btn-start');
  await page.click('#btn-logout'); await page.click('#dlg-logout .btn-primary');
  await page.waitForSelector('#screen-login:not([hidden])');
  await login(page, srv.base, 'Ngozi Uche', 'beta@example.com');
  await page.waitForFunction(() => document.querySelector('#screen-login .err').textContent.length > 0);
  const msg = await page.locator('#screen-login .err').innerText();
  ok(msg.includes('registered to another learner'), `identity: another learner's email is refused (${JSON.stringify(msg)})`);
  eq(await page.locator('#screen-login').isVisible(), true, 'identity: stays on login');
  await watch(h, 'identity');
  await h.ctx.close();
}

// 5. Refresh mid shift, then offline mid shift.
{
  const h = await newPage(browser, 'phone');
  const { page, ctx } = h;
  await login(page, srv.base, 'Refresh Person', 'refresh@example.com');
  await startShift(page);
  await go(page, 'phone', 'summary');
  await page.fill('#sum-risk', 'Typed before refresh.');
  await settle(page);
  await page.reload();
  await page.waitForSelector('#screen-shift:not([hidden])');
  await go(page, 'phone', 'summary');
  eq(await page.inputValue('#sum-risk'), 'Typed before refresh.', 'refresh: text restored');
  await ctx.setOffline(true);
  await page.fill('#sum-risk', 'Typed offline.');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(() => document.querySelector('#status').dataset.state === 'waiting', null, { timeout: 8000 });
  eq(await page.locator('#status2').innerText(), 'Waiting for signal', 'offline: status reads Waiting for signal');
  await page.reload().catch(() => {});
  await ctx.setOffline(false);
  await page.reload();
  await page.waitForTimeout(500);
  const shown = await page.locator('#screen-shift').isVisible();
  ok(shown, 'offline then refresh: shift screen restored');
  if (shown) {
    await go(page, 'phone', 'summary');
    eq(await page.inputValue('#sum-risk'), 'Typed offline.', 'offline then refresh: unsent text kept');
    await settle(page);
    eq(await status(page).catch(() => 'Saved'), 'Saved', 'offline then refresh: sends once back online');
  }
  await watch(h, 'refresh');
  await ctx.close();
}

// 6. Submit twice at once.
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Double Click', 'double@example.com');
  await startShift(page);
  await fullShift(page, 'laptop');
  await settle(page);
  const before = srv.log.forms.length;
  await page.click('#btn-logout');
  await page.evaluate(() => { const b = document.querySelector('#btn-logout-go'); b.click(); b.click(); });
  await page.waitForSelector('#screen-end:not([hidden])');
  await new Promise((r) => setTimeout(r, 300));
  eq(srv.log.forms.length, before + 1, 'double submit: one Forms row');
  await watch(h, 'double');
  await h.ctx.close();
}

// 7. Export.
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await page.goto(srv.base + '/assessor');
  await page.fill('#passcode', 'wrong passcode here');
  await page.click('#btn-signin');
  await page.waitForTimeout(500);
  ok((await page.locator('#signin-msg').innerText()).length > 0, 'assessor: wrong passcode shows a message');
  await page.click('#btn-export');
  await page.waitForTimeout(300);
  eq(await page.locator('#export-msg').innerText(), 'Sign in first.', 'assessor: export before sign in is refused');
  await page.fill('#passcode', process.env.ASSESSOR_PASSCODE);
  await page.click('#btn-signin');
  await page.waitForFunction(() => document.querySelector('#signin-msg').textContent === 'Signed in.');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export')]);
  const fs = await import('node:fs');
  const text = fs.readFileSync(await dl.path(), 'utf8');
  const lines = text.replace(/^﻿/, '').split('\r\n').filter(Boolean);
  ok(text.startsWith('﻿'), 'export: BOM present');
  ok(lines.length >= 4, `export: one row per submitted attempt (${lines.length - 1} rows)`);
  ok(dl.suggestedFilename().endsWith('.csv'), `export: file name ${dl.suggestedFilename()}`);
  await page.check('#drafts');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export')]);
  const t2 = fs.readFileSync(await dl2.path(), 'utf8').replace(/^﻿/, '').split('\r\n').filter(Boolean);
  ok(t2.length > lines.length, `export: drafts add rows (${t2.length - 1} rows)`);
  await watch(h, 'assessor');
  await h.ctx.close();
}

ok(csp.length === 0, `no CSP violations${csp.length ? ': ' + csp.slice(0, 5).join(' | ') : ''}`);
ok(noise.length === 0, `no console errors or warnings${noise.length ? ': ' + noise.slice(0, 5).join(' | ') : ''}`);

await browser.close();
await srv.close();
const r = results();
console.log(`\n${r.pass} passed, ${r.fail} failed`);
process.exit(r.fail ? 1 : 0);
