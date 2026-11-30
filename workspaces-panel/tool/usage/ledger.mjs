// ledger.mjs — the token ledger: read, merge without losing history, reconcile for the pages.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECTS_DIR } from '../core/paths.mjs';
import { addObservation, EMPTY_TOKENS, finishGroups, numeric, rowKey, TOKEN_FIELDS } from './records.mjs';

const COST_LEDGER_VERSION = 2;
export const COST_LEDGER_PATH = join(PROJECTS_DIR, 'working', 'costs.json');

/** Reconcile response-based history with the older aggregate, without adding both. */
export function subscriptionHistory(ledger) {
  const { rows = [], openCodeAttribution } = ledger ?? {};
  if (!openCodeAttribution) return rows;
  const legacy = rows.filter((r) => r.source !== 'opencode' || r.date < openCodeAttribution.first);
  if (!openCodeAttribution.covered) return [...legacy, ...openCodeAttribution.rows.map((row) => ({ ...row, stepHours: true }))];
  const groupCoarse = (items) => {
    const groups = new Map();
    for (const row of items) {
      const dimensions = { ...row, model: 'unknown-model', sessionAt: undefined };
      addObservation(groups, dimensions, row);
      if (TOKEN_FIELDS.some((f) => numeric(row[f]) > 0)) {
        const coarse = groups.get(rowKey(dimensions));
        (coarse.models ??= new Set()).add(row.model);
      }
    }
    return groups;
  };
  // Reply rows kept from sessions OpenCode deleted stand in for their session
  // totals: grouped back at the session's start, they are subtracted below.
  const retainedReplies = openCodeAttribution.retained ?? [];
  const atSessionStart = (r) => {
    const [date, hour] = r.sessionAt.split('|');
    return { ...r, date, hour: hour === '?' ? null : Number(hour) };
  };
  const covered = groupCoarse([...openCodeAttribution.covered, ...retainedReplies.map(atSessionStart)]);
  const recent = rows.filter((r) => r.source === 'opencode' && r.date >= openCodeAttribution.first);
  // Buckets with no current session (deleted from OpenCode) have nothing to
  // reconcile against. When all their labels share one provider, that
  // provider billed them: keep the rows with their own model labels. Mixed
  // providers still go through the coarse path below and stay unattributed.
  const coarseKey = (r) => rowKey({ ...r, model: 'unknown-model' });
  const providers = new Map();
  for (const r of recent) {
    const provider = /\(([^()]+)\)$/.exec(r.model ?? '')?.[1] ?? '?';
    (providers.get(coarseKey(r)) ?? providers.set(coarseKey(r), new Set()).get(coarseKey(r))).add(provider);
  }
  const keepsLabels = (r) => !covered.has(coarseKey(r)) && providers.get(coarseKey(r)).size === 1
    && !providers.get(coarseKey(r)).has('?');
  const retained = recent.filter(keepsLabels);
  const previous = groupCoarse(recent.filter((r) => !keepsLabels(r)));
  for (const [key, row] of previous) {
    for (const f of TOKEN_FIELDS) row[f] = Math.max(0, row[f] - numeric(covered.get(key)?.[f]));
    if (!TOKEN_FIELDS.some((f) => row[f] > 0)) {
      previous.delete(key);
      continue;
    }
    // A unanimous older session label is useful as an estimate, but mixed
    // labels (including API/unknown) do not prove which subscription paid.
    const models = new Set([...(row.models ?? []), ...(covered.get(key)?.models ?? [])]);
    const [model] = models;
    if (models.size === 1 && / \(opencode-go\)$/.test(model)) {
      row.model = model;
      row.inferred = true;
    }
    delete row.models;
  }
  // Reply-based rows carry each reply's own time; session totals only their start.
  const replies = [...openCodeAttribution.rows, ...retainedReplies].map((row) => ({ ...row, stepHours: true }));
  return [...legacy, ...retained, ...replies, ...finishGroups(previous)];
}

function dayKey(row) {
  return [row.date, row.source, row.agent, row.model, row.project].join('\u001f');
}

function validPreviousLedger(value) {
  return value
    && (value.schemaVersion === 1 || value.schemaVersion === COST_LEDGER_VERSION)
    && Array.isArray(value.rows)
    && value.sources
    && typeof value.sources === 'object';
}

export function readCostLedger(path = COST_LEDGER_PATH) {
  if (!existsSync(path)) {
    return { schemaVersion: COST_LEDGER_VERSION, generatedAt: null, sources: {}, rows: [] };
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`El ledger ${path} no es JSON válido: ${error.message}`);
  }
  if (!validPreviousLedger(parsed)) {
    throw new Error(`El ledger ${path} no tiene un esquema compatible.`);
  }
  return parsed.schemaVersion === 1
    ? {
      ...parsed,
      schemaVersion: COST_LEDGER_VERSION,
      rows: parsed.rows.map((row) => ({ ...row, hour: null, legacyDaily: true })),
    }
    : parsed;
}

/**
 * A scan only sees sessions still in OpenCode's database. Reply rows of a
 * session bucket the new scan no longer covers (deleted or rotated) are kept
 * as `retained`, so their per-reply model and provider survive. Rows from
 * before `sessionAt` existed cannot be matched and are dropped as before.
 */
