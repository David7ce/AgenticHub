// data.mjs — what the Equipo tab shows, read at build time.
//
// Five sources; nothing here writes to them:
//   roles      agent-hub/roles/lead (the lead's settings and its subagents) and
//              models.json (the default OpenCode model);
//   tasks      `hubctl tasks list --json`, the same queue the lead works;
//   runs       workspaces-panel/logs/runs.jsonl, the audit line of every run;
//   lead usage the lead's Claude Code transcripts (usage fields only);
//   mcp        the MCP servers each client has configured (names and transport only).
// A missing source leaves its part empty with the reason; the build never fails.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { PROJECTS_DIR } from '../../core/paths.mjs';
import { LEAD_PARKED } from '../../core/local.mjs';

export const HUB_DIR = join(dirname(PROJECTS_DIR), 'agent-hub');
export const RUN_LOG = join(PROJECTS_DIR, 'logs', 'runs.jsonl');
export const CLAUDE_PROJECTS = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
export const TASK_STATES = ['queued', 'running', 'review', 'done', 'blocked', 'cancelled'];
/** Open states stay on the page until closed; closed rows only for a day. */
export const OPEN_STATES = ['queued', 'running', 'review', 'blocked'];
export const CLOSED_WINDOW_MS = 24 * 3_600_000;
/** The worker ladder of `hubctl tasks run --sandbox` (task-escalation.mjs): cheap first, Sonnet last. */
export const WORKER_ROLES = ['opencode', 'haiku', 'sonnet'];

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** `key: value` lines of a Markdown front matter block. */
export function frontmatter(text) {
  const match = String(text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const out = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (pair) out[pair[1]] = pair[2].trim();
  }
  return out;
}

/** The OpenCode model `--sandbox` uses when a task names none (tier `default`). */
export function defaultModel(catalog, agent) {
  return (catalog?.models ?? []).find((m) => m.agent === agent && m.tier === 'default' && m.enabled !== false)?.id ?? null;
}

/** The org chart: lead, its subagents and the worker ladder, from the role's own files. */
export function readRoles(hubDir = HUB_DIR) {
  const leadDir = join(hubDir, 'roles', 'lead');
  let leadModel = null;
  try { leadModel = readJson(join(leadDir, '.claude', 'settings.json')).model ?? null; } catch { /* role not set up */ }
  const helpers = [];
  try {
    for (const name of readdirSync(join(leadDir, '.claude', 'agents')).filter((n) => n.endsWith('.md')).sort()) {
      const meta = frontmatter(readFileSync(join(leadDir, '.claude', 'agents', name), 'utf8'));
      helpers.push({ name: meta.name || basename(name, '.md'), model: meta.model || null, description: meta.description || '' });
    }
  } catch { /* no subagents */ }
  let catalog = null;
  try { catalog = readJson(join(hubDir, 'models.json')); } catch { /* no catalog */ }
  return {
    available: existsSync(leadDir),
    lead: { model: leadModel ?? 'opus', fallback: 'sonnet', effort: 'medium' },
    helpers,
    workers: [
      { role: 'opencode', agent: 'opencode', model: defaultModel(catalog, 'opencode'), use: 'default' },
      { role: 'haiku', agent: 'claude', model: 'haiku', use: 'mechanical' },
      { role: 'sonnet', agent: 'claude', model: 'sonnet', use: 'escalation' },
    ],
  };
}

/** Which rung a run or task belongs to: OpenCode, or Claude by model family. */
export function roleOf({ agent, model } = {}) {
  if (agent !== 'claude') return agent || 'unknown';
  const family = String(model ?? '').toLowerCase().match(/haiku|sonnet|opus|fable/);
  return family ? family[0] : 'claude';
}

/** Queue runs (lines with a taskId) from the last `days` days; bad lines are skipped. */
export function readRuns(path = RUN_LOG, { now = new Date(), days = 30 } = {}) {
  let text = '';
  try { text = readFileSync(path, 'utf8'); } catch { return []; }
  const since = now.getTime() - days * 86_400_000;
  const runs = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    const time = Date.parse(row?.time);
    if (!row?.taskId || !Number.isFinite(time) || time < since) continue;
    runs.push(row);
  }
  return runs;
}

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

const OUTCOME = { ok: 'ok', completed: 'ok', failed: 'failed', timeout: 'failed', error: 'failed', denied: 'blocked', rejected: 'blocked' };

/**
 * Per role: runs, outcomes, median time, tokens and money. Claude on the
 * subscription logs a list price (`listCostUsd`), which is not money spent, so
 * it is kept apart from `cost`.
 */
