import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { unchangedSince } from '../repos/pending.mjs';

test('sync skips the fetch only for a listed repo with no push since the last one', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'unchanged-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', dir]);
  writeFileSync(join(dir, '.git', 'FETCH_HEAD'), 'x\n');
  const hour = (n) => new Date(Date.now() + n * 36e5).toISOString();
  const check = unchangedSince([{ owner: 'Ana', name: 'old', pushedAt: hour(-1) }, { owner: 'Ana', name: 'new', pushedAt: hour(1) }]);
  assert.equal(await check(dir, 'ana/old'), true);
  assert.equal(await check(dir, 'ana/new'), false);
  assert.equal(await check(dir, 'other/repo'), false, 'not listed: always fetch');
});
