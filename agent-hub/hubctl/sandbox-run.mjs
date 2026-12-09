// sandbox-run.mjs -- `hubctl tasks run --sandbox`: one task, one Docker
// Sandboxes (sbx) microVM.
//
// The worktree stays on the host, exactly as for an ACP run, so report,
// accept and reject do not change. The sandbox mounts only that worktree
// (read-write) and the repository's git dir (read-only): the agent can read
// `git status/diff/log` but cannot commit or move a branch; `tasks accept
// --commit` does that on the host after review. The grant in consent.json is
// checked first, unchanged: the sandbox only narrows what a granted run can
// reach, it never widens a grant. Evidence: docs/benchmarks/sbx-probe-2026-12-06.md.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONSENT_PATH, testConsent } from '../acp/consent.mjs';
import { LOG_PATH } from '../acp/hub-env.mjs';
import { nowIso, writeLog } from '../acp/run-record.mjs';
import { spentTodayAll, spentTokensToday } from '../acp/spend-estimate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SBX = process.env.HUB_SBX_PATH ??
  join(process.env.LOCALAPPDATA ?? '', 'DockerSandboxes', 'bin', 'sbx.exe');
export const SANDBOX_AGENTS = ['claude', 'opencode'];
const PROMPT_IN_GUEST = '/tmp/hub-prompt.md';

/** `D:\a\b` -> `/d/a/b`, the path sbx mounts a Windows folder at; POSIX paths unchanged. */
export function toGuestPath(path) {
  const text = String(path);
  const drive = /^([A-Za-z]):[\\/]?(.*)$/.exec(text);
  if (!drive) return text.replace(/\\/g, '/');
  const rest = drive[2].replace(/\\/g, '/').replace(/\/+$/, '');
  return `/${drive[1].toLowerCase()}${rest ? `/${rest}` : ''}`;
}

