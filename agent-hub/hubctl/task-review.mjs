// task-review.mjs -- closing the loop on a task in `review`.
//
//   accept  checks the worktree (clean, or committed with --commit), runs the
//           repo's own tests there, fast-forwards the main checkout's branch to
//           the worktree's commit, copies the ignored artifacts named with
//           --copy, removes the worktree and marks the task done with that
//           evidence. Only a fast-forward: anything else is the owner's merge.
//   reject  appends the review to the prompt and requeues the task; the next
//           run continues in the same worktree, so the earlier work is kept.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize, relative } from 'node:path';
import { detectVerifyCommand, tailLines } from './commands/verify.mjs';
import { CLAIMS_DIR, liveClaimFor } from './commands/claim.mjs';
import { finishTask, getTask, retryTask } from './tasks.mjs';
import { escalationOnReject } from './task-escalation.mjs';

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}

function must(result, what) {
  if (!result.ok) throw new Error(`${what}: ${result.err || result.out || 'git failed'}`);
  return result.out;
}

/** A relative path that stays inside the tree it is resolved against. */
export function safeRelative(path) {
  const text = String(path ?? '').trim();
  if (!text || isAbsolute(text)) return null;
  const clean = normalize(text);
  if (clean === '..' || clean.startsWith(`..${'/'}`) || clean.startsWith('..\\')) return null;
  return clean;
}

