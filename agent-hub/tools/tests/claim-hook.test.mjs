import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { claimFromHook } from '../claim-hook.mjs';

// A git hook exports GIT_DIR and friends: the temporary repo must not see them.
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) delete process.env[key];

const payload = (file) => JSON.stringify({ tool_input: { file_path: file } });

test('claims the edited file repository, but not from hub task copies or outside Git', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-claim-hook-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'repo');
  const claimsDir = join(dir, 'claims');
  mkdirSync(repo);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);

  const worktreeFile = join(repo, '.git', 'agent-worktrees', 'w1', 'a.txt');
  assert.equal(claimFromHook(payload(worktreeFile), { claimsDir }), null);
  assert.equal(claimFromHook(payload(join(dir, 'loose.txt')), { claimsDir }).skipped, true);

  const claimed = claimFromHook(payload(join(repo, 'new', 'file.txt')), { claimsDir });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.claim.agent, 'claude');
});
