#!/usr/bin/env node
// cli.mjs — inventory of the git repos under the workspace root.

import './core/migrate.mjs';
import { initWorkspace } from './core/init.mjs';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { GITHUB_USER, AUTHOR, readUsageExclusions } from './core/local.mjs';
import { addOwnAccounts } from './core/accounts.mjs';
import { collectUsage } from './usage/collectors.mjs';
import { joinExcluded, keepRecords, mergeCostLedger, readCostLedger, splitExcluded } from './usage/ledger.mjs';
import { writeCostLedger } from './usage/report.mjs';
import { limitsForRun } from './usage/limits.mjs';
import { writeShared } from './usage/share.mjs';
import { nativeSnapshots, queryCodexActivity, readOpenCodeStats } from './usage/native.mjs';
import { PROJECTS_DIR, TOOL_DIR, resolveRoot, toDisplayPath, toWindowsPath } from './core/paths.mjs';
import { readOwners, readRemotes, remoteOnlyRows, remotesListedAt, updateRemotes } from './repos/remotes.mjs';
import { applyProjects, readProjects } from './repos/projects.mjs';
import { readHistory, updateHistory } from './repos/history.mjs';
import { activityOf, addActivity, DEFAULT_DEPTH, scanRepos } from './repos/scan.mjs';
import { applyStars, fetchStars, readStarsCache, writeStarsCache } from './repos/stars.mjs';
import { pendingRepos, unchangedSince, pendingText, pushedAfter } from './repos/pending.mjs';
import { syncRepos } from './repos/sync.mjs';
import { readClaudeUsage, readCodexAccountStats, readGoModels, readGoUsage, readOpenAiConnection } from './usage/subscription.mjs';
import { readModelPrices } from './usage/prices.mjs';
import { COSTS_HTML, INDEX_HTML, REPOS_JSON, ROADMAP_HTML, writeSite } from './pages/build.mjs';
import { summarizeHome } from './pages/home/home.mjs';
import { WORKING_DIR } from './pages/shared/notes.mjs';
import { createBoard } from './board/server.mjs';

const USAGE = `workspaces-dashboard — inventory of the git repos under the workspace root

  node workspaces-dashboard/tool/cli.mjs [build] [--root DIR] [--depth N] [--jobs N]
      Scan every repo (state + your commits) and rewrite dist/repos.json,
      dist/index.html, dist/ai-usage.html, dist/roadmap.html,
      dist/calendar.html.
      Offline and read-only.

  node workspaces-dashboard/tool/cli.mjs init
      First run: create working/ (private notes) and local/config.json. Keeps
      every file already there.

  node workspaces-dashboard/tool/cli.mjs status
      What needs commit, push or pull, and nothing else. Asks GitHub only if the
      list is over 3 hours old, and fetches only the clones pushed since their
      last fetch.

  node workspaces-dashboard/tool/cli.mjs sync [NAME...] [--fetch] [--dry-run] [--all] [--jobs N]
      Fetch and fast-forward repos (no names = all). Uncommitted work, unpushed
      commits, no remote or no upstream -> reported and left alone. --fetch
      skips the fast-forward. A repo GitHub lists with no push since its last fetch
      is not fetched; --all fetches every one. Outside Windows, without an
      ssh-agent it goes one repo at a time; --jobs N forces N in parallel.

  node workspaces-dashboard/tool/cli.mjs stars [--refresh] [--max-age DAYS] [build options]
      Refresh GitHub star counts in local/stars.json (network; GITHUB_TOKEN
      raises the limit from 60 to 5,000 requests/hour), then build.

  node workspaces-dashboard/tool/cli.mjs costs [--write] [--root DIR]
      Reconcile local agent token histories into logs/costs.json and
      logs/COSTS.md (local, not in git). Dry-run by default; never stores prompts or responses
      (only Claude Code's own short limit-reached records are matched, by time).
      --write also reads the Go limits (usage/allowance.mjs).

  node workspaces-dashboard/tool/cli.mjs share
      Write into the private notes, to read them outside this machine:
      working/usage.json (quota and tokens per subscription, from the last refresh)
      and working/machines/<this machine>.json (what "status" says). You commit
      and push them with the notes.

  node workspaces-dashboard/tool/cli.mjs board [--port 4390] [--no-open]
      Kanban of working/ROADMAP.md in the browser: create, edit, move and delete tasks.
      Local only; Ctrl+C stops it.

  node workspaces-dashboard/tool/cli.mjs remotes
      List every repository of your GitHub accounts now (needs gh), then build.

  node workspaces-dashboard/tool/cli.mjs refresh [build options]
      costs --write, the GitHub list if a day old, then build: updates every page
      (Repos + IA + Roadmap) in one go. This is what agents run when
      asked to update the Workspaces panel. An optional schedule can run it
      (tool/schedule/).

Options go before or after names; --help prints this.`;

const COMMANDS = new Set(['build', 'sync', 'stars', 'remotes', 'costs', 'refresh', 'status', 'share', 'init', 'board']);

export function parseArgs(argv) {
  const options = {
    command: 'build', commandSet: false, names: [], root: null, depth: DEFAULT_DEPTH, jobs: 8, jobsSet: false,
    fetch: false, dryRun: false, refresh: false, write: false, maxAge: 7, port: 4390, open: true,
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
      case '--all': options.all = true; break;
      case '--fetch': options.fetch = true; break;
      case '--dry-run': options.dryRun = true; break;
      case '--refresh': options.refresh = true; break;
      case '--write': options.write = true; break;
      case '--no-open': options.open = false; break;
      case '--port': options.port = Number(value()); break;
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
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) throw new Error('--port must be a port number');
  return options;
}

