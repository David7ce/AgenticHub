// claim.test.mjs — interactive session repository claims: creation,
// refresh/expiry, release, conflict refusal, task warnings and accept gate.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  CLAIM_TTL_MS,
  claimPathFor,
  claimRepo,
  liveClaimFor,
  readClaims,
  releaseClaim,
} from '../commands/claim.mjs';
import { acceptTask } from '../task-review.mjs';
import { addTask, claimNext, finishTask, openTaskDb } from '../tasks.mjs';
import { normalizeTree } from '../../acp/consent.mjs';

const hubctl = fileURLToPath(new URL('../hubctl.mjs', import.meta.url));
const GIT_ENV_KEYS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR'];

// The sandbox shell may carry GIT_DIR for its own worktree; tests create
// unrelated repositories and must resolve them from their paths.
for (const key of GIT_ENV_KEYS) delete process.env[key];

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const key of GIT_ENV_KEYS) delete env[key];
  return env;
}

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
    cwd, encoding: 'utf8', env: cleanEnv(), windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return String(result.stdout ?? '').trim();
}

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'hub-claim-'));
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'core.autocrlf', 'false');
  // acceptTask commits on its own: the repo needs an identity, not only our helper.
  git(repo, 'config', 'user.name', 't');
  git(repo, 'config', 'user.email', 't@example.invalid');
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  const sub = join(repo, 'sub', 'deep');
  mkdirSync(sub, { recursive: true });
  const linked = join(repo, '.git', 'agent-worktrees', 'w1');
  mkdirSync(join(repo, '.git', 'agent-worktrees'), { recursive: true });
  git(repo, 'worktree', 'add', '-q', '--detach', linked, 'HEAD');
  return { dir, repo, sub, linked, claimsDir: join(dir, 'claims') };
}

function runHubctl(args, env) {
  return spawnSync(process.execPath, [hubctl, ...args], {
    encoding: 'utf8', env: cleanEnv(env), windowsHide: true,
  });
}

test('one claim covers subfolders and linked worktrees and refreshes its expiry', (t) => {
  const box = makeRepo();
  t.after(() => rmSync(box.dir, { recursive: true, force: true }));
  const now = 1_000_000;

  const first = claimRepo(box.repo, { agent: 'opencode', claimsDir: box.claimsDir, now });
  assert.equal(first.ok, true);
  assert.equal(first.path, claimPathFor(box.claimsDir, box.repo));
  assert.equal(readdirSync(box.claimsDir).length, 1);

  const sub = claimRepo(box.sub, { agent: 'opencode', claimsDir: box.claimsDir, now: now + 20 * 60_000 });
  assert.equal(sub.ok, true);
  assert.equal(sub.path, first.path);
  assert.equal(sub.refreshed, true);
  const record = JSON.parse(readFileSync(first.path, 'utf8'));
  assert.equal(record.agent, 'opencode');
  assert.equal(record.claimedAt, now);
  assert.equal(record.updatedAt, now + 20 * 60_000);
  assert.equal(record.expiresAt, now + 50 * 60_000);

  const linked = claimRepo(box.linked, { agent: 'opencode', claimsDir: box.claimsDir, now: now + 30 * 60_000 });
  assert.equal(linked.ok, true);
  assert.equal(linked.path, first.path);
  assert.equal(readdirSync(box.claimsDir).length, 1, 'still one file per repository');

  // The 20-minute refresh keeps it live past the original 30-minute deadline.
  const live = readClaims(box.claimsDir, { now: now + 40 * 60_000 });
  assert.equal(live.length, 1);
  assert.equal(live[0].agent, 'opencode');
  assert.equal(live[0].repo, normalizeTree(box.repo));
});

test('a second agent is refused while a claim is live, and can claim after it expires', (t) => {
  const box = makeRepo();
  t.after(() => rmSync(box.dir, { recursive: true, force: true }));
  const now = 5_000_000;
  const first = claimRepo(box.repo, { agent: 'opencode', claimsDir: box.claimsDir, now });
  assert.equal(first.ok, true);

  const blocked = claimRepo(box.linked, { agent: 'claude', claimsDir: box.claimsDir, now: now + CLAIM_TTL_MS - 1 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.holder.agent, 'opencode');
  assert.equal(JSON.parse(readFileSync(first.path, 'utf8')).agent, 'opencode');

  const expired = claimRepo(box.sub, { agent: 'claude', claimsDir: box.claimsDir, now: now + CLAIM_TTL_MS });
  assert.equal(expired.ok, true);
  assert.equal(expired.claim.agent, 'claude');
  assert.equal(expired.path, first.path);
});

test('release removes the claim and refuses a mismatched agent while live', (t) => {
  const box = makeRepo();
  t.after(() => rmSync(box.dir, { recursive: true, force: true }));
  const now = Date.now();
  const claimed = claimRepo(box.repo, { agent: 'opencode', claimsDir: box.claimsDir, now });
  assert.equal(claimed.ok, true);
  assert.ok(liveClaimFor(box.sub, { claimsDir: box.claimsDir, now }));

  const wrong = releaseClaim(box.repo, { agent: 'claude', claimsDir: box.claimsDir, now });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.holder.agent, 'opencode');
  assert.equal(existsSync(claimed.path), true);

  const released = releaseClaim(box.linked, { agent: 'opencode', claimsDir: box.claimsDir, now });
  assert.equal(released.ok, true);
  assert.equal(released.released, true);
  assert.equal(existsSync(claimed.path), false);
  assert.equal(liveClaimFor(box.repo, { claimsDir: box.claimsDir, now }), null);
});

