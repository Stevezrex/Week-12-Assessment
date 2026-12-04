// Shapes, lists and limits for the answer set. A test checks these against public/data.js.

export const SOURCE_IDS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
export const TYPES = ['Primary', 'Secondary', 'Tertiary', 'Cannot tell'];
export const STATUSES = ['Confirmed', 'Open'];
export const DECISIONS = ['Use', 'Use with qualification', 'Exclude'];
export const OPTIONS = ['flight', 'coach', 'car'];
export const CELLS = ['price', 'total', 'transfer', 'arrival', 'luggage', 'source'];
export const SUMMARY_FIELDS = ['recommendation', 'risk', 'openItems', 'nextOwner', 'nextVerb', 'nextOutput', 'nextDeadline'];
export const NOT_FOUND = 'Not found';
export const MAX_ATTEMPTS = 3;

const CAP = {
  publisher: 120,
  date: 60,
  reason: 600,
  cell: 120,
  recommendation: 1000,
  risk: 600,
  openItems: 600,
  next: 200
};

export function emptyAnswers() {
  const log = {};
  for (const s of SOURCE_IDS) log[s] = { publisher: '', date: '', type: '', status: '', decision: '' };
  const trust = {};
  const compare = {};
  for (const o of OPTIONS) {
    trust[o] = { source: '', reason: '' };
    compare[o] = {};
    for (const c of CELLS) compare[o][c] = '';
  }
  const summary = {};
  for (const f of SUMMARY_FIELDS) summary[f] = '';
  return { opened: [], log, trust, compare, summary };
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Remove control characters other than newline, then trim and cap.
function text(v, cap) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\r/g, '');
  return s.trim().slice(0, cap);
}

// Returns a clean answer set, or null when the shape is wrong.
// Missing keys become empty. Unknown list values become empty. Long text is cut.
export function sanitizeAnswers(a) {
  if (!isObj(a)) return null;
  const out = emptyAnswers();

  if (a.opened !== undefined) {
    if (!Array.isArray(a.opened) || a.opened.length > 20) return null;
    const seen = new Set();
    for (const id of a.opened) {
      if (typeof id !== 'string') return null;
      if (SOURCE_IDS.includes(id) && !seen.has(id)) { seen.add(id); out.opened.push(id); }
    }
  }

  if (a.log !== undefined) {
    if (!isObj(a.log)) return null;
    for (const s of SOURCE_IDS) {
      const row = a.log[s];
      if (row === undefined) continue;
      if (!isObj(row)) return null;
      for (const f of ['publisher', 'date']) {
        if (row[f] === undefined) continue;
        const t = text(row[f], CAP[f]);
        if (t === null) return null;
        out.log[s][f] = t;
      }
      const lists = { type: TYPES, status: STATUSES, decision: DECISIONS };
      for (const f of Object.keys(lists)) {
        if (row[f] === undefined) continue;
        if (typeof row[f] !== 'string') return null;
        out.log[s][f] = lists[f].includes(row[f]) ? row[f] : '';
      }
    }
  }

  if (a.trust !== undefined) {
    if (!isObj(a.trust)) return null;
    for (const o of OPTIONS) {
      const t = a.trust[o];
      if (t === undefined) continue;
      if (!isObj(t)) return null;
      if (t.source !== undefined) {
        if (typeof t.source !== 'string') return null;
        out.trust[o].source = SOURCE_IDS.includes(t.source) ? t.source : '';
      }
      if (t.reason !== undefined) {
        const r = text(t.reason, CAP.reason);
        if (r === null) return null;
        out.trust[o].reason = r;
      }
    }
  }

  if (a.compare !== undefined) {
    if (!isObj(a.compare)) return null;
    for (const o of OPTIONS) {
      const c = a.compare[o];
      if (c === undefined) continue;
      if (!isObj(c)) return null;
      for (const k of CELLS) {
        if (c[k] === undefined) continue;
        if (typeof c[k] !== 'string') return null;
        if (k === 'source') {
          out.compare[o][k] = (SOURCE_IDS.includes(c[k]) || c[k] === NOT_FOUND) ? c[k] : '';
        } else {
          const t = text(c[k], CAP.cell);
          if (t === null) return null;
          out.compare[o][k] = t;
        }
      }
    }
  }

  if (a.summary !== undefined) {
    if (!isObj(a.summary)) return null;
    for (const f of SUMMARY_FIELDS) {
      if (a.summary[f] === undefined) continue;
      const cap = f.startsWith('next') ? CAP.next : CAP[f];
      const t = text(a.summary[f], cap);
      if (t === null) return null;
      out.summary[f] = t;
    }
  }
  return out;
}
