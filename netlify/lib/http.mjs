import { getStore } from '@netlify/blobs';
import { verify } from './session.mjs';

const STORE_NAME = 'week12';
export const TOKEN_SECONDS = 24 * 60 * 60;

// Tests put an in memory store here. Live runs use Netlify Blobs with strong consistency.
export function store() {
  if (globalThis.__SIM_STORE__) return globalThis.__SIM_STORE__;
  return getStore({ name: STORE_NAME, consistency: 'strong' });
}

export function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
  });
}

// One line per failure. No names or emails.
export function logFail(fn, step, reason, status) {
  const tail = status === undefined ? '' : ` status=${status}`;
  console.log(`[${fn}] step=${step} reason=${reason}${tail}`);
}

export function secret() {
  const s = process.env.SESSION_SECRET;
  return typeof s === 'string' && s.length >= 16 ? s : null;
}

// Reads a small JSON body. Returns null for anything malformed or too big.
// This runs before any Blob read.
export async function readBody(req, maxBytes = 65536) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) return null;
  let text;
  try { text = await req.text(); } catch { return null; }
  if (text.length > maxBytes) return null;
  try {
    const v = JSON.parse(text);
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

// Learner token from the Authorization header. Null when missing, altered or expired.
export function learnerAuth(req, sec) {
  const h = req.headers.get('authorization') || '';
  if (!h.startsWith('Bearer ')) return null;
  return verify(h.slice(7), sec, 'l');
}

export const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
