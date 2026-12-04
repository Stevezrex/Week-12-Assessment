import { json, logFail, secret, readBody, learnerAuth, isInt } from '../lib/http.mjs';
import { mutateLearner } from '../lib/attempts.mjs';
import { sanitizeAnswers, MAX_ATTEMPTS } from '../lib/schema.mjs';
import { postToForms } from '../lib/forms.mjs';

export const config = { path: '/api/submit' };

// 1 lock the attempt with a conditional write, 2 post to Forms, 3 save the Forms status, 4 return.
// A second submit finds the attempt locked and returns the first result. It writes and posts nothing.
export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const sec = secret();
  if (!sec) { logFail('submit', 'env', 'SESSION_SECRET missing or short'); return json(500, { error: 'server' }); }
  const tok = learnerAuth(req, sec);
  if (!tok) return json(401, { error: 'auth' });

  const body = await readBody(req);
  if (!body || !isInt(body.n, 1, MAX_ATTEMPTS)) return json(400, { error: 'input' });
  const answers = sanitizeAnswers(body.answers);
  if (!answers) return json(400, { error: 'input' });

  let locked;
  try {
    locked = await mutateLearner(tok.l, (rec) => {
      const a = rec.attempts.find((x) => x.n === body.n);
      if (!a) return { write: false, result: { status: 404, error: 'attempt' } };
      if (a.status === 'submitted') return { write: false, result: { status: 200, attemptsUsed: rec.attempts.length, already: true } };
      if (a.device !== tok.d) return { write: false, result: { status: 409, error: 'device' } };
      a.status = 'submitted';
      a.answers = answers;
      a.submittedAt = new Date().toISOString();
      a.rev += 1;
      return {
        write: true,
        result: {
          status: 200, attemptsUsed: rec.attempts.length, locked: true,
          form: { name: rec.name, email: rec.firstEmail, attempt: a.n, submitted_at: a.submittedAt }
        }
      };
    });
  } catch (e) {
    logFail('submit', 'lock', e.code === 'contention' ? 'contention' : 'store error');
    return json(503, { error: 'busy' });
  }
  if (locked.missing) { logFail('submit', 'load', 'learner missing'); return json(401, { error: 'auth' }); }
  if (locked.status !== 200) return json(locked.status, { error: locked.error });
  if (!locked.locked) return json(200, { attemptsUsed: locked.attemptsUsed });

  // Only the call that locked the attempt posts.
  const forms = await postToForms(new URL(req.url).origin, locked.form);
  try {
    await mutateLearner(tok.l, (rec) => {
      const a = rec.attempts.find((x) => x.n === body.n);
      if (!a) return { write: false, result: null };
      a.forms = { status: forms, at: new Date().toISOString() };
      return { write: true, result: null };
    });
  } catch (e) {
    logFail('submit', 'forms status', 'store error');
  }
  return json(200, { attemptsUsed: locked.attemptsUsed });
};
