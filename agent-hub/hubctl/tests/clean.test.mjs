import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planClean } from '../commands/clean.mjs';

test('clean never plans a worktree that has changes', () => {
  const plan = planClean({
    worktrees: [{ path: 'a', dirty: false }, { path: 'b', dirty: true }, { path: 'c', dirty: false, locked: true }, { path: 'd', dirty: false, referenced: true }, { path: 'e', dirty: false, inflight: true }],
    inflight: [
      { alive: false, file: '/i/dead.json' },
      { alive: null, file: '/i/unknown.json' },
      { alive: true, file: '/i/live.json' },
    ],
  });
  assert.deepEqual(plan.worktrees, ['a']);
  assert.deepEqual(plan.keptDirty, ['b']);
  assert.deepEqual(plan.keptLocked, ['c']);
  assert.deepEqual(plan.keptSessions, ['d']);
  assert.deepEqual(plan.keptInflightTrees, ['e']);
  // A dead wrapper does not establish that its agent or daemon has stopped.
  assert.deepEqual(plan.inflight, []);
  assert.deepEqual(plan.keptInflight, ['/i/dead.json']);
});

test('clean --yes retains a dead wrapper record even without a lock or audit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-clean-'));
  const inflight = join(dir, 'inflight');
  const results = join(dir, 'results');
  mkdirSync(inflight);
  mkdirSync(results);
  // An unreadable session registry prevents removal of any real worktree.
  writeFileSync(join(results, 'sessions.json'), '{invalid');
  const file = join(inflight, 'orphan.json');
  writeFileSync(file, JSON.stringify({ pid: 99999999, platform: process.platform, cwd: dir }));
  const cli = fileURLToPath(new URL('../hubctl.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [cli, 'clean', '--yes', '--json'], {
    encoding: 'utf8', env: { ...process.env, AGENT_HUB_INFLIGHT: inflight,
      AGENT_HUB_RESULTS: results, AGENT_HUB_LOCKS: join(dir, 'locks') },
  });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.deepEqual(result.plan.inflight, []);
  assert.deepEqual(result.plan.keptInflight, [file]);
  assert.equal(existsSync(file), true);
});
