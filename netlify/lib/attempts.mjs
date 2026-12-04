import { store } from './http.mjs';
import { emptyAnswers, MAX_ATTEMPTS } from './schema.mjs';

export const learnerKey = (id) => `learner/${id}`;

async function loadLearner(id) {
  const r = await store().getWithMetadata(learnerKey(id), { type: 'json', consistency: 'strong' });
  if (!r) return null;
  return { rec: r.data, etag: r.etag };
}

// Read, change, write with the etag. On a clash the change runs again on fresh data.
// fn gets the record and returns { write: boolean, result }. Writes nothing when write is false.
export async function mutateLearner(id, fn, tries = 5) {
  for (let i = 0; i < tries; i++) {
    const cur = await loadLearner(id);
    if (!cur) return { missing: true };
    const out = fn(cur.rec);
    if (!out.write) return out.result;
    const w = await store().setJSON(learnerKey(id), cur.rec, { onlyIfMatch: cur.etag });
    if (w.modified) return out.result;
  }
  const e = new Error('contention');
  e.code = 'contention';
  throw e;
}

export const openAttempt = (rec) => rec.attempts.find((a) => a.status === 'open') || null;

export function newAttempt(rec, device) {
  return {
    n: rec.attempts.length + 1,
    status: 'open',
    device,
    rev: 0,
    answers: emptyAnswers(),
    startedAt: new Date().toISOString(),
    submittedAt: null,
    resetUsed: false,
    forms: null
  };
}

export const canStartAnother = (rec) => rec.attempts.length < MAX_ATTEMPTS;