/** Serves the kanban until Ctrl+C. */
async function commandBoard({ port, open }) {
  const server = createBoard(WORKING_DIR);
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${port}/`;
  console.log(`ROADMAP board: ${url}  (Ctrl+C stops it)`);
  const [command, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  if (open) spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  await new Promise(() => {});
}

async function commandBuild(options, { withStars = false } = {}) {
  const started = Date.now();
  const history = readHistory();
  addOwnAccounts(history.accounts);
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
  const remoteRows = remoteOnlyRows(rows, readRemotes(), { defaultUser: GITHUB_USER, owners: readOwners() });
  applyProjects([...rows, ...remoteRows], {
    accounts: [GITHUB_USER, ...Object.keys(history.accounts)], mapping: readProjects(), remotes: readRemotes(),
  });
  // What is not cloned here counts too, from the GitHub history.
  const away = remoteRows.map((row) => {
    const entry = history.repos[row.key];
    const found = activityOf(entry?.commits ?? []);
    Object.assign(row, { days: found.days, commits: entry ? entry.total : null });
    return found;
  });
  addActivity(activity, away);

  writeSite(rows, days, {
    root: toDisplayPath(root),
    generatedAt: `${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`,
    author: AUTHOR,
    toolDir: toWindowsPath(TOOL_DIR),
  }, readCostLedger(), activity, remoteRows);
  const commits = days.reduce((sum, d) => sum + Object.values(d).reduce((a, b) => a + b, 0), 0);
  console.log(`wrote ${REPOS_JSON}`);
  console.log(`wrote ${INDEX_HTML}`);
  console.log(`wrote ${COSTS_HTML}`);
  console.log(`wrote ${ROADMAP_HTML}`);
  console.log(`repos: ${rows.length}, working: ${rows.filter((r) => r.working).length}, `
    + `your commits: ${commits} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  return failed ? 1 : 0;
}

async function commandSync(options) {
  if (!existsSync(REPOS_JSON)) throw new Error('dist/repos.json is missing — run: node workspaces-dashboard/tool/cli.mjs build');
  const rows = JSON.parse(readFileSync(REPOS_JSON, 'utf8'));
  // A fresh list from GitHub tells which clones need no fetch; without it, fetch them all.
  const listed = !options.all && !options.dryRun && updateRemotes({ force: true });
  const { summary } = await syncRepos(rows, {
    unchanged: listed ? unchangedSince(readRemotes()) : undefined,
    names: options.names, pull: !options.fetch, dryRun: options.dryRun, parallel: options.jobsSet, jobs: options.jobs,
  });
  return summary.failed ? 1 : 0;
}

async function commandStatus(options) {
  const found = await readPending(options);
  console.log(pendingText(found, remotesListedAt()));
  return 0;
}

/** The same reading for `status` and `share`. */
function readPending(options) {
  updateRemotes({ maxAge: 3 * 60 * 60 * 1000 });
  return pendingRepos({ root: options.root, depth: options.depth, jobs: options.jobs, pushedSince: pushedAfter(readRemotes()) });
}

async function commandShare(options) {
  const { limits, rows } = readCostLedger();
  if (!limits) console.log('no usage readings yet (run refresh first): usage.json is left as it is');
  const usage = limits ? summarizeHome({ usageRows: rows, limits }).usage : null;
  for (const path of writeShared({ usage, found: await readPending(options), dir: WORKING_DIR })) console.log(`wrote ${path}`);
  return 0;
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
  const [goModels, codexActivity, apiPrices] = await Promise.all([readGoModels(), queryCodexActivity(), readModelPrices(ledger.rows)]);
  ledger.limits.native = nativeSnapshots({
    codex: codexActivity, opencode: readOpenCodeStats(), previous: previous?.limits?.native,
  });
  ledger.limits.subscription = {
    apiPrices: apiPrices ?? previous?.limits?.subscription?.apiPrices ?? null,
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

const updateGitHubHistory = () => updateHistory(readRemotes(), { extra: Object.keys(readOwners()) });
async function updateGitHub() {
  updateRemotes();
  await updateGitHubHistory();
}

/** costs --write, then build. Build runs even if costs fails, so Repos stays fresh. */
export async function commandRefresh(options, steps = { costs: commandCosts, remotes: updateGitHub, build: commandBuild }) {
  let failed = false;
  try {
    if ((await steps.costs({ ...options, write: true })) !== 0) failed = true;
  } catch (error) {
    console.error(`refresh: costs failed: ${error.message}`);
    failed = true;
  }
  // The list once a day, then the history of what was pushed; neither throws.
  await steps.remotes?.();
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
  return `  limits: ${codex ? `codex ${codex} · ` : ''}go account ${go || '—'}`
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
      case 'init':
        for (const [status, path] of initWorkspace()) console.log(`${status.padEnd(8)}${path}`);
        return 0;
      case 'sync': return await commandSync(options);
      case 'status': return await commandStatus(options);
      case 'board': return await commandBoard(options);
      case 'stars': return await commandBuild(options, { withStars: true });
      case 'remotes': updateRemotes({ force: true }); await updateGitHubHistory(); return await commandBuild(options);
      case 'costs': return commandCosts(options);
      case 'share': return await commandShare(options);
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
