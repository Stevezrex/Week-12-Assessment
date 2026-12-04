const $ = (s) => document.querySelector(s);

$('#signin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#signin-msg');
  const btn = $('#btn-signin');
  msg.textContent = '';
  btn.disabled = true;
  try {
    const res = await fetch('/api/assessor', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: $('#passcode').value })
    });
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (res.ok) { msg.textContent = 'Signed in.'; msg.classList.remove('err'); $('#passcode').value = ''; }
    else { msg.classList.add('err'); msg.textContent = (data && data.message) || 'Could not sign in.'; }
  } catch {
    msg.classList.add('err');
    msg.textContent = 'Could not reach the server.';
  }
  btn.disabled = false;
});

$('#btn-export').addEventListener('click', async () => {
  const msg = $('#export-msg');
  const btn = $('#btn-export');
  msg.textContent = '';
  btn.disabled = true;
  try {
    const res = await fetch('/api/export' + ($('#drafts').checked ? '?drafts=1' : ''), { credentials: 'same-origin' });
    if (res.status === 401) msg.textContent = 'Sign in first.';
    else if (!res.ok) msg.textContent = 'The export failed. Try again.';
    else {
      const blob = await res.blob();
      const name = (/filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '') || [])[1] || 'week12-export.csv';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  } catch {
    msg.textContent = 'Could not reach the server.';
  }
  btn.disabled = false;
});
