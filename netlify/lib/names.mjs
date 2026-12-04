import { createHash } from 'node:crypto';

export const sha = (s) => createHash('sha256').update(String(s)).digest('hex');

// Lowercase, remove accents and punctuation, sort the words.
// "Obi, Ada" and "ada obi" give the same result.
export function normName(s) {
  return String(s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean).sort().join(' ');
}

export function cleanName(v) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 100) return null;
  if (!normName(s)) return null;
  return s;
}

export function cleanEmail(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (s.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return null;
  return s;
}
