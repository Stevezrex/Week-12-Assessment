import { json, logFail, secret, readBody, learnerAuth, isInt } from '../lib/http.mjs';
import { mutateLearner } from '../lib/attempts.mjs';
import { sanitizeAnswers, MAX_ATTEMPTS } from '../lib/schema.mjs';

export const config = { path: '/api/save' };

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const sec = secret();
  if (!sec) { logFail('save', 'env', 'SESSION_SECRET missing or short'); return json(500, { error: 'server' }); }
  const tok = learnerAuth(req, sec);
  if (!tok) return json(401, { error: 'auth' });

  const body = await readBody(req);
  if (!body || !isInt(body.n, 1, MAX_ATTEMPTS) || !isInt(body.rev, 1, 1000000)) return json(400, { error: 'input' });
  const answers = sanitizeAnswers(body.answers);
  if (!answers) return json(400, { error: 'input' });

  try {
    const out = await mutateLearner(tok.l, (rec) => {
      const a = rec.attempts.find((x) => x.n === body.n);
      if (!a) return { write: false, result: { status: 404, error: 'attempt' } };
      if (a.status !== 'open') return { write: false, result: { status: 409, error: 'submitted' } };
      if (a.device !== tok.d) return { write: false, result: { status: 409, error: 'device' } };
      if (body.rev <= a.rev) return { write: false, result: { status: 200, ok: true, ignored: true, rev: a.rev } };
      a.answers = answers;
      a.rev = body.rev;
      return { write: true, result: { status: 200, ok: true, rev: a.rev } };
    });
    if (out.missing) { logFail('save', 'load', 'learner missing'); return json(401, { error: 'auth' }); }
    const { status, ...rest } = out;
    return json(status, rest);
  } catch (e) {
    logFail('save', 'write', e.code === 'contention' ? 'contention' : 'store error');
    return json(503, { error: 'busy' });
  }
};
