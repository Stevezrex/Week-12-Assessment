import { json, logFail, secret, readBody, learnerAuth } from '../lib/http.mjs';
import { mutateLearner, openAttempt, newAttempt, canStartAnother } from '../lib/attempts.mjs';

export const config = { path: '/api/start' };

// Counts an attempt. Returns the open attempt if one exists, so a repeat call never uses a second.
export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const sec = secret();
  if (!sec) { logFail('start', 'env', 'SESSION_SECRET missing or short'); return json(500, { error: 'server' }); }
  const tok = learnerAuth(req, sec);
  if (!tok) return json(401, { error: 'auth' });
  const body = await readBody(req, 500);
  if (!body) return json(400, { error: 'input' });

  try {
    const out = await mutateLearner(tok.l, (rec) => {
      if (rec.device !== tok.d) return { write: false, result: { status: 409, error: 'device' } };
      const open = openAttempt(rec);
      if (open) {
        return { write: false, result: { status: 200, n: open.n, rev: open.rev, answers: open.answers, resetUsed: open.resetUsed, attemptsUsed: rec.attempts.length } };
      }
      if (!canStartAnother(rec)) return { write: false, result: { status: 403, error: 'no_attempts' } };
      const a = newAttempt(rec, tok.d);
      rec.attempts.push(a);
      return { write: true, result: { status: 200, n: a.n, rev: a.rev, answers: a.answers, resetUsed: false, attemptsUsed: rec.attempts.length } };
    });
    if (out.missing) { logFail('start', 'load', 'learner missing'); return json(401, { error: 'auth' }); }
    const { status, ...rest } = out;
    return json(status, rest);
  } catch (e) {
    logFail('start', 'write', e.code === 'contention' ? 'contention' : 'store error');
    return json(503, { error: 'busy' });
  }
};
