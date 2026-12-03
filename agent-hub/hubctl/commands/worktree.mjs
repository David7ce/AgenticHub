/**
 * `hubctl worktree` — list agent checkouts; prune the clean ones.
 *
 * A worktree can contain edits, unreferenced commits or an active agent.
 * It looks in the hub's own repository and in every
 * repository named with `--repo PATH` (repeatable): fan-out worktrees live inside the repo they
 * were made from (`<repo>/.git/agent-worktrees/`), e.g. CharStudio.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { removeWorktree, repoInfo, worktreeHasChanges } from "../../acp/worktree.mjs";
import { acquireTreeLock, releaseTreeLock } from "../../acp/tree-lock.mjs";
import { normalizeTree } from "../../acp/consent.mjs";
import { readLocks } from "../live.mjs";
import { INFLIGHT_DIR, LOCKS_DIR, RESULTS_DIR, ROOT } from "../common.mjs";
import { countWorktrees } from "./status.mjs";

/** The repositories to look in: the hub's own, plus every `--repo PATH`. */
export function repoRoots(argv, base = ROOT) {
  const extra = argv.flatMap((arg, i) => (arg === "--repo" && argv[i + 1] ? [resolve(argv[i + 1])] : []));
  return [...new Set([base, ...extra])];
}

