import { json, logFail, secret, readBody, learnerAuth, isInt } from '../lib/http.mjs';
import { mutateLearner } from '../lib/attempts.mjs';
import { emptyAnswers, MAX_ATTEMPTS } from '../lib/schema.mjs';

export const config = { path: '/api/reset' };

// Clears the work and restarts the shift. Uses no attempt. Once per attempt.
// The revision goes above any save already in flight, so a late save is ignored.
export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const sec = secret();
  if (!sec) { logFail('reset', 'env', 'SESSION_SECRET missing or short'); return json(500, { error: 'server' }); }
  const tok = learnerAuth(req, sec);
  if (!tok) return json(401, { error: 'auth' });

  const body = await readBody(req, 500);
  if (!body || !isInt(body.n, 1, MAX_ATTEMPTS) || !isInt(body.rev, 0, 1000000)) return json(400, { error: 'input' });

  try {
    const out = await mutateLearner(tok.l, (rec) => {
      const a = rec.attempts.find((x) => x.n === body.n);
      if (!a) return { write: false, result: { status: 404, error: 'attempt' } };
      if (a.status !== 'open') return { write: false, result: { status: 409, error: 'submitted' } };
      if (a.device !== tok.d) return { write: false, result: { status: 409, error: 'device' } };
      if (a.resetUsed) return { write: false, result: { status: 409, error: 'reset_used' } };
      a.answers = emptyAnswers();
      a.resetUsed = true;
      a.rev = Math.max(a.rev, body.rev) + 1;
      return { write: true, result: { status: 200, ok: true, rev: a.rev, answers: a.answers } };
    });
    if (out.missing) { logFail('reset', 'load', 'learner missing'); return json(401, { error: 'auth' }); }
    const { status, ...rest } = out;
    return json(status, rest);
  } catch (e) {
    logFail('reset', 'write', e.code === 'contention' ? 'contention' : 'store error');
    return json(503, { error: 'busy' });
  }
};