export function mergeOpenCodeAttribution(previous, incoming) {
  if (!incoming) return previous ?? null;
  if (!previous) return incoming;
  const bucket = (date, hour, project) => `${date}|${hour ?? '?'}\u001f${project}`;
  const seen = new Set((incoming.covered ?? []).map((r) => bucket(r.date, r.hour, r.project)));
  const retained = [...(previous.rows ?? []), ...(previous.retained ?? [])]
    .filter((r) => r.sessionAt && !seen.has(`${r.sessionAt}\u001f${r.project}`));
  if (!retained.length) return incoming;
  const first = retained.map((r) => r.sessionAt.split('|')[0]).reduce((a, b) => (a < b ? a : b), incoming.first);
  return { ...incoming, first, retained };
}

/** Merge by date+hour+source+agent+model+project; never delete older buckets after source retention/purge. */
export function mergeCostLedger(previous, incoming, generatedAt = new Date().toISOString()) {
  if (!validPreviousLedger(previous)) throw new Error('Ledger previo incompatible.');
  const rows = new Map();
  for (const original of previous.rows) {
    // Earlier snapshots stored OpenCode's session role (build/plan/general) as
    // the agent. Canonicalize it and sum those disjoint role buckets once.
    const row = {
      ...original,
      hour: Number.isInteger(original.hour) ? original.hour : null,
      ...(original.source === 'opencode' ? { agent: 'opencode' } : {}),
    };
    const key = rowKey(row);
    const existing = rows.get(key);
    if (!existing) {
      rows.set(key, row);
      continue;
    }
    for (const field of TOKEN_FIELDS) existing[field] = numeric(existing[field]) + numeric(row[field]);
    existing.observations = numeric(existing.observations) + numeric(row.observations);
    existing.sessions = numeric(existing.sessions) + numeric(row.sessions);
  }

  // Codex used to be stored as one total per thread at its start hour. Once a
  // scan brings the per-call breakdown, those totals describe the same tokens:
  // drop the total-only Codex buckets from the first day the breakdown covers.
  const known = TOKEN_FIELDS.filter((field) => field !== 'unknown_tokens');
  const breakdownDates = incoming.rows
    .filter((row) => row.source === 'codex' && known.some((field) => numeric(row[field]) > 0))
    .map((row) => row.date)
    .sort();
  if (breakdownDates.length) {
    for (const [key, row] of [...rows.entries()]) {
      if (row.source !== 'codex' || row.date < breakdownDates[0]) continue;
      if (known.every((field) => numeric(row[field]) === 0)) rows.delete(key);
    }
  }

  // v1 stored only daily aggregates. When a current scan can reconstruct
  // hourly entries for that day/source/project, retain only any old remainder
  // that cannot be explained by the new hourly data, labelled hour=null.
  const freshByDay = new Map();
  for (const row of incoming.rows) {
    const key = dayKey(row);
    let total = freshByDay.get(key);
    if (!total) {
      total = { ...EMPTY_TOKENS(), observations: 0, sessions: 0 };
      freshByDay.set(key, total);
    }
    for (const field of TOKEN_FIELDS) total[field] += numeric(row[field]);
    total.observations += numeric(row.observations);
    total.sessions += numeric(row.sessions);
  }
  for (const [key, row] of [...rows.entries()]) {
    if (row.hour !== null || !row.legacyDaily) continue;
    const fresh = freshByDay.get(dayKey(row));
    if (!fresh) continue;
    const remainder = { ...row };
    for (const field of TOKEN_FIELDS) remainder[field] = Math.max(0, numeric(row[field]) - numeric(fresh[field]));
    remainder.observations = Math.max(0, numeric(row.observations) - numeric(fresh.observations));
    remainder.sessions = Math.max(0, numeric(row.sessions) - numeric(fresh.sessions));
    const hasRemainder = TOKEN_FIELDS.some((field) => remainder[field] > 0)
      || remainder.observations > 0 || remainder.sessions > 0;
    if (hasRemainder) rows.set(key, { ...remainder, legacyDaily: false });
    else rows.delete(key);
  }
  // OpenCode stores one total per session under the session's current model,
  // and that label changes when the model is switched mid-session. A bucket
  // the fresh scan still sees is therefore replaced, not merged per model:
  // otherwise every past label would keep its own copy of the same session.
  const bucketOf = (row) => [row.date, row.hour ?? '?', row.source, row.agent, row.project].join('\u001f');
  const freshOpenCode = new Set(incoming.rows.filter((row) => row.source === 'opencode').map(bucketOf));
  for (const [key, row] of [...rows.entries()]) {
    if (row.source === 'opencode' && freshOpenCode.has(bucketOf(row))) rows.delete(key);
  }

  for (const fresh of incoming.rows) {
    const key = rowKey(fresh);
    const old = rows.get(key);
    if (!old) {
      rows.set(key, { ...fresh });
      continue;
    }
    const merged = { ...old };
    for (const field of TOKEN_FIELDS) merged[field] = Math.max(numeric(old[field]), numeric(fresh[field]));
    merged.observations = Math.max(numeric(old.observations), numeric(fresh.observations));
    merged.sessions = Math.max(numeric(old.sessions), numeric(fresh.sessions));
    rows.set(key, merged);
  }
  return {
    schemaVersion: COST_LEDGER_VERSION,
    generatedAt,
    sources: { ...previous.sources, ...incoming.sources },
    openCodeAttribution: mergeOpenCodeAttribution(previous.openCodeAttribution, incoming.openCodeAttribution),
    rows: [...rows.values()].sort((a, b) => a.date.localeCompare(b.date)
      || ((a.hour ?? -1) - (b.hour ?? -1))
      || a.source.localeCompare(b.source)
      || a.agent.localeCompare(b.agent)
      || a.model.localeCompare(b.model)
      || a.project.localeCompare(b.project)),
  };
}
