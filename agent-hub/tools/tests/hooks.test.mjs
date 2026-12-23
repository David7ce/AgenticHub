import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));

// A hook exports GIT_DIR and friends, which would point git at the hook's
// repository instead of the one under test.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

test('tracked git hooks are executable in the index', (t) => {
  if (!existsSync(`${root}.git`)) {
    t.skip('not a git checkout: no .git at the repository root');
    return;
  }

  const result = spawnSync('git', ['-C', root, 'ls-files', '-s', '-z'], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);

  const hooks = result.stdout
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf('\t');
      const mode = record.slice(0, record.indexOf(' '));
      const path = record.slice(tab + 1);
      return { mode, path };
    })
    .filter(({ path }) => /(^|\/)\.githooks\//.test(path));

  assert.ok(hooks.length > 0, 'no tracked file found under a .githooks/ folder');
  const notExecutable = hooks.filter(({ mode }) => mode !== '100755');
  assert.deepEqual(
    notExecutable,
    [],
    `tracked hooks must be mode 100755 in the git index: ${notExecutable.map(({ path, mode }) => `${path} (${mode})`).join(', ')}`,
  );
});
