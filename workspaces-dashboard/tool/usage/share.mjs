// share.mjs — the usage summary that leaves this machine: `working/usage.json`, in the
// private notes repository, for reading it away from the panel.
//
// Totals per subscription only. Projects, users, models and paths stay in the local ledger.

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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

/** Write it next to the notes. It never creates the folder: a public clone has none. */
export function writeUsageSummary(summary, dir) {
  if (!existsSync(dir)) throw new Error(`${dir} is missing: clone the private notes there first`);
  const path = join(dir, 'usage.json');
  writeFileSync(path, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  return path;
}