export function summarizeRuns(runs) {
  const byRole = {};
  for (const run of runs) {
    const role = roleOf(run);
    const r = byRole[role] ??= { role, runs: 0, ok: 0, failed: 0, blocked: 0, durations: [], tokens: 0, cost: 0, listCost: 0, lastAt: null };
    r.runs += 1;
    const outcome = OUTCOME[run.status];
    if (outcome) r[outcome] += 1;
    if (Number.isFinite(run.durationMs)) r.durations.push(run.durationMs);
    const usage = run.usage ?? {};
    r.tokens += (Number(usage.input_tokens) || 0) + (Number(usage.output_tokens) || 0);
    const cost = typeof run.cost === 'number' ? run.cost : run.cost?.amount;
    if (Number.isFinite(cost)) r.cost += cost;
    if (Number.isFinite(run.listCostUsd)) r.listCost += run.listCostUsd;
    if (!r.lastAt || run.time > r.lastAt) r.lastAt = run.time;
  }
  for (const r of Object.values(byRole)) {
    r.medianMs = median(r.durations);
    delete r.durations;
  }
  return byRole;
}

/** `hubctl tasks list --json`; a failure returns no tasks and the reason. */
export function readTasks({ hubDir = HUB_DIR, limit = 200, run = spawnSync } = {}) {
  const hubctl = join(hubDir, 'hubctl', 'hubctl.mjs');
  if (!existsSync(hubctl)) return { tasks: [], error: 'agent-hub not found' };
  const result = run(process.execPath, [hubctl, 'tasks', 'list', '--json', '--limit', String(limit)], {
    cwd: hubDir, encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    return { tasks: [], error: (result.error?.message || result.stderr || `exit ${result.status}`).trim().split('\n')[0].slice(0, 200) };
  }
  try { return { tasks: JSON.parse(result.stdout || '[]'), error: null }; }
  catch (error) { return { tasks: [], error: `bad JSON from hubctl: ${error.message}` }; }
}

/**
 * Counts by state and the rows worth showing, without prompts: the page names a
 * task, its repo and its rung, never what was asked. Open work is always listed;
 * a closed row only while it is fresh, so the tab reads clean after a run and
 * the history stays in hub.db, the evidence files and the JOURNAL.
 */
export function summarizeTasks(tasks, { limit = 40, now = new Date(), closedWithinMs = CLOSED_WINDOW_MS } = {}) {
  const counts = Object.fromEntries(TASK_STATES.map((s) => [s, 0]));
  for (const task of tasks) if (task.state in counts) counts[task.state] += 1;
  const since = now.getTime() - closedWithinMs;
  const closedAt = (task) => {
    const at = Date.parse(task.finished_at ?? task.created_at);
    return Number.isFinite(at) ? at : null;
  };
  const visible = tasks.filter((task) => OPEN_STATES.includes(task.state) || (closedAt(task) ?? -Infinity) >= since);
  const rows = [...visible]
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, limit)
    .map((task) => ({
      id: task.id,
      title: String(task.title ?? '').slice(0, 120),
      repo: String(task.repo ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop(),
      role: roleOf(task),
      state: task.state,
      attempts: task.attempts ?? 0,
      escalated: /\n--- Escalada /.test(String(task.prompt ?? '')),
      needsOwner: task.state === 'blocked' && /^needs owner/.test(String(task.error ?? '')),
      createdAt: task.created_at ?? null,
      finishedAt: task.finished_at ?? null,
    }));
  const needsOwner = tasks.filter((t) => t.state === 'blocked' && /^needs owner/.test(String(t.error ?? ''))).length;
  const escalated = tasks.filter((t) => /\n--- Escalada /.test(String(t.prompt ?? ''))).length;
  return {
    counts,
    total: tasks.length,
    shown: visible.length,
    hiddenClosed: tasks.length - visible.length,
    waitingOwner: counts.review + needsOwner,
    escalated,
    rows,
  };
}

/** Claude Code's folder name for a working directory: every non-alphanumeric becomes `-`. */
export function claudeProjectDir(cwd) {
  return String(cwd).replace(/[^A-Za-z0-9]/g, '-');
}

const LEAD_ROLE = 'lead';

/**
 * The lead's own spend, from its Claude Code transcripts (the folder of
 * roles/lead): the lead's sessions and, under `<session>/subagents`, each
 * subagent run, named by its `.meta.json` agentType. Only usage fields are read,
 * never message text. Streamed snapshots repeat, so messages are deduped by
 * session + message id, as in the usage collector. It is a Pro subscription:
 * tokens, not money.
 */
export function readLeadUsage({ hubDir = HUB_DIR, projectsDir = CLAUDE_PROJECTS, now = new Date(), days = 30 } = {}) {
  const want = claudeProjectDir(join(hubDir, 'roles', 'lead')).toLowerCase();
  let dir = null;
  try { dir = readdirSync(projectsDir).find((name) => name.toLowerCase() === want) ?? null; } catch { /* no Claude history */ }
  if (!dir) return { available: false, roles: {} };
  const root = join(projectsDir, dir);
  const files = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.jsonl')) files.push({ path: join(root, entry.name), role: LEAD_ROLE });
    if (!entry.isDirectory()) continue;
    const sub = join(root, entry.name, 'subagents');
    let names = [];
    try { names = readdirSync(sub); } catch { continue; }
    for (const name of names.filter((n) => n.endsWith('.jsonl'))) {
      let role = 'subagent';
      try { role = readJson(join(sub, name.replace(/\.jsonl$/, '.meta.json'))).agentType || role; } catch { /* no meta */ }
      files.push({ path: join(sub, name), role });
    }
  }
  const since = now.getTime() - days * 86_400_000;
  const messages = new Map();
  for (const file of files) {
    let text = '';
    try { text = readFileSync(file.path, 'utf8'); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      if (!line.includes('"usage"')) continue;
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      const message = record?.message;
      const usage = message?.usage;
      const time = Date.parse(record?.timestamp);
      if (!usage || !message.model || message.model === '<synthetic>' || !Number.isFinite(time) || time < since) continue;
      const id = message.id || record.requestId;
      if (!id) continue;
      const session = record.sessionId || basename(file.path, '.jsonl');
      messages.set(`${file.role}\u001f${session}\u001f${id}`, { role: file.role, session, model: message.model, usage, time });
    }
  }
  const roles = {};
  for (const m of messages.values()) {
    const r = roles[m.role] ??= { role: m.role, sessions: new Set(), messages: 0, models: new Set(), tokens: 0, cacheRead: 0, lastAt: null };
    r.sessions.add(m.session);
    r.models.add(m.model);
    r.messages += 1;
    r.tokens += (Number(m.usage.input_tokens) || 0) + (Number(m.usage.output_tokens) || 0)
      + (Number(m.usage.cache_creation_input_tokens) || 0);
    r.cacheRead += Number(m.usage.cache_read_input_tokens) || 0;
    const at = new Date(m.time).toISOString();
    if (!r.lastAt || at > r.lastAt) r.lastAt = at;
  }
  for (const r of Object.values(roles)) {
    r.sessions = r.sessions.size;
    r.models = [...r.models].sort();
  }
  return { available: true, roles };
}

