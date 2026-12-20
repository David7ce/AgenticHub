// claim.mjs — an interactive agent session reserves a Git repository so hub
// runs and task operations do not write over its work.
//
// Unlike acp/tree-lock.mjs (one lock per hub run process), a claim belongs to
// a named agent session and expires CLAIM_TTL_MS after the last `claim` call.
// There is no PID check: editor hooks run short-lived processes, so the same
// session refreshes its claim after each edit.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalizeTree } from '../../acp/consent.mjs';
import { treeScope } from '../../acp/tree-lock.mjs';
import { RESULTS_DIR } from '../common.mjs';

export const CLAIM_TTL_MS = 30 * 60 * 1000;
export const CLAIMS_DIR = join(RESULTS_DIR, 'claims');

// Same canonical key idea as tree-lock's lockPathFor, but keyed on the main
// worktree root so linked worktrees and subfolders share one claim file.
function claimPathForRepo(claimsDir, repo) {
  const key = normalizeTree(repo).replace(/[\\/:]+/g, '_').replace(/^_+/, '');
  return join(claimsDir, `${key}.claim`);
}

export function claimPathFor(claimsDir, cwd) {
  const info = resolveRepo(cwd);
  return claimPathForRepo(claimsDir, info?.repo ?? cwd);
}

/**
 * Resolve the repository a directory belongs to. Returns null outside Git so
 * `claim` can stay a silent no-op. A linked worktree maps to its main checkout
 * through the shared git dir; subfolders already map through treeScope.
 */
export function resolveRepo(cwd) {
  const base = resolve(cwd);
  let scope;
  try {
    scope = treeScope(base);
  } catch {
    return null;
  }
  const common = spawnSync('git', ['-C', scope, 'rev-parse', '--git-common-dir'], {
    encoding: 'utf8', windowsHide: true, timeout: 5000,
  });
  if (common.error || common.status !== 0) return null;
  const raw = String(common.stdout ?? '').trim();
  if (!raw) return null;
  const commonDir = normalizeTree(resolve(scope, raw));
  const repo = basename(commonDir).toLowerCase() === '.git'
    ? normalizeTree(dirname(commonDir))
    : commonDir;
  return { repo, scope: normalizeTree(scope), commonDir };
}

function readClaimFile(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, record: null, malformed: false };
    return { exists: true, record: null, malformed: true };
  }
  try {
    const record = JSON.parse(text);
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      return { exists: true, record: null, malformed: true };
    }
    return { exists: true, record, malformed: false };
  } catch {
    return { exists: true, record: null, malformed: true };
  }
}

function claimExpiry(record) {
  if (typeof record?.expiresAt === 'number') return record.expiresAt;
  if (typeof record?.expiresAt === 'string') return Date.parse(record.expiresAt);
  const stamp = record?.updatedAt ?? record?.refreshedAt ?? record?.claimedAt ?? record?.startedAt;
  if (typeof stamp === 'number') return stamp + CLAIM_TTL_MS;
  if (typeof stamp === 'string') {
    const ms = Date.parse(stamp);
    return Number.isFinite(ms) ? ms + CLAIM_TTL_MS : NaN;
  }
  return NaN;
}

export function isClaimLive(record, now = Date.now()) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const expires = claimExpiry(record);
  return Number.isFinite(expires) && expires > now;
}

function writeClaim(path, record) {
  const temp = join(dirname(path), `.${basename(path)}.${process.pid}.${Date.now()}.tmp`);
  try {
    writeFileSync(temp, JSON.stringify(record), { encoding: 'utf8' });
    renameSync(temp, path);
  } catch (error) {
    try { rmSync(temp, { force: true }); } catch {}
    // Windows can refuse replacing a file that another reader has open.
    writeFileSync(path, JSON.stringify(record), { encoding: 'utf8' });
  }
}

/**
 * Create or refresh the claim for the repository containing `cwd`.
 * Returns { ok: true, skipped } outside Git, { ok: true, path, claim, repo }
 * on success, or { ok: false, holder, path, repo, malformed? } when another
 * agent already holds a live claim.
 */
