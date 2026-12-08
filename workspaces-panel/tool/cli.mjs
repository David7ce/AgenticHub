#!/usr/bin/env node
// cli.mjs — inventory of the git repos under the workspace root.

import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { AUTHOR, readUsageExclusions } from './core/local.mjs';
import { collectUsage } from './usage/collectors.mjs';
import { joinExcluded, keepRecords, mergeCostLedger, readCostLedger, splitExcluded } from './usage/ledger.mjs';
import { writeCostLedger } from './usage/report.mjs';
import { limitsForRun } from './usage/limits.mjs';
import { nativeSnapshots, queryCodexActivity, readOpenCodeStats } from './usage/native.mjs';
import { PROJECTS_DIR, TOOL_DIR, resolveRoot, toDisplayPath, toWindowsPath } from './core/paths.mjs';
import { DEFAULT_DEPTH, scanRepos } from './repos/scan.mjs';
import { applyStars, fetchStars, readStarsCache, writeStarsCache } from './repos/stars.mjs';
import { syncRepos } from './repos/sync.mjs';
import { readClaudeUsage, readCodexAccountStats, readGoModels, readGoUsage, readOpenAiConnection } from './usage/subscription.mjs';
import { COSTS_HTML, INDEX_HTML, REPOS_JSON, ROADMAP_HTML, TEAM_HTML, writeSite } from './pages/build.mjs';

const USAGE = `workspaces-panel — inventory of the git repos under the workspace root

  node workspaces-panel/tool/cli.mjs [build] [--root DIR] [--depth N] [--jobs N]
      Scan every repo (state + your commits) and rewrite dist/repos.json,
      dist/index.html, dist/ai-usage.html, dist/roadmap.html and dist/team.html.
      Offline and read-only (the Equipo page asks hubctl for the task list).

  node workspaces-panel/tool/cli.mjs sync [NAME...] [--fetch] [--dry-run] [--jobs N]
      Fetch and fast-forward repos (no names = all). Uncommitted work, unpushed
      commits, no remote or no upstream -> reported and left alone. --fetch
      skips the fast-forward. Without an ssh-agent it goes one repo at a time;
      --jobs N forces N in parallel.

  node workspaces-panel/tool/cli.mjs stars [--refresh] [--max-age DAYS] [build options]
      Refresh GitHub star counts in local/stars.json (network; GITHUB_TOKEN
      raises the limit from 60 to 5,000 requests/hour), then build.

  node workspaces-panel/tool/cli.mjs costs [--write] [--root DIR]
      Reconcile local agent token histories into logs/costs.json and
      logs/COSTS.md (local, not in git). Dry-run by default; never stores prompts or responses
      (only Claude Code's own short limit-reached records are matched, by time).
      --write also reads the Codex/Go limits through hubctl (asks the Codex account).

  node workspaces-panel/tool/cli.mjs refresh [build options] [--no-tidy]
      tidy the hub queue, then costs --write, then build: updates every page
      (Repos + IA + Roadmap + Equipo) in one go. This is what agents run when
      asked to update the Workspaces panel. The hourly task runs it too, so the
      panel cleans and refreshes itself: with no open tasks, closed rows older
      than a day go; with work open, older than a week (evidence files, the
      audit log and tasks with a worktree stay); clean agent worktrees go too.

Options go before or after names; --help prints this.`;

const COMMANDS = new Set(['build', 'sync', 'stars', 'costs', 'refresh']);

export function parseArgs(argv) {
  const options = {
    command: 'build', commandSet: false, names: [], root: null, depth: DEFAULT_DEPTH, jobs: 8, jobsSet: false,
    fetch: false, dryRun: false, refresh: false, write: false, maxAge: 7, tidy: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    switch (arg) {
      case '-h': case '--help': options.command = 'help'; break;
      case '--root': options.root = value(); break;
      case '--depth': options.depth = Number(value()); break;
      case '--jobs': options.jobs = Number(value()); options.jobsSet = true; break;
      case '--fetch': options.fetch = true; break;
      case '--dry-run': options.dryRun = true; break;
      case '--refresh': options.refresh = true; break;
      case '--no-tidy': options.tidy = false; break;
      case '--write': options.write = true; break;
      case '--max-age': options.maxAge = Number(value()); break;
      default:
        if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
        // Only the first word can be a command: an unknown one is a typo, not a repo name.
        if (!options.commandSet && !options.names.length && COMMANDS.has(arg)) {
          options.command = arg;
          options.commandSet = true;
        } else {
          options.names.push(arg);
        }
    }
  }
  if (!options.commandSet && options.names.length) throw new Error(`unknown command: ${options.names[0]}`);
  if (options.names.length && options.command !== 'sync') throw new Error(`${options.command} does not take repo names`);
  if (options.write && options.command !== 'costs') throw new Error('--write is only valid with costs');
  if (!Number.isInteger(options.depth) || options.depth < 1) throw new Error('--depth must be a positive integer');
  if (!Number.isInteger(options.jobs) || options.jobs < 1) throw new Error('--jobs must be a positive integer');
  if (!Number.isFinite(options.maxAge) || options.maxAge < 0) throw new Error('--max-age must be zero or a positive number of days');
  return options;
}

