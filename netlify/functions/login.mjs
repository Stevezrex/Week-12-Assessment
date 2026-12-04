import { randomUUID } from 'node:crypto';
import { store, json, logFail, secret, readBody, TOKEN_SECONDS } from '../lib/http.mjs';
import { sign } from '../lib/session.mjs';
import { cleanName, cleanEmail, normName, sha } from '../lib/names.mjs';
import { mutateLearner, openAttempt, learnerKey } from '../lib/attempts.mjs';
import { MAX_ATTEMPTS } from '../lib/schema.mjs';

export const config = { path: '/api/login' };

const EMAIL_TAKEN = 'This email is registered to another learner. Use the name and email you first registered.';

async function pointer(key) {
  return store().get(key, { type: 'json', consistency: 'strong' });
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const sec = secret();
  if (!sec) { logFail('login', 'env', 'SESSION_SECRET missing or short'); return json(500, { error: 'server' }); }

  const body = await readBody(req, 2000);
  const name = cleanName(body && body.name);
  const email = cleanEmail(body && body.email);
  if (!name || !email) return json(400, { error: 'input', message: 'Enter your name and a valid email address.' });

  const nameKey = `name/${sha(normName(name))}`;
  const emailKey = `email/${sha(email)}`;
  const device = randomUUID();

  try {
    let id = null;
    for (let i = 0; i < 4 && !id; i++) {
      const [np, ep] = await Promise.all([pointer(nameKey), pointer(emailKey)]);
      if (np && ep) {
        if (np.id !== ep.id) return json(409, { error: 'email_other', message: EMAIL_TAKEN });
        id = np.id;
      } else if (np && !ep) {
        // Known name, new email: link the email to that learner.
        const w = await store().setJSON(emailKey, { id: np.id }, { onlyIfNew: true });
        if (w.modified) id = np.id;
      } else if (!np && ep) {
        // Known email, name spelled differently: same learner, first spelling kept.
        id = ep.id;
      } else {
        const newId = randomUUID();
        const rec = {
          v: 1, id: newId, name, firstEmail: email, emails: [email],
          created: new Date().toISOString(), device, attempts: []
        };
        const a = await store().setJSON(learnerKey(newId), rec, { onlyIfNew: true });
        if (!a.modified) continue;
        const b = await store().setJSON(nameKey, { id: newId }, { onlyIfNew: true });
        if (!b.modified) continue;
        const c = await store().setJSON(emailKey, { id: newId }, { onlyIfNew: true });
        if (!c.modified) { await store().delete(nameKey); continue; }
        id = newId;
      }
    }
    if (!id) { logFail('login', 'resolve', 'no learner after retries'); return json(503, { error: 'busy' }); }

    // The newest login takes the attempt.
    const out = await mutateLearner(id, (rec) => {
      rec.device = device;
      if (!rec.emails.includes(email)) rec.emails.push(email);
      const open = openAttempt(rec);
      if (open) open.device = device;
      return {
        write: true,
        result: {
          name: rec.name,
          attemptsUsed: rec.attempts.length,
          attempt: open ? { n: open.n, rev: open.rev, answers: open.answers, resetUsed: open.resetUsed } : null
        }
      };
    });
    if (out.missing) { logFail('login', 'load', 'pointer without learner'); return json(500, { error: 'server' }); }

    const token = sign({ k: 'l', l: id, d: device, e: Math.floor(Date.now() / 1000) + TOKEN_SECONDS }, sec);
    return json(200, { token, max: MAX_ATTEMPTS, ...out });
  } catch (e) {
    logFail('login', 'write', e.code === 'contention' ? 'contention' : 'store error');
    return json(503, { error: 'busy' });
  }
};
