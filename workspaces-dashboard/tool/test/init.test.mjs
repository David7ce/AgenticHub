import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { initWorkspace } from '../core/init.mjs';
import { parseRoadmapPage } from '../pages/roadmap/roadmap.mjs';

test('init creates what is missing and never overwrites', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'init-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (args) => (args[0] === 'config' && args[2] === 'user.email' ? 'someone@example.com' : '');

  const first = initWorkspace({ dir, today: '2027-01-02', run });
  assert.ok(first.every(([status]) => status === 'created'));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'local/config.json'), 'utf8')), { author: 'someone@example.com' });
  assert.equal(parseRoadmapPage(readFileSync(join(dir, 'working/ROADMAP.md'), 'utf8')).updated, '2027-01-02');

  writeFileSync(join(dir, 'working/ROADMAP.md'), 'mine');
  const second = initWorkspace({ dir, today: '2027-01-02', run });
  assert.equal(readFileSync(join(dir, 'working/ROADMAP.md'), 'utf8'), 'mine');
  assert.ok(second.filter(([, path]) => path !== 'working/.git').every(([status]) => status === 'kept'));
});
