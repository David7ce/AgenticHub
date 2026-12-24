// ledger.mjs — the token ledger: read, merge without losing history, reconcile for the pages.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECTS_DIR } from '../core/paths.mjs';
import { addObservation, finishGroups, numeric, rowKey, TOKEN_FIELDS } from './records.mjs';

const COST_LEDGER_VERSION = 2;
export const COST_LEDGER_PATH = join(PROJECTS_DIR, 'logs', 'costs.json');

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

function validPreviousLedger(value) {
  return value
    && value.schemaVersion === COST_LEDGER_VERSION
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
  return parsed;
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
    // `agentHub` was the removed hub's run log; older ledgers still carry it.
    sources: Object.fromEntries(Object.entries({ ...previous.sources, ...incoming.sources })
      .filter(([name]) => name !== 'agentHub')),
    openCodeAttribution: mergeOpenCodeAttribution(previous.openCodeAttribution, incoming.openCodeAttribution),
    rows: [...rows.values()].sort((a, b) => a.date.localeCompare(b.date)
      || ((a.hour ?? -1) - (b.hour ?? -1))
      || a.source.localeCompare(b.source)
      || a.agent.localeCompare(b.agent)
      || a.model.localeCompare(b.model)
      || a.project.localeCompare(b.project)),
  };
}

const QUOTA_DAYS = 35;

const mapAttribution = (attribution, keep) => attribution && {
  ...attribution,
  ...Object.fromEntries(['rows', 'covered', 'retained']
    .filter((name) => Array.isArray(attribution[name]))
    .map((name) => [name, attribution[name].filter(keep)])),
};

/**
 * Takes the projects the owner excluded (local/usage-exclusions.json) out of the spend.
 * The plan did pay for them, so their last 35 days stay in `quotaOnly`, which only the
 * quota reads; older ones are dropped. A prefix matches whole path segments.
 */
export function splitExcluded(ledger, prefixes, now = new Date()) {
  const excluded = (row) => prefixes.some((p) => row.project === p || row.project.startsWith(`${p}/`));
  const since = new Date(now.getTime() - QUOTA_DAYS * 86400_000).toISOString().slice(0, 10);
  const recent = (row) => excluded(row) && row.date >= since;
  const kept = (row) => !excluded(row);
  const { quotaOnly: _, ...rest } = ledger;
  const aside = { rows: ledger.rows.filter(recent), openCodeAttribution: mapAttribution(ledger.openCodeAttribution, recent) };
  const any = aside.rows.length || ['rows', 'covered', 'retained'].some((n) => aside.openCodeAttribution?.[n]?.length);
  return {
    ...rest,
    rows: ledger.rows.filter(kept),
    openCodeAttribution: mapAttribution(ledger.openCodeAttribution, kept),
    ...(any ? { quotaOnly: aside } : {}),
  };
}

/** The whole ledger again: what a merge needs to dedupe and the quota to measure. */
export function joinExcluded(ledger) {
  const { quotaOnly, ...rest } = ledger ?? {};
  if (!quotaOnly) return rest;
  const extra = quotaOnly.openCodeAttribution;
  const own = rest.openCodeAttribution;
  const names = ['rows', 'covered', 'retained'].filter((n) => own?.[n] || extra?.[n]);
  return {
    ...rest,
    rows: [...(rest.rows ?? []), ...quotaOnly.rows],
    openCodeAttribution: own && {
      ...own, ...Object.fromEntries(names.map((n) => [n, [...(own[n] ?? []), ...(extra?.[n] ?? [])]])),
    },
  };
}

/** Claude's heaviest windows only go up: the rows they came from may be gone by now. */
export function keepRecords(limits, previous) {
  for (const name of ['record5h', 'recordWeek']) {
    const old = previous?.claude?.[name];
    if (limits?.claude && (old?.tokens ?? 0) > (limits.claude[name]?.tokens ?? 0)) limits.claude[name] = old;
  }
  return limits;
}