/** Agent worktrees of every root, each tagged with its repo. A root that is not a git repository is skipped. */
export function readSessionWorktrees(file = join(RESULTS_DIR, "sessions.json")) {
  let data;
  try { data = JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { return { paths: [], unknown: error.code !== "ENOENT" }; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return { paths: [], unknown: true };
  const paths = [];
  for (const session of Object.values(data)) {
    if (!session || typeof session !== "object" || Array.isArray(session)) return { paths: [], unknown: true };
    if (session.state === "closed") continue;
    if (typeof session.cwd !== "string" || !session.cwd) return { paths: [], unknown: true };
    paths.push(normalizeTree(session.cwd));
    if (session.worktree != null) {
      if (typeof session.worktree.path !== "string" || !session.worktree.path) return { paths: [], unknown: true };
      paths.push(normalizeTree(session.worktree.path));
    }
  }
  return { paths, unknown: false };
}

function referencedBySession(sessions, tree) {
  return sessions.unknown || sessions.paths.some((path) => path === tree || path.startsWith(`${tree}/`));
}

/** Treat unreadable or cross-platform records as unknown, never as proof of safety. */
export function readInflightWorktrees(dir = INFLIGHT_DIR) {
  let names;
  try { names = readdirSync(dir).filter((name) => name.endsWith('.json')); }
  catch (error) { return { paths: [], unknown: error.code !== 'ENOENT' }; }
  const paths = [];
  for (const name of names) {
    let record;
    try { record = JSON.parse(readFileSync(join(dir, name), 'utf8')); }
    catch { return { paths: [], unknown: true }; }
    const cwd = record?.projectCwd ?? record?.cwd;
    if (record?.platform !== process.platform || typeof cwd !== 'string' || !isAbsolute(cwd)
      || (!record.projectCwd && /(?:^|[\\/])agenthub-readonly(?:[\\/]|$)/i.test(cwd))) {
      return { paths: [], unknown: true };
    }
    paths.push(normalizeTree(cwd));
  }
  return { paths, unknown: false };
}

export function agentWorktrees(roots, { locks = readLocks(LOCKS_DIR), sessions = readSessionWorktrees(), inflight = readInflightWorktrees() } = {}) {
  const rows = [];
  const unknownLock = locks.some((lock) => lock.malformed || typeof lock.cwd !== "string");
  const lockedTrees = new Set(locks.filter((lock) => typeof lock.cwd === "string").map((lock) => normalizeTree(lock.cwd)));
  for (const root of roots) {
    const info = repoInfo(root);
    if (!info) {
      process.stderr.write(`hubctl: ${root} is not a git repository, skipped\n`);
      continue;
    }
    const listing = spawnSync("git", ["-C", root, "worktree", "list", "--porcelain"], { encoding: "utf8", windowsHide: true });
    const { agentCheckouts } = countWorktrees(listing.status === 0 ? listing.stdout : "");
    for (const entry of agentCheckouts) {
      let ageDays = null;
      try { ageDays = (Date.now() - statSync(entry.path).mtimeMs) / 86_400_000; } catch { /* gone */ }
      const tree = normalizeTree(entry.path);
      rows.push({ repo: info.root, path: entry.path, dirty: worktreeHasChanges(entry.path), locked: unknownLock || lockedTrees.has(tree), referenced: referencedBySession(sessions, tree), referenceUnknown: sessions.unknown, inflight: referencedBySession(inflight, tree), inflightUnknown: inflight.unknown, ageDays });
    }
  }
  return rows;
}

export function planPrune(rows, { force = false } = {}) {
  const remove = [];
  const keep = [];
  for (const row of rows) {
    if (row.locked || row.referenced || row.inflight || (row.dirty && !force)) keep.push(row);
    else remove.push(row);
  }
  return { remove, keep };
}

/** Hold the shared tree lock and recheck work before removing a checkout. */
export function removeIdleWorktree(repo, path, { force = false, locksDir = LOCKS_DIR, sessionsFile, inflightDir } = {}) {
  const tree = normalizeTree(path);
  const claim = acquireTreeLock(locksDir, tree, { agent: 'hubctl-clean' });
  if (!claim.ok) return false;
  try {
    const sessions = readSessionWorktrees(sessionsFile);
    if (referencedBySession(sessions, tree)) return false;
    if (referencedBySession(readInflightWorktrees(inflightDir), tree)) return false;
    if (!force && worktreeHasChanges(path)) return false;
    return removeWorktree(repo, path);
  } finally {
    releaseTreeLock(locksDir, tree, process.pid, claim);
  }
}

export function ageLabel(days) {
  if (days == null || !Number.isFinite(days)) return "?";
  if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
  return `${Math.round(days)}d`;
}

export async function runWorktree(argv) {
  const asJson = argv.includes("--json");
  const prune = argv.includes("--prune");
  const force = argv.includes("--force");

  const roots = repoRoots(argv);
  if (!roots.some((root) => repoInfo(root))) {
    process.stderr.write("hubctl worktree: none of the given paths is a git repository\n");
    process.exitCode = 1;
    return;
  }
  const rows = agentWorktrees(roots);

  if (prune) {
    const { remove, keep } = planPrune(rows, { force });
    const removed = [];
    const failed = [];
    for (const row of remove) {
      if (removeIdleWorktree(row.repo, row.path, { force })) removed.push(row.path);
      else failed.push(row.path);
    }
    if (asJson) {
      process.stdout.write(JSON.stringify({ removed, kept: keep.map((r) => r.path), failed }, null, 2) + "\n");
      return;
    }
    process.stdout.write(`removed ${removed.length} worktree(s), kept ${keep.length}\n`);
    for (const row of keep) process.stdout.write(`  kept   ${row.path} (${row.locked ? 'tree lock present or unreadable' : row.referenceUnknown ? 'session registry unreadable' : row.referenced ? 'referenced by session' : row.inflight ? 'inflight record present or unreadable' : 'has changes'})\n`);
    for (const path of failed) process.stdout.write(`  failed ${path}\n`);
    return;
  }

  if (asJson) {
    process.stdout.write(JSON.stringify({ worktrees: rows }, null, 2) + "\n");
    return;
  }
  if (!rows.length) {
    process.stdout.write("no agent worktrees\n");
    return;
  }
  process.stdout.write(`agent worktrees · ${rows.length}\n\n`);
  for (const row of rows) {
    process.stdout.write(
      `${(row.locked ? "locked" : row.referenced ? "session" : row.inflight ? "running" : row.dirty ? "dirty" : "clean").padEnd(7)}${ageLabel(row.ageDays).padEnd(5)}${row.path}\n`,
    );
  }
  process.stdout.write("\n--prune removes unreferenced, unlocked worktrees without edits or unreferenced commits; --force also removes changed ones, never locked, inflight or session-referenced ones. --repo PATH looks in another repository too.\n");
}
