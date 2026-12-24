import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { adoptOldFolder } from '../core/migrate.mjs';

test('after the rename, what git does not track follows into the new folder and nothing is overwritten', () => {
  const base = mkdtempSync(join(tmpdir(), 'migrate-'));
  const put = (path, text) => { mkdirSync(join(base, path, '..'), { recursive: true }); writeFileSync(join(base, path), text); };
  put('workspaces-panel/local/config.json', 'mine');
  put('workspaces-panel/local/README.md', 'old');
  put('workspaces-panel/working/ROADMAP.md', 'notes');
  put('workspaces-dashboard/local/README.md', 'tracked');
  const read = (path) => readFileSync(join(base, path), 'utf8');

  assert.deepEqual(adoptOldFolder(join(base, 'workspaces-dashboard')), ['local/config.json', 'working']);
  assert.equal(read('workspaces-dashboard/local/config.json'), 'mine');
  assert.equal(read('workspaces-dashboard/local/README.md'), 'tracked');
  assert.equal(read('workspaces-dashboard/working/ROADMAP.md'), 'notes');
  assert.equal(existsSync(join(base, 'workspaces-panel/local/README.md')), true);
  assert.deepEqual(adoptOldFolder(join(base, 'workspaces-dashboard')), []);
});