async function commandBuild(options, { withStars = false } = {}) {
  const started = Date.now();
  const { root, rows, days, activity } = await scanRepos({ root: options.root, depth: options.depth, jobs: options.jobs });
  if (!rows.length) throw new Error(`no git repos found under ${root}`);

  let stars = readStarsCache();
  let failed = false;
  if (withStars) {
    // Read inside the process and never printed.
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || process.env.AGENTHUB_GITHUB_TOKEN || null;
    const result = await fetchStars({
      rows, entries: stars, token, refresh: options.refresh, ttlDays: options.maxAge, log: console.log,
    });
    writeStarsCache(result.entries);
    stars = result.entries;
    failed = result.rateLimited && result.fetched === 0;
    console.log(`stars: ${result.fetched} fetched of ${result.total} GitHub repos${result.failed ? `, ${result.failed} without data` : ''}`);
  }
  applyStars(rows, stars);

  writeSite(rows, days, {
    root: toDisplayPath(root),
    generatedAt: `${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`,
    author: AUTHOR,
    toolDir: toWindowsPath(TOOL_DIR),
  }, readCostLedger(), activity);
  const commits = days.reduce((sum, d) => sum + Object.values(d).reduce((a, b) => a + b, 0), 0);
  console.log(`wrote ${REPOS_JSON}`);
  console.log(`wrote ${INDEX_HTML}`);
  console.log(`wrote ${COSTS_HTML}`);
  console.log(`wrote ${ROADMAP_HTML}`);
  console.log(`wrote ${TEAM_HTML}`);
  console.log(`repos: ${rows.length}, working: ${rows.filter((r) => r.working).length}, `
    + `your commits: ${commits} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  return failed ? 1 : 0;
}

async function commandSync(options) {
  if (!existsSync(REPOS_JSON)) throw new Error('dist/repos.json is missing — run: node workspaces-panel/tool/cli.mjs build');
  const rows = JSON.parse(readFileSync(REPOS_JSON, 'utf8'));
  const { summary } = await syncRepos(rows, {
    names: options.names, pull: !options.fetch, dryRun: options.dryRun, parallel: options.jobsSet, jobs: options.jobs,
  });
  return summary.failed ? 1 : 0;
}

async function commandCosts(options) {
  const previous = readCostLedger();
  const incoming = collectUsage({ workspaceRoot: options.root || resolveRoot() });
  // Merge and quota see every row; the spend that is written and shown does not.
  const full = mergeCostLedger(joinExcluded(previous), incoming);
  const ledger = splitExcluded(full, readUsageExclusions());
  console.log(`costs: ${incoming.rows.length} buckets seen, ${ledger.rows.length} retained`);
  for (const [name, source] of Object.entries(incoming.sources)) {
    console.log(`  ${name}: ${source.available ? `${source.records} records` : 'unavailable'}`
      + `${source.firstDate ? ` (${source.firstDate} → ${source.lastDate})` : ''}`);
  }
  console.log(renderCostTotals(ledger));
  ledger.limits = keepRecords(limitsForRun({ rows: full.rows, write: options.write }), previous.limits);
  if (!options.write) {
    console.log(renderLimitsLine(ledger.limits));
    console.log('dry-run; add --write to update logs/costs.json and logs/COSTS.md');
    return 0;
  }
  const [goModels, codexActivity] = await Promise.all([readGoModels(), queryCodexActivity()]);
  ledger.limits.native = nativeSnapshots({
    codex: codexActivity, opencode: readOpenCodeStats(), previous: previous?.limits?.native,
  });
  ledger.limits.subscription = {
    goManual: readGoUsage(),
    goModels: goModels.length ? goModels : previous?.limits?.subscription?.goModels ?? [],
    claude: readClaudeUsage(),
    codexAccount: readCodexAccountStats(),
    openAiViaChatGpt: readOpenAiConnection(),
  };
  console.log(renderLimitsLine(ledger.limits));
  writeCostLedger(ledger);
  console.log(`wrote ${PROJECTS_DIR}/logs/costs.json`);
  console.log(`wrote ${PROJECTS_DIR}/logs/COSTS.md`);
  return 0;
}

const HUBCTL = join(dirname(PROJECTS_DIR), 'agent-hub', 'hubctl', 'hubctl.mjs');
/** With no open tasks, closed rows older than a day go; with work open, older than a week. */
const TIDY_OLDER = { quiet: '1d', busy: '7d' };

function hubctl(args, timeoutMs = 30_000) {
  return spawnSync(process.execPath, [HUBCTL, ...args], {
    cwd: dirname(HUBCTL), encoding: 'utf8', timeout: timeoutMs, windowsHide: true,
  });
}

/**
 * The hub's own cleaning, run by refresh so the panel tidies itself: closed
 * queue rows older than a day (a week while there is work) and clean agent
 * worktrees. Evidence files, the audit log and any task with a worktree stay;
 * hubctl copies hub.db first. Never throws: the page must still build when
 * agent-hub is missing or its queue is locked.
 */
export function commandTidy({ log = console.log } = {}) {
  if (!existsSync(HUBCTL)) { log('tidy: agent-hub not found, skipped'); return 0; }
  try {
    let open = 0;
    const list = hubctl(['tasks', 'list', '--json', '--limit', '500']);
    if (list.status === 0) {
      open = JSON.parse(list.stdout || '[]')
        .filter((task) => ['queued', 'running', 'review'].includes(task.state)).length;
    }
    const older = open ? TIDY_OLDER.busy : TIDY_OLDER.quiet;
    const parts = [];
    for (const state of ['done', 'cancelled']) {
      const result = hubctl(['tasks', 'prune', '--state', state, '--older', older]);
      const removed = /(\d+) task\(s\) removed/.exec(result.stdout || '');
      if (removed) parts.push(`${removed[1]} ${state}`);
    }
    const clean = hubctl(['clean', '--yes']);
    const trees = /worktrees\s+removed (\d+)/.exec(clean.stdout || '');
    if (trees) parts.push(`${trees[1]} worktree(s)`);
    log(`tidy: ${parts.length ? parts.join(', ') : 'nothing to clean'} (closed older than ${older}; ${open} open)`);
  } catch (error) {
    log(`tidy: skipped (${error.message})`);
  }
  return 0;
}

/** costs --write, then build. Build runs even if costs fails, so Repos stays fresh. */
export async function commandRefresh(options, steps = { tidy: commandTidy, costs: commandCosts, build: commandBuild }) {
  let failed = false;
  if (options.tidy !== false && steps.tidy) {
    try { steps.tidy({ log: console.log }); } catch (error) { console.error(`refresh: tidy failed: ${error.message}`); }
  }
  try {
    if ((await steps.costs({ ...options, write: true })) !== 0) failed = true;
  } catch (error) {
    console.error(`refresh: costs failed: ${error.message}`);
    failed = true;
  }
  if ((await steps.build(options)) !== 0) failed = true;
  return failed ? 1 : 0;
}

function renderLimitsLine(limits) {
  const codex = limits.codex?.windows?.map((w) => `${w.label} ${w.usedPercent}%`).join(', ');
  const go = limits.subscription?.goManual?.windows
    ?.filter((w) => Date.parse(w.resetsAt) > Date.parse(limits.measuredAt))
    .map((w) => `${w.label} ${w.usedPercent}%`).join(', ');
  const c = limits.claude;
  const record = c.record5h.tokens ? `${Math.round((c.window5h.tokens / c.record5h.tokens) * 100)}% of record` : 'no record';
  return `  limits: codex ${codex || '—'} · go account ${go || '—'}`
    + ` · claude 5h ${c.window5h.tokens} work tokens (${record}${c.reference ? `, ref ${c.reference.source}` : ', no plan reference'})`
    + `${limits.error ? ` · ${limits.error}` : ''}`;
}

function renderCostTotals(ledger) {
  const sums = ledger.rows.reduce((total, row) => {
    for (const key of ['input_tokens', 'cache_write_tokens', 'cache_read_tokens', 'output_tokens', 'reasoning_tokens', 'unknown_tokens']) {
      total[key] += Number(row[key]) || 0;
    }
    return total;
  }, { input_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0, reasoning_tokens: 0, unknown_tokens: 0 });
  return `  tokens: entrada ${sums.input_tokens}, escritura caché ${sums.cache_write_tokens}, `
    + `lectura caché ${sums.cache_read_tokens}, salida ${sums.output_tokens}, `
    + `razonamiento ${sums.reasoning_tokens}, sin desglose ${sums.unknown_tokens}`;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    switch (options.command) {
      case 'help': console.log(USAGE); return 0;
      case 'sync': return await commandSync(options);
      case 'stars': return await commandBuild(options, { withStars: true });
      case 'costs': return commandCosts(options);
      case 'refresh': return await commandRefresh(options);
      default: return await commandBuild(options);
    }
  } catch (error) {
    console.error(`projects: ${error.message}`);
    return 1;
  }
}

// Importable for tests: run only when invoked directly.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
