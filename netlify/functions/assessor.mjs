import { createHash, timingSafeEqual } from 'node:crypto';
import { store, json, logFail, secret, readBody } from '../lib/http.mjs';
import { sign } from '../lib/session.mjs';
import { sha } from '../lib/names.mjs';

export const config = { path: '/api/assessor' };

const MAX_FAILS = 5;
const LOCK_SECONDS = 15 * 60;
const COOKIE_SECONDS = 8 * 60 * 60;

const digest = (s) => createHash('sha256').update(String(s)).digest();

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const sec = secret();
  const pass = process.env.ASSESSOR_PASSCODE;
  if (!sec || typeof pass !== 'string' || pass.length < 16) {
    logFail('assessor', 'env', 'SESSION_SECRET or ASSESSOR_PASSCODE missing or short');
    return json(500, { error: 'server' });
  }
  const body = await readBody(req, 500);
  if (!body || typeof body.passcode !== 'string' || body.passcode.length > 200) return json(400, { error: 'input' });

  const ip = (context && context.ip) || req.headers.get('x-nf-client-connection-ip') || 'unknown';
  const lockKey = `lock/${sha(ip)}`;
  try {
    const lock = await store().get(lockKey, { type: 'json', consistency: 'strong' });
    const now = Math.floor(Date.now() / 1000);
    if (lock && lock.until && lock.until > now) {
      return json(429, { error: 'locked', message: 'Too many wrong tries. Wait 15 minutes and try again.' });
    }
    const ok = timingSafeEqual(digest(body.passcode), digest(pass));
    if (!ok) {
      const fails = ((lock && lock.fails) || 0) + 1;
      const next = fails >= MAX_FAILS ? { fails: 0, until: now + LOCK_SECONDS } : { fails, until: 0 };
      await store().setJSON(lockKey, next);
      return json(401, { error: 'passcode', message: 'That passcode is not right.' });
    }
    if (lock) await store().delete(lockKey);
    const token = sign({ k: 'a', e: now + COOKIE_SECONDS }, sec);
    return json(200, { ok: true }, {
      'set-cookie': `wk12_assessor=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${COOKIE_SECONDS}`
    });
  } catch (e) {
    logFail('assessor', 'lock', 'store error');
    return json(503, { error: 'busy' });
  }
};