/** The first `key = value` of a TOML table body, as written (quotes included). */
const tomlValue = (body, key) => body.match(new RegExp(`^${key}\\s*=\\s*(.+?)\\s*$`, 'm'))?.[1] ?? null;

/** `[mcp_servers.NAME]` tables of a Codex config: name, transport and whether it is switched off. Sub-tables (`.env`) are skipped. */
export function parseCodexMcp(text) {
  const out = [];
  const parts = String(text ?? '').split(/^\[(.+?)\]\s*$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const header = parts[i].match(/^mcp_servers\.(?:"([^"]+)"|([^."]+))$/);
    if (!header) continue;
    const body = parts[i + 1] ?? '';
    out.push({
      name: header[1] ?? header[2],
      transport: tomlValue(body, 'url') ? 'remote' : tomlValue(body, 'command') ? 'local' : null,
      enabled: tomlValue(body, 'enabled') !== 'false',
    });
  }
  return out;
}

/** The server table of an OpenCode config: `mcp.servers` (this repo) or the usual `mcp` map. */
export function parseOpenCodeMcp(config) {
  const table = config?.mcp?.servers && typeof config.mcp.servers === 'object' ? config.mcp.servers : config?.mcp;
  return Object.entries(table && typeof table === 'object' ? table : {})
    .filter(([, spec]) => spec && typeof spec === 'object' && !Array.isArray(spec) && (spec.type || spec.command || spec.url))
    .map(([name, spec]) => ({
      name,
      transport: spec.type === 'remote' || spec.url ? 'remote' : 'local',
      enabled: spec.enabled !== false,
    }));
}

