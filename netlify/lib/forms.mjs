import { logFail } from './http.mjs';

// Must match the hidden form in public/index.html. A test compares the two.
export const FORM_NAME = 'week12';
export const FORM_FIELDS = ['name', 'email', 'attempt', 'submitted_at'];

async function postOnce(origin, fields) {
  const body = new URLSearchParams({ 'form-name': FORM_NAME });
  for (const f of FORM_FIELDS) body.set(f, String(fields[f] ?? ''));
  const res = await fetch(new URL('/', origin), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    redirect: 'manual'
  });
  return res.status;
}

// One try, and one retry if it fails. Returns 'ok' or 'failed'. Never throws.
export async function postToForms(origin, fields) {
  for (let i = 0; i < 2; i++) {
    try {
      const status = await postOnce(origin, fields);
      if (status >= 200 && status < 400) return 'ok';
      logFail('submit', 'forms', 'post refused', status);
    } catch (e) {
      logFail('submit', 'forms', 'post error');
    }
  }
  return 'failed';
}