test('claim CLI is silent on success and on non-repositories, and names the holder on conflict', (t) => {
  const box = makeRepo();
  const plain = mkdtempSync(join(tmpdir(), 'hub-claim-plain-'));
  t.after(() => {
    rmSync(box.dir, { recursive: true, force: true });
    rmSync(plain, { recursive: true, force: true });
  });
  const results = join(box.dir, 'results');
  const env = { AGENT_HUB_RESULTS: results, AGENT_HUB_LOCKS: join(box.dir, 'locks') };

  const nonRepo = runHubctl(['claim', '--cwd', plain, '--agent', 'opencode'], env);
  assert.equal(nonRepo.status, 0);
  assert.equal(nonRepo.stdout, '');
  assert.equal(nonRepo.stderr, '');

  const ok = runHubctl(['claim', '--cwd', box.sub, '--agent', 'opencode'], env);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, '');
  assert.equal(ok.stderr, '');
  assert.equal(readdirSync(join(results, 'claims')).length, 1);

  const conflict = runHubctl(['claim', '--cwd', box.linked, '--agent', 'claude'], env);
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /opencode/);
  assert.equal(JSON.parse(readdirSync(join(results, 'claims')).map((name) => readFileSync(join(results, 'claims', name), 'utf8'))[0]).agent, 'opencode');

  const released = runHubctl(['release', '--cwd', box.repo, '--agent', 'opencode'], env);
  assert.equal(released.status, 0, released.stderr);
  assert.equal(readdirSync(join(results, 'claims')).length, 0);
});

test('live model and status render include live claims', async (t) => {
  const box = makeRepo();
  t.after(() => rmSync(box.dir, { recursive: true, force: true }));
  claimRepo(box.repo, { agent: 'opencode', claimsDir: box.claimsDir, now: 1000 });
  const claims = readClaims(box.claimsDir, { now: 2000 });
  const { buildLiveModel, renderLive } = await import('../live.mjs');
  const view = renderLive(buildLiveModel({ status: {}, claims, now: 2000 }), { color: false });
  assert.match(view, /claims · 1/);
  assert.match(view, /opencode/);
  const { renderStatus } = await import('../commands/status.mjs');
  const status = renderStatus({
    now: new Date(2000).toISOString(),
    agents: [], worktrees: { total: 0, agentCheckouts: [] },
    bench: { baseline: null, attempts: null, latest: null },
    egress: { ok: true, warnings: [] }, runs: [], claims,
  }, { color: false });
  assert.match(status, /claims\s+opencode in /);
});

test('tasks add and tasks run warn for a claimed repository', (t) => {
  const box = makeRepo();
  t.after(() => rmSync(box.dir, { recursive: true, force: true }));
  const results = join(box.dir, 'results');
  const env = {
    AGENT_HUB_RESULTS: results,
    AGENT_HUB_LOCKS: join(box.dir, 'locks'),
    AGENT_HUB_TASKS_DB: join(box.dir, 'hub.db'),
  };
  const claimed = runHubctl(['claim', '--cwd', box.repo, '--agent', 'opencode'], env);
  assert.equal(claimed.status, 0, claimed.stderr);

  const added = runHubctl(['tasks', 'add', '--repo', box.repo, '--agent', 'claude',
    '--prompt', 'do it', '--no-preflight'], env);
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stderr, /warning: .*claimed by agent opencode/);

  const dry = runHubctl(['tasks', 'run', '--dry-run'], env);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stderr, /warning: .*claimed by agent opencode/);
});

test('accept refuses a claimed main repo before committing or running tests', (t) => {
  const box = makeRepo();
  t.after(() => rmSync(box.dir, { recursive: true, force: true }));
  const tree = join(box.repo, '.git', 'agent-worktrees', 'task1');
  git(box.repo, 'worktree', 'add', '-q', '--detach', tree, 'HEAD');
  const db = openTaskDb(join(box.dir, 'hub.db'));
  const task = addTask(db, { repo: box.repo, agent: 'claude', prompt: 'change a' });
  claimNext(db);
  finishTask(db, task.id, { state: 'review', worktree: tree });
  writeFileSync(join(tree, 'a.txt'), 'changed but uncommitted\n');

  const claim = claimRepo(box.repo, { agent: 'opencode', claimsDir: box.claimsDir, now: Date.now() });
  assert.equal(claim.ok, true);
  const headBefore = git(box.repo, 'rev-parse', 'HEAD');

  assert.throws(
    () => acceptTask(db, task.id, {
      commit: 'must not be created',
      cmd: `${JSON.stringify(process.execPath)} -e "process.exit(3)"`,
      claimsDir: box.claimsDir,
    }),
    /claimed by opencode/,
  );
  assert.equal(git(box.repo, 'rev-parse', 'HEAD'), headBefore, 'no commit or merge happened');
  assert.match(git(tree, 'status', '--porcelain'), /a\.txt/, 'worktree was not committed');
  assert.equal(existsSync(join(box.repo, '.git', 'refs', 'heads', 'must-not-be-created')), false);

  // After release, accept works again.
  releaseClaim(box.repo, { agent: 'opencode', claimsDir: box.claimsDir });
  const accepted = acceptTask(db, task.id, { commit: 'accept it', verify: false, claimsDir: box.claimsDir });
  assert.equal(accepted.task.state, 'done');
  assert.equal(readFileSync(join(box.repo, 'a.txt'), 'utf8'), 'changed but uncommitted\n');
  db.close(); // Windows cannot delete the folder while hub.db is open
});
