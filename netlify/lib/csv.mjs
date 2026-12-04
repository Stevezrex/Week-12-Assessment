import { OPTIONS, CELLS, SOURCE_IDS } from './schema.mjs';

const BASE_COLUMNS = ['name', 'email', 'attempt', 'submitted_at'];
export const COLUMNS = [
  ...BASE_COLUMNS,
  'sources_opened',
  ...SOURCE_IDS.map((s) => `log_${s.toLowerCase()}`),
  'trust_flight', 'reason_flight', 'trust_coach', 'reason_coach', 'trust_car', 'reason_car',
  ...OPTIONS.flatMap((o) => CELLS.map((c) => `${o}_${c}`)),
  'recommendation', 'risk', 'open_items', 'next_owner', 'next_verb', 'next_output', 'next_deadline'
];

// A cell that starts with = + - @ or a control character would run as a formula in a spreadsheet.
function cell(v) {
  let s = v === undefined || v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function logCell(row) {
  const parts = [row.publisher, row.date, row.type, row.status, row.decision];
  return parts.every((p) => !p) ? '' : parts.join(' / ');
}

export function attemptRow(rec, a) {
  const an = a.answers;
  const row = {
    name: rec.name,
    email: rec.firstEmail,
    attempt: a.n,
    submitted_at: a.submittedAt || '',
    sources_opened: [...an.opened].sort().join(';')
  };
  for (const s of SOURCE_IDS) row[`log_${s.toLowerCase()}`] = logCell(an.log[s]);
  for (const o of OPTIONS) {
    row[`trust_${o}`] = an.trust[o].source;
    row[`reason_${o}`] = an.trust[o].reason;
    for (const c of CELLS) row[`${o}_${c}`] = an.compare[o][c];
  }
  row.recommendation = an.summary.recommendation;
  row.risk = an.summary.risk;
  row.open_items = an.summary.openItems;
  row.next_owner = an.summary.nextOwner;
  row.next_verb = an.summary.nextVerb;
  row.next_output = an.summary.nextOutput;
  row.next_deadline = an.summary.nextDeadline;
  row.status = a.status;
  return row;
}

export function toCsv(rows, withStatus) {
  const cols = withStatus ? [...COLUMNS, 'status'] : COLUMNS;
  const lines = [cols.join(',')];
  for (const r of rows) lines.push(cols.map((c) => cell(r[c])).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
