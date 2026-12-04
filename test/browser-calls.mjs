import { chromium, ok, eq, results, newPage, login, startShift, go, fullShift, fillSummary } from './browser-lib.mjs';
import { startDevServer } from './dev-server.mjs';

const srv = await startDevServer();
const browser = await chromium.launch();
// Leaving the page sends the waiting save at once, so tests do not sit through the 4 and 15 second waits.
const settle = async (page) => {
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(() => document.querySelector('#status').dataset.state === 'saved', null, { timeout: 8000 });
};


// Close the tab while offline, come back online, and open the site with no saved sign in but the unsent copy still on the device.
async function returnLater(h, base) {
  await h.page.close();
  await h.ctx.setOffline(false);
  const page = await h.ctx.newPage();
  await page.goto(base + '/fonts/OFL.txt');
  await page.evaluate(() => localStorage.removeItem('wk12.session'));
  return page;
}

// Idle shift: no requests of any kind for 25 seconds.
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Idle Person', 'idle@example.com');
  await startShift(page);
  await page.waitForLoadState('networkidle');
  const seen = [];
  page.on('request', (r) => seen.push(r.url()));
  await page.waitForTimeout(25000);
  eq(seen.length, 0, `idle shift: no requests in 25 s${seen.length ? ' ' + seen.join(',') : ''}`);
  await h.ctx.close();
}

// Calls per attempt for a full shift, typed at a normal pace on a phone.
{
  const h = await newPage(browser, 'phone');
  const { page } = h;
  const start = srv.log.apiCalls.length;
  await login(page, srv.base, 'Counter Person', 'counter@example.com');
  await startShift(page);
  await fullShift(page, 'phone');
  await settle(page);
  await page.click('#btn-logout');
  await page.click('#btn-logout-go');
  await page.waitForSelector('#screen-end:not([hidden])');
  const calls = srv.log.apiCalls.slice(start);
  const by = {};
  for (const c of calls) by[c] = (by[c] || 0) + 1;
  console.log('calls for one full attempt:', JSON.stringify(by), 'total', calls.length);
  ok(calls.length <= 80, `one attempt makes ${calls.length} calls`);
  eq(by.login, 1, 'one login call');
  eq(by.start, 1, 'one start call');
  eq(by.submit, 1, 'one submit call');
  await h.ctx.close();
}

// Typing in bursts sends one save per pause, never one per key.
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Burst Person', 'burst@example.com');
  await startShift(page);
  await go(page, 'laptop', 'summary');
  const before = srv.log.apiCalls.filter((c) => c === 'save').length;
  await page.locator('#sum-recommendation').pressSequentially('Coach is the best option for the four travellers.', { delay: 40 });
  await settle(page);
  const saves = srv.log.apiCalls.filter((c) => c === 'save').length - before;
  ok(saves >= 1 && saves <= 2, `typing 50 characters sends ${saves} save call(s)`);
  await h.ctx.close();
}

// Nonstop editing is held to one save every 15 seconds. A fake clock runs two virtual minutes of an edit every 4.1 seconds.
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await page.clock.install({ time: new Date() });
  await login(page, srv.base, 'Gap Person', 'gap@example.com');
  await startShift(page);
  await go(page, 'laptop', 'summary');
  const before = srv.log.apiCalls.filter((c) => c === 'save').length;
  for (let i = 0; i < 30; i++) {
    await page.fill('#sum-risk', 'edit ' + i);
    await page.clock.runFor(4100);
    await page.waitForTimeout(40);
  }
  const saves = srv.log.apiCalls.filter((c) => c === 'save').length - before;
  ok(saves >= 6 && saves <= 9, `nonstop editing for 123 s sends ${saves} saves, at most one in 15 s`);
  await h.ctx.close();
}

// A device with unsent changes logs in after another device saved newer work: its copy is dropped with a notice.
{
  const a = await newPage(browser, 'laptop');
  await login(a.page, srv.base, 'Copy Person', 'copy@example.com');
  await startShift(a.page);
  await go(a.page, 'laptop', 'summary');
  await a.page.fill('#sum-risk', 'Saved first.');
  await settle(a.page);
  await a.ctx.setOffline(true);
  await a.page.fill('#sum-risk', 'Unsent on A.');
  await a.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await a.page.waitForFunction(() => document.querySelector('#status').dataset.state === 'waiting', null, { timeout: 8000 });
  // device B saves newer work
  const b = await newPage(browser, 'phone');
  await login(b.page, srv.base, 'Copy Person', 'copy@example.com');
  await b.page.waitForSelector('#screen-shift:not([hidden])');
  await go(b.page, 'phone', 'summary');
  await b.page.fill('#sum-risk', 'Newer from B.');
  await settle(b.page);
  // A closes the tab and later logs in again with the unsent copy still on the device
  a.page = await returnLater(a, srv.base);
  await login(a.page, srv.base, 'Copy Person', 'copy@example.com');
  await a.page.waitForSelector('#screen-shift:not([hidden])');
  await go(a.page, 'laptop', 'summary');
  eq(await a.page.inputValue('#sum-risk'), 'Newer from B.', 'copy rule: newer server work wins');
  const note = await a.page.locator('#banner, .notice, [role=status]').allInnerTexts();
  ok(note.join(' ').includes('unsent changes on this device were dropped'), 'copy rule: notice tells the learner');
  await a.ctx.close(); await b.ctx.close();
}

// A copy that matches the server revision is sent.
{
  const a = await newPage(browser, 'laptop');
  await login(a.page, srv.base, 'Copy Match', 'copymatch@example.com');
  await startShift(a.page);
  await go(a.page, 'laptop', 'summary');
  await a.ctx.setOffline(true);
  await a.page.fill('#sum-risk', 'Unsent, nobody else saved.');
  await a.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await a.page.waitForFunction(() => document.querySelector('#status').dataset.state === 'waiting', null, { timeout: 8000 });
  a.page = await returnLater(a, srv.base);
  await login(a.page, srv.base, 'Copy Match', 'copymatch@example.com');
  await a.page.waitForSelector('#screen-shift:not([hidden])');
  await go(a.page, 'laptop', 'summary');
  eq(await a.page.inputValue('#sum-risk'), 'Unsent, nobody else saved.', 'copy rule: matching copy is restored');
  await settle(a.page);
  await a.ctx.close();
}

// A bad token stops sending.
{
  const h = await newPage(browser, 'laptop');
  const { page } = h;
  await login(page, srv.base, 'Bad Token', 'badtoken@example.com');
  await startShift(page);
  await go(page, 'laptop', 'summary');
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('wk12.session'));
    s.token = s.token.slice(0, -4) + 'AAAA';
    localStorage.setItem('wk12.session', JSON.stringify(s));
  });
  await page.reload();
  await page.waitForSelector('#screen-shift:not([hidden])');
  await go(page, 'laptop', 'summary');
  await page.fill('#sum-risk', 'Will not save.');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForSelector('#banner:not([hidden])', { timeout: 8000 });
  ok((await page.locator('#banner').innerText()).includes('session has ended'), 'bad token: banner says the session ended');
  const n = srv.log.apiCalls.length;
  await page.waitForTimeout(3000);
  eq(srv.log.apiCalls.length, n, 'bad token: nothing more is sent');
  await h.ctx.close();
}

await browser.close();
await srv.close();
const r = results();
console.log(`\n${r.pass} passed, ${r.fail} failed`);
process.exit(r.fail ? 1 : 0);
