// share.mjs — what leaves this machine, into the private notes repository, to read it away
// from the panel: `working/usage.json` and `working/machines/<this machine>.json`.
//
// Usage: totals per subscription only. Projects, users, models and paths stay in the ledger.
// Pending work: a repository is named only if its account is one the notes already list.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';

import { PLANS, quotaStatus } from './rules.mjs';

const NAMES = { claude: 'Claude', opencode: 'OpenCode', zen: 'OpenCode Zen' };

/** The summary, from the subscriptions Inicio already shows (`summarizeHome().usage`). */
export function usageSummary(usage, now = new Date()) {
  return {
    updated: now.toISOString(),
    subscriptions: usage.map((item) => {
      // A share of the owner's own record is not a share of the quota: leave it out.
      const estimate = item.estimate?.kind === 'record' ? null : item.estimate;
      const { pct, estimated } = quotaStatus({ ...item, estimate, now: now.getTime() });
      return {
        name: [NAMES[item.agent] ?? item.agent, PLANS[item.agent]?.[item.plan]].filter(Boolean).join(' '),
        window: item.period,
        percent: pct == null ? null : Math.round(pct * 1000) / 10,
        estimated,
        resetsAt: pct == null || estimated ? null : item.window?.resetsAt ?? null,
        tokens7d: item.by.reduce((sum, group) => sum + group.week, 0),
      };
    }),
  };
}

/**
 * A reading the owner took and that has not reset beats a gap or a guess: the other machines
 * do not have it, and would wipe it.
 */
export function keepReadings(summary, previous, now = new Date()) {
  const old = Array.isArray(previous?.subscriptions) ? previous.subscriptions : [];
  // The plan is not known everywhere: "Claude" and "Claude Pro" are the same subscription.
  const same = (a, b) => a.name === b.name || a.name.startsWith(`${b.name} `) || b.name.startsWith(`${a.name} `);
  const valid = (s) => s?.percent != null && Date.parse(s.resetsAt) > now;
  const subscriptions = summary.subscriptions.map((item) => {
    const before = old.find((s) => same(s, item));
    const keep = valid(before) && (item.percent == null || (item.estimated && !before.estimated));
    return keep ? { ...item, percent: before.percent, estimated: before.estimated, resetsAt: before.resetsAt } : item;
  });
  const gone = old.filter((s) => valid(s) && !subscriptions.some((item) => same(s, item)));
  return { ...summary, subscriptions: [...subscriptions, ...gone] };
}

/** The accounts the private `repos.md` lists, one `## account (count)` each. */
export function listedAccounts(markdown) {
  return new Set([...String(markdown ?? '').matchAll(/^## (\S+) \(\d+\)$/gm)]
    .map((m) => m[1].toLowerCase()).filter((name) => name !== 'forks'));
}

/** What needs commit, push or pull here. Anything outside `accounts` is only counted. */
export function pendingSummary({ total, pending }, accounts, { machine = hostname(), now = new Date() } = {}) {
  const known = pending.filter((r) => r.key && accounts.has(r.key.split('/')[0]));
  return {
    machine, updated: now.toISOString(), total,
    pending: known.map(({ name, todo }) => ({ name, todo })),
    unnamed: pending.length - known.length,
  };
}

const readText = (path) => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };
const readJson = (path) => { try { return JSON.parse(readText(path)); } catch { return null; } };

/** Write both next to the notes. It never creates that folder: a public clone has none. */
export function writeShared({ usage, found, dir, machine = hostname(), now = new Date() }) {
  if (!existsSync(dir)) throw new Error(`${dir} is missing: clone the private notes there first`);
  const write = (path, value) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    return path;
  };
  const written = [];
  if (usage) {
    const path = join(dir, 'usage.json');
    written.push(write(path, keepReadings(usageSummary(usage, now), readJson(path), now)));
  }
  const file = `${machine.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}.json`;
  const accounts = listedAccounts(readText(join(dir, 'repos.md')));
  written.push(write(join(dir, 'machines', file), pendingSummary(found, accounts, { machine, now })));
  return written;
}
