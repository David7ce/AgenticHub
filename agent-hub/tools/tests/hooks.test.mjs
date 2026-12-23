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

function trackedHooks(t) {
  if (!existsSync(`${root}.git`)) {
    t.skip('not a git checkout: no .git at the repository root');
    return null;
  }

  const result = spawnSync('git', ['-C', root, 'ls-files', '-s', '-z'], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);

  return result.stdout
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf('\t');
      const mode = record.slice(0, record.indexOf(' '));
      const path = record.slice(tab + 1);
      return { mode, path };
    })
    .filter(({ path }) => /(^|\/)\.githooks\//.test(path));
}

test('tracked git hooks are executable in the index', (t) => {
  const hooks = trackedHooks(t);
  if (!hooks) return;

  assert.ok(hooks.length > 0, 'no tracked file found under a .githooks/ folder');
  const notExecutable = hooks.filter(({ mode }) => mode !== '100755');
  assert.deepEqual(
    notExecutable,
    [],
    `tracked hooks must be mode 100755 in the git index: ${notExecutable.map(({ path, mode }) => `${path} (${mode})`).join(', ')}`,
  );
});

test('tracked git hooks start with a shebang in the index', (t) => {
  const hooks = trackedHooks(t);
  if (!hooks) return;

  assert.ok(hooks.length > 0, 'no tracked file found under a .githooks/ folder');
  const missingShebang = [];
  for (const { path } of hooks) {
    const result = spawnSync('git', ['-C', root, 'show', `:${path}`], {
      env,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
    assert.equal(result.status, 0, `cannot read ${path} from the git index: ${result.stderr}`);
    if (!result.stdout.startsWith('#!')) missingShebang.push(path);
  }
  assert.deepEqual(
    missingShebang,
    [],
    `tracked hooks must start with "#!" in the git index: ${missingShebang.join(', ')}`,
  );
});
