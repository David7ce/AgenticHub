import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { syncRepos } from '../repos/sync.mjs';

const sh = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
const commit = (dir, file) => { writeFileSync(join(dir, file), file); sh(dir, 'add', file); sh(dir, 'commit', '-qm', file); };

test('a clone says it moved only when its HEAD moved, whatever language git speaks', async () => {
  const base = mkdtempSync(join(tmpdir(), 'sync-'));
  const origin = join(base, 'origin');
  const clone = join(base, 'clone');
  execFileSync('git', ['init', '-q', '-b', 'main', origin]);
  commit(origin, 'a');
  execFileSync('git', ['clone', '-q', origin, clone], { stdio: 'pipe' });
  const rows = [{ name: 'clone', local: clone, remote: origin }];
  const reason = async () => (await syncRepos(rows, { log: () => {} })).results[0].reason;

  assert.equal(await reason(), 'up to date');
  commit(origin, 'b');
  assert.match(await reason(), /^fast-forward to [0-9a-f]+$/);
});
