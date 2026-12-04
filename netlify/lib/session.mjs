import { createHmac, timingSafeEqual } from 'node:crypto';

export function sign(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

// Returns the payload, or null when the token is missing, altered, of another kind or expired.
export function verify(token, secret, kind) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 1000) return null;
  const i = token.indexOf('.');
  if (i < 1) return null;
  const body = token.slice(0, i);
  const got = Buffer.from(token.slice(i + 1), 'base64url');
  const want = createHmac('sha256', secret).update(body).digest();
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!p || p.k !== kind || typeof p.e !== 'number' || p.e < Date.now() / 1000) return null;
  return p;
}