function detect(dir) {
  return detectVerifyCommand({
    names: readdirSync(dir),
    readJson: (name) => {
      try { return JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { return null; }
    },
  });
}

/**
 * Accept a task in review. Returns { task, sha, from, verify, copied, evidence }.
 * Throws with the reason when any step refuses; nothing is merged then.
 */
export function acceptTask(db, id, opts = {}) {
  const { commit = null, verify = true, cmd = null, copy = [], timeout = 600_000, evidenceDir, log = () => {}, claimsDir = CLAIMS_DIR, now = Date.now() } = opts;
  const task = getTask(db, id);
  if (!task) throw new Error(`no such task: ${id}`);
  if (task.state !== 'review') throw new Error(`only a task in review can be accepted (is ${task.state})`);
  const tree = task.worktree;
  if (!tree || !existsSync(tree)) throw new Error('the task has no worktree left: nothing to merge (use `tasks done --evidence`)');
  const repo = must(git(['rev-parse', '--show-toplevel'], task.repo), 'main checkout');
  const claim = liveClaimFor(repo, { claimsDir, now });
  if (claim) {
    if (claim.malformed) throw new Error(`the main repo ${repo} has an unreadable claim file: ${claim.path}`);
    throw new Error(`the main repo ${repo} is claimed by ${claim.agent ?? 'another agent'}: release it before accepting`);
  }

  const copies = copy.map((path) => {
    const rel = safeRelative(path);
    if (!rel) throw new Error(`--copy takes a path inside the repo: ${path}`);
    return rel;
  });

  // 1. The worktree has to say exactly what is merged.
  if (git(['status', '--porcelain'], tree).out) {
    if (!commit) throw new Error(`the worktree has uncommitted changes: commit them there, or pass --commit "message" (${tree})`);
    must(git(['add', '-A'], tree), 'git add');
    must(git(['commit', '-q', '-m', commit], tree), 'git commit');
    log(`committed the worktree changes: ${commit}`);
  }
  const sha = must(git(['rev-parse', 'HEAD'], tree), 'worktree HEAD');

  // 2. The main checkout: on a branch, and the worktree builds on it.
  const branch = git(['symbolic-ref', '--quiet', '--short', 'HEAD'], repo);
  if (!branch.ok) throw new Error(`the main checkout is not on a branch: ${repo}`);
  const from = must(git(['rev-parse', 'HEAD'], repo), 'main HEAD');
  if (from === sha) throw new Error('the worktree has no new commits: nothing to merge (use `tasks done --evidence`)');
  if (!git(['merge-base', '--is-ancestor', from, sha], repo).ok) {
    throw new Error(`${branch.out} moved since the task started: rebase the worktree onto it first (git -C "${tree}" rebase ${branch.out})`);
  }

  // 3. The repo's own tests, in the worktree.
  let verified = null;
  if (verify) {
    const found = cmd ? { command: cmd, why: '--cmd' } : detect(tree);
    if (!found) throw new Error('no test command found in the worktree: pass --cmd "..." or --no-verify');
    log(`verify: ${found.command}`);
    const started = Date.now();
    const r = spawnSync(found.command, { cwd: tree, shell: true, encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    verified = { command: found.command, ok: r.status === 0, status: r.status, seconds: (Date.now() - started) / 1000, tail: tailLines(`${r.stdout ?? ''}\n${r.stderr ?? ''}`) };
    if (!verified.ok) throw new Error(`tests failed in the worktree (exit ${r.status}):\n${verified.tail}`);
  }

  // 4. Fast-forward only; git refuses if it would overwrite local changes.
  must(git(['merge', '--ff-only', '-q', sha], repo), `fast-forward ${branch.out}`);
  const copied = [];
  for (const rel of copies) {
    const source = join(tree, rel);
    if (!existsSync(source)) throw new Error(`merged ${sha.slice(0, 8)}, but --copy ${rel} does not exist in the worktree; worktree kept`);
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    cpSync(source, join(repo, rel), { recursive: true, force: true });
    copied.push(rel);
  }

  // 5. Evidence, then the worktree goes.
  const lines = [
    `accepted ${task.id}`,
    `merged ${branch.out} ${from.slice(0, 8)}..${sha.slice(0, 8)} (fast-forward)`,
    ...git(['log', '--oneline', `${from}..${sha}`], repo).out.split('\n').filter(Boolean).map((line) => `  ${line}`),
    verified ? `verify ${verified.command}: PASS in ${verified.seconds.toFixed(1)}s` : 'verify skipped (--no-verify)',
    ...(copied.length ? [`copied ${copied.join(', ')}`] : []),
    '',
    verified?.tail ?? '',
    '',
  ];
  let evidence = lines.slice(0, 4).join(' · ');
  if (evidenceDir) {
    mkdirSync(evidenceDir, { recursive: true });
    evidence = join(evidenceDir, `${task.id}-accept.log`);
    writeFileSync(evidence, lines.join('\n'), 'utf8');
  }
  const removed = git(['worktree', 'remove', '--force', tree], repo).ok;
  const done = finishTask(db, id, { state: 'done', evidence, worktree: removed ? null : tree });
  return { task: done, sha, from, branch: branch.out, verify: verified, copied, evidence, removed };
}

/**
 * Requeue a task with the review appended to its prompt; its worktree stays.
 * With `escalate`, a rejection that would be the third try on the same rung
 * moves the task up the ladder instead (task-escalation.mjs), or to the owner.
 */
export function rejectTask(db, id, reason, { now = new Date(), escalate = false } = {}) {
  const text = String(reason ?? '').trim();
  if (!text) throw new Error('reject needs --reason: what has to change');
  const task = getTask(db, id);
  if (!task) throw new Error(`no such task: ${id}`);
  if (!['review', 'blocked'].includes(task.state)) throw new Error(`only a task in review or blocked can be rejected (is ${task.state})`);
  const stamp = now.toISOString().slice(0, 16).replace('T', ' ');
  const prompt = `${task.prompt.trimEnd()}\n\n--- Review ${stamp} (attempt ${task.attempts}) ---\n` +
    `${text}\nContinue from the work already done in your copy; do not start over.\n`;
  db.prepare('UPDATE tasks SET prompt = ? WHERE id = ?').run(prompt, id);
  if (escalate) {
    const moved = escalationOnReject(db, getTask(db, id), text);
    if (moved) return moved;
  }
  return retryTask(db, id);
}