/** Newest `agentichub/<agent>:<tag>` in `sbx template ls` output, or null. */
export function pickTemplate(lsText, agent) {
  const tags = [];
  for (const line of String(lsText).split(/\r?\n/)) {
    const [repo, tag] = line.trim().split(/\s+/);
    if (tag && repo.replace(/^docker\.io\//, '') === `agentichub/${agent}`) tags.push(tag);
  }
  tags.sort();
  return tags.length ? `agentichub/${agent}:${tags.at(-1)}` : null;
}

/** A valid sbx name (2–63 chars, letters, digits, hyphens) for one task. */
export function sandboxName(taskId) {
  const tail = String(taskId).replace(/^t-/, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return `task-${tail}`.slice(0, 63).replace(/-+$/, '');
}

/** The worktree's own git dir, from its `.git` file (`gitdir: ...`). */
export function gitDirOf(tree, read = readFileSync) {
  const text = read(join(tree, '.git'), 'utf8');
  const match = /^gitdir:\s*(.+?)\s*$/m.exec(text);
  if (!match) throw new Error(`${tree} is not a linked worktree (no gitdir line in .git)`);
  return isAbsolute(match[1]) || /^[A-Za-z]:[\\/]/.test(match[1]) ? match[1] : resolve(tree, match[1]);
}

/** The default model of an agent in models.json (tier "default", enabled), or null. */
export function defaultModel(agent, catalog = null) {
  let data = catalog;
  if (!data) {
    try { data = JSON.parse(readFileSync(join(HERE, '..', 'models.json'), 'utf8')); } catch { return null; }
  }
  const hit = (data.models ?? []).find((m) => m.agent === agent && m.tier === 'default' && m.enabled !== false);
  return hit?.id ?? null;
}

const SAFE_MODEL = /^[A-Za-z0-9._\/:#-]+$/;

/**
 * The task prompt plus what this mode changes. Templates already say not to
 * commit; this repeats it because here `.git` is mounted read-only, so the
 * worker leaves its changes uncommitted and the owner commits them on accept.
 */
export const SANDBOX_NOTE = 'Modo sandbox: `.git` es de solo lectura. No hagas commit (aunque las instrucciones lo pidan): deja los cambios sin commit en el directorio actual; el dueño hace el commit al aceptar. Usa `python3`, no `python`.';

export function sandboxPrompt(prompt) {
  return `${String(prompt ?? '').trimEnd()}

${SANDBOX_NOTE}
`;
}

/** The shell command run inside the guest; the prompt waits in PROMPT_IN_GUEST. */
export function agentCommand(agent, model) {
  if (model != null && !SAFE_MODEL.test(model)) throw new Error(`model id has characters a shell would read: ${model}`);
  if (agent === 'claude') {
    return `claude -p --dangerously-skip-permissions --output-format json${model ? ` --model ${model}` : ''} < ${PROMPT_IN_GUEST}`;
  }
  if (agent === 'opencode') {
    if (!model) throw new Error('opencode needs a model (task --model, or a default in models.json)');
    return `opencode run --auto -m ${model} "$(cat ${PROMPT_IN_GUEST})"`;
  }
  throw new Error(`no sandbox runner for agent ${agent} (have: ${SANDBOX_AGENTS.join(', ')})`);
}

/**
 * What the agent said, in the shape buildReport reads ({ status, text, model,
 * error }). Claude's JSON carries a list-price figure; on a subscription that is
 * not money spent, so it is kept as listCostUsd and never as cost.
 */
export function parseAgentOutput(agent, stdout, code) {
  const text = String(stdout ?? '').trim();
  if (agent === 'claude') {
    const start = text.lastIndexOf('\n{') >= 0 ? text.lastIndexOf('\n{') + 1 : text.indexOf('{');
    try {
      const json = JSON.parse(text.slice(start));
      const failed = json.is_error === true || json.subtype !== 'success';
      return {
        ok: code === 0 && !failed,
        status: code === 0 && !failed ? 'ok' : 'failed',
        text: String(json.result ?? ''),
        model: Object.keys(json.modelUsage ?? {})[0] ?? null,
        stopReason: json.terminal_reason ?? json.subtype ?? null,
        listCostUsd: Number.isFinite(json.total_cost_usd) ? json.total_cost_usd : null,
        error: failed ? String(json.result ?? json.subtype ?? 'claude reported an error').slice(0, 500) : null,
      };
    } catch {
      return { ok: false, status: 'failed', text: text.slice(-4000), error: 'claude printed no JSON result' };
    }
  }
  return { ok: code === 0, status: code === 0 ? 'ok' : 'failed', text: text.slice(-4000), error: code === 0 ? null : `exit ${code}` };
}

/** Arguments for `sbx create`: the worktree first (the primary workspace must be writable), the git dir read-only. */
export function createArgs({ name, agent, template, tree, commonDir, cpus = 2, memory = '4g' }) {
  return ['--no-input', 'create', '--name', name, '--cpus', String(cpus), '--memory', String(memory),
    '-t', template, '--pull', 'never', agent, tree, `${commonDir}:ro`];
}

function sbx(args, { timeout = 120_000 } = {}) {
  const r = spawnSync(SBX, args, { encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function execWithTimeout(args, timeoutMs, onTimeout) {
  return new Promise((done) => {
    const child = spawn(SBX, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    const timer = setTimeout(() => { timedOut = true; onTimeout(); child.kill(); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); done({ code: 1, stdout, stderr: `${stderr}${e.message}`, timedOut }); });
    child.on('close', (code) => { clearTimeout(timer); done({ code: code ?? 1, stdout, stderr, timedOut }); });
  });
}

/**
 * Run one claimed task in a fresh sandbox. Returns what runOneTask needs:
 * { code, stdout, stderr, result } with result shaped like hub-acp's.
 */
export async function runInSandbox({ task, tree, commonDir, opts }) {
  const started = Date.now();
  const time = nowIso();
  const agent = task.agent;
  const audit = (fields) => writeLog({ time, agent, transport: 'sbx', taskId: task.id, cwd: tree, ...fields });
  const refuse = (status, reason) => {
    audit({ status, reason });
    return { code: 1, stdout: '', stderr: reason, result: { ok: false, status, error: reason } };
  };

  if (!SANDBOX_AGENTS.includes(agent)) return refuse('rejected', `no sandbox runner for ${agent} (have: ${SANDBOX_AGENTS.join(', ')})`);
  const consent = testConsent(agent, CONSENT_PATH, {
    permission: 'allow-all',
    cwd: tree,
    budget: task.budget ?? opts.budget,
    spentToday: spentTodayAll(agent, LOG_PATH),
    spentTokensToday: spentTokensToday(agent),
  });
  if (!consent.ok) return refuse('denied', `consent: ${consent.reason}`);

  const listed = sbx(['template', 'ls']);
  const template = pickTemplate(listed.out, agent);
  if (!template) return refuse('rejected', `no agentichub/${agent} template: run tools/sbx/template.ps1 -Agent ${agent}`);
  const model = task.model ?? defaultModel(agent);
  let command;
  try { command = agentCommand(agent, model); } catch (error) { return refuse('rejected', error.message); }

  const name = sandboxName(task.id);
  const gitDir = gitDirOf(tree);
  const scratch = mkdtempSync(join(tmpdir(), 'hub-sbx-'));
  const promptFile = join(scratch, 'prompt.md');
  writeFileSync(promptFile, sandboxPrompt(task.prompt), 'utf8');
  try {
    const created = sbx(createArgs({ name, agent, template, tree, commonDir, cpus: opts.sandboxCpus, memory: opts.sandboxMemory }), { timeout: 300_000 });
    if (created.code !== 0) return refuse('rejected', `sbx create failed: ${created.out.trim().split('\n').at(-1)}`);
    const copied = sbx(['--no-input', 'cp', promptFile, `${name}:${PROMPT_IN_GUEST}`]);
    if (copied.code !== 0) return refuse('rejected', `sbx cp failed: ${copied.out.trim().split('\n').at(-1)}`);

    const run = await execWithTimeout([
      '--no-input', 'exec',
      '-e', `GIT_DIR=${toGuestPath(gitDir)}`,
      '-e', `GIT_WORK_TREE=${toGuestPath(tree)}`,
      // No __pycache__ left in the worktree for accept's `git add -A` to pick up.
      '-e', 'PYTHONDONTWRITEBYTECODE=1',
      '-w', toGuestPath(tree),
      name, 'sh', '-c', command,
    ], opts.timeout, () => sbx(['--no-input', 'stop', name]));

    const parsed = parseAgentOutput(agent, run.stdout, run.code);
    const result = run.timedOut
      ? { ...parsed, ok: false, status: 'timeout', error: `stopped after ${opts.timeout} ms (sandbox stopped)` }
      : parsed;
    result.model = result.model ?? model;
    audit({
      status: result.status, model: result.model, sandbox: name, template,
      durationMs: Date.now() - started, exitCode: run.code, listCostUsd: result.listCostUsd ?? null,
      ...(result.error ? { reason: result.error } : {}),
    });
    return { code: result.ok ? 0 : (run.code || 1), stdout: run.stdout, stderr: run.stderr, result };
  } finally {
    // The sandbox is disposable; the worktree on the host keeps the work.
    sbx(['--no-input', 'rm', '--force', name]);
    rmSync(scratch, { recursive: true, force: true });
  }
}