export function claimRepo(cwd, { agent, claimsDir = CLAIMS_DIR, now = Date.now() } = {}) {
  const info = resolveRepo(cwd);
  if (!info) return { ok: true, skipped: true };
  if (typeof agent !== 'string' || !agent.trim()) throw new Error('claim needs --agent NAME');
  const path = claimPathForRepo(claimsDir, info.repo);
  mkdirSync(claimsDir, { recursive: true });

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const file = readClaimFile(path);
    if (file.exists) {
      if (file.malformed) {
        return { ok: false, holder: null, malformed: true, path, repo: info.repo };
      }
      if (isClaimLive(file.record, now)) {
        if (file.record.agent !== agent) {
          return { ok: false, holder: file.record, path, repo: info.repo };
        }
        const refreshed = {
          agent,
          cwd: resolve(cwd),
          repo: info.repo,
          claimedAt: file.record.claimedAt ?? now,
          updatedAt: now,
          expiresAt: now + CLAIM_TTL_MS,
        };
        writeClaim(path, refreshed);
        return { ok: true, path, claim: refreshed, repo: info.repo, refreshed: true };
      }
      // Expired: drop it, then race to create the fresh claim with O_EXCL.
      try { unlinkSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      continue;
    }

    const claim = {
      agent,
      cwd: resolve(cwd),
      repo: info.repo,
      claimedAt: now,
      updatedAt: now,
      expiresAt: now + CLAIM_TTL_MS,
    };
    let fd;
    try {
      fd = openSync(path, 'wx');
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    try {
      writeFileSync(fd, JSON.stringify(claim), { encoding: 'utf8' });
    } finally {
      closeSync(fd);
    }
    return { ok: true, path, claim, repo: info.repo };
  }
  return { ok: false, holder: readClaimFile(path).record ?? null, path, repo: info.repo };
}

/** Remove the claim for the repository containing `cwd`, if one exists. */
export function releaseClaim(cwd, { agent = null, claimsDir = CLAIMS_DIR, now = Date.now() } = {}) {
  const info = resolveRepo(cwd);
  if (!info) return { ok: true, skipped: true };
  const path = claimPathForRepo(claimsDir, info.repo);
  const file = readClaimFile(path);
  if (!file.exists) return { ok: true, released: false, path, repo: info.repo };
  if (agent && file.record && isClaimLive(file.record, now) && file.record.agent !== agent) {
    return { ok: false, holder: file.record, path, repo: info.repo };
  }
  if (agent && file.malformed) {
    return { ok: false, holder: null, malformed: true, path, repo: info.repo };
  }
  rmSync(path, { force: true });
  return { ok: true, released: true, path, repo: info.repo };
}

/** The live claim for the repository containing `cwd`, or null. */
export function liveClaimFor(cwd, { claimsDir = CLAIMS_DIR, now = Date.now() } = {}) {
  const info = resolveRepo(cwd);
  if (!info) return null;
  const path = claimPathForRepo(claimsDir, info.repo);
  const file = readClaimFile(path);
  if (!file.exists) return null;
  if (file.malformed) return { malformed: true, agent: null, cwd: null, repo: info.repo, path };
  if (!isClaimLive(file.record, now)) return null;
  return { ...file.record, repo: info.repo, path };
}

/** Live claims under a results claims folder, for `live` and `status`. */
export function readClaims(claimsDir = CLAIMS_DIR, { now = Date.now(), all = false } = {}) {
  if (!existsSync(claimsDir)) return [];
  const rows = [];
  for (const name of readdirSync(claimsDir)) {
    if (!name.endsWith('.claim')) continue;
    const path = join(claimsDir, name);
    const file = readClaimFile(path);
    if (!file.exists) continue;
    if (file.malformed) {
      rows.push({ malformed: true, live: null, agent: null, cwd: null, repo: null, path });
      continue;
    }
    const live = isClaimLive(file.record, now);
    if (!all && !live) continue;
    const updated = file.record.updatedAt ?? file.record.claimedAt ?? file.record.startedAt ?? null;
    const expiresAt = claimExpiry(file.record);
    rows.push({
      ...file.record,
      path,
      live,
      ageMs: typeof updated === 'number' ? now - updated : null,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : null,
    });
  }
  return rows.sort((a, b) => String(a.repo ?? a.cwd ?? '').localeCompare(String(b.repo ?? b.cwd ?? '')));
}

function parseArgs(argv) {
  const args = argv[0] === 'claim' || argv[0] === 'release' ? argv.slice(1) : argv;
  const opts = { cwd: process.cwd(), agent: null, help: false };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    const next = () => {
      if (i + 1 >= args.length) throw new Error(`${arg} needs a value`);
      return args[++i];
    };
    if (arg === '--cwd') opts.cwd = next();
    else if (arg === '--agent') opts.agent = next();
    else if (arg === '-h' || arg === '--help') opts.help = true;
    else throw new Error(`unknown option: ${arg}`);
  }
  return opts;
}

const USAGE = `usage: hubctl claim [--cwd DIR] --agent NAME
       hubctl release [--cwd DIR] [--agent NAME]
`;

export function runClaim(argv) {
  const opts = parseArgs(argv);
  if (opts.help) return process.stdout.write(USAGE);
  const result = claimRepo(opts.cwd, { agent: opts.agent });
  if (result.skipped) return;
  if (!result.ok) {
    if (result.malformed) throw new Error(`unreadable claim file for ${result.repo}: ${result.path}`);
    const who = result.holder?.agent ?? 'another agent';
    throw new Error(`${result.repo} is claimed by ${who} until ${new Date(result.holder?.expiresAt ?? Date.now()).toISOString()}`);
  }
}

export function runRelease(argv) {
  const opts = parseArgs(argv);
  if (opts.help) return process.stdout.write(USAGE);
  const result = releaseClaim(opts.cwd, { agent: opts.agent });
  if (result.skipped) return;
  if (!result.ok) {
    if (result.malformed) throw new Error(`unreadable claim file for ${result.repo}: ${result.path}`);
    const who = result.holder?.agent ?? 'another agent';
    throw new Error(`${result.repo} is claimed by ${who}; pass that --agent to release it`);
  }
}