/** Claude Code servers: `type` http/sse or a `url` is remote, anything else runs a command. */
function claudeMcp(map, scope) {
  return Object.entries(map && typeof map === 'object' ? map : {}).map(([name, spec]) => ({
    name,
    scope,
    transport: spec?.url || ['http', 'sse'].includes(spec?.type) ? 'remote' : 'local',
    enabled: true,
  }));
}

/**
 * The MCP servers each client has configured, one row per name with the clients
 * that carry it. Only names, transport and scope are read: never commands,
 * arguments, URLs, headers or environment, which is where tokens live. These are
 * the files, not the live connection: `/mcp` (Claude Code) and `hubctl doctor`
 * show whether each one answers.
 */
export function readMcp({ home = homedir(), claudeDir = process.env.CLAUDE_CONFIG_DIR || null, hubRoot = dirname(HUB_DIR), codexDir = join(home, '.codex'), openCodeDir = join(home, '.config', 'opencode') } = {}) {
  const found = { claude: [], opencode: [], codex: [] };
  const tryRead = (read) => { try { return read(); } catch { return null; } };
  const claudeJson = tryRead(() => readJson(join(claudeDir || home, '.claude.json')));
  if (claudeJson) {
    found.claude.push(...claudeMcp(claudeJson.mcpServers, 'user'));
    for (const project of Object.values(claudeJson.projects ?? {})) found.claude.push(...claudeMcp(project?.mcpServers, 'project'));
  }
  // Each project Claude Code knows can carry a `.mcp.json` (the music workspace's `daw`, for one); AgenticHub's own counts too.
  const projectRoots = new Set([hubRoot, ...Object.keys(claudeJson?.projects ?? {})]);
  for (const root of projectRoots) {
    const projectFile = tryRead(() => readJson(join(root, '.mcp.json')));
    if (projectFile) found.claude.push(...claudeMcp(projectFile.mcpServers, 'project'));
  }
  // Plugins can ship their own server (a `.mcp.json` or `mcpServers` in plugin.json).
  const installed = tryRead(() => readJson(join(claudeDir || join(home, '.claude'), 'plugins', 'installed_plugins.json')));
  for (const entries of Object.values(installed?.plugins ?? installed ?? {})) {
    for (const entry of Array.isArray(entries) ? entries : [entries]) {
      if (!entry?.installPath) continue;
      const bundle = tryRead(() => readJson(join(entry.installPath, '.mcp.json')))
        ?? tryRead(() => readJson(join(entry.installPath, '.claude-plugin', 'plugin.json')))
        ?? tryRead(() => readJson(join(entry.installPath, 'plugin.json')));
      found.claude.push(...claudeMcp(bundle?.mcpServers ?? (bundle && !bundle.name ? bundle : null), 'plugin'));
    }
  }
  for (const file of [join(hubRoot, 'opencode.json'), join(openCodeDir, 'opencode.json')]) {
    const config = tryRead(() => readJson(file));
    if (config) found.opencode.push(...parseOpenCodeMcp(config).map((s) => ({ ...s, scope: file.startsWith(hubRoot) ? 'project' : 'user' })));
  }
  const codex = tryRead(() => readFileSync(join(codexDir, 'config.toml'), 'utf8'));
  if (codex) found.codex.push(...parseCodexMcp(codex).map((s) => ({ ...s, scope: 'user' })));

  const byName = new Map();
  for (const [client, list] of Object.entries(found)) {
    for (const s of list) {
      const row = byName.get(s.name) ?? { name: s.name, transport: s.transport, clients: {} };
      const cell = row.clients[client] ??= { scopes: [], enabled: true };
      if (!cell.scopes.includes(s.scope)) cell.scopes.push(s.scope);
      if (s.enabled === false) cell.enabled = false;
      byName.set(s.name, row);
    }
  }
  const servers = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { available: servers.length > 0, servers, clients: Object.keys(found).filter((c) => found[c].length) };
}

/** Everything the page needs, from the real sources. */
export function readTeam({ hubDir = HUB_DIR, runLog = RUN_LOG, projectsDir = CLAUDE_PROJECTS, now = new Date(), days = 30, leadParked = LEAD_PARKED } = {}) {
  const { tasks, error } = readTasks({ hubDir });
  return {
    days,
    roles: readRoles(hubDir),
    leadParked,
    runs: summarizeRuns(readRuns(runLog, { now, days })),
    leadUsage: readLeadUsage({ hubDir, projectsDir, now, days }),
    queue: summarizeTasks(tasks, { now }),
    tasksError: error,
    mcp: readMcp(),
  };
}
