import { store, json, logFail, secret } from '../lib/http.mjs';
import { verify } from '../lib/session.mjs';
import { normName } from '../lib/names.mjs';
import { attemptRow, toCsv } from '../lib/csv.mjs';

export const config = { path: '/api/export' };

const BATCH = 25;

function cookie(req, name) {
  const h = req.headers.get('cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// One CSV, one row per submitted attempt. ?drafts=1 adds open attempts and a status column.
export default async (req) => {
  if (req.method !== 'GET') return json(405, { error: 'method' });
  const sec = secret();
  if (!sec) { logFail('export', 'env', 'SESSION_SECRET missing or short'); return json(500, { error: 'server' }); }
  if (!verify(cookie(req, 'wk12_assessor'), sec, 'a')) return json(401, { error: 'auth' });

  const drafts = new URL(req.url).searchParams.get('drafts') === '1';
  try {
    const keys = [];
    for await (const page of store().list({ prefix: 'learner/', paginate: true })) {
      for (const b of page.blobs) keys.push(b.key);
    }
    const learners = [];
    for (let i = 0; i < keys.length; i += BATCH) {
      const got = await Promise.all(
        keys.slice(i, i + BATCH).map((k) => store().get(k, { type: 'json', consistency: 'strong' }))
      );
      for (const rec of got) if (rec) learners.push(rec);
    }
    learners.sort((a, b) => normName(a.name).localeCompare(normName(b.name)) || a.id.localeCompare(b.id));
    const rows = [];
    for (const rec of learners) {
      for (const a of [...rec.attempts].sort((x, y) => x.n - y.n)) {
        if (a.status === 'submitted' || drafts) rows.push(attemptRow(rec, a));
      }
    }
    const day = new Date().toISOString().slice(0, 10);
    return new Response(toCsv(rows, drafts), {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="week12-export-${day}.csv"`,
        'cache-control': 'no-store'
      }
    });
  } catch (e) {
    logFail('export', 'read', 'store error');
    return json(503, { error: 'busy' });
  }
};
