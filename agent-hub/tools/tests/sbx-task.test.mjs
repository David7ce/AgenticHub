import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../../.claude/skills/deepseek-sbx/task.sh', import.meta.url));
const skip = process.platform === 'win32' && 'the stand-ins for sbx and opencode are POSIX shell scripts';

// `sbx` runs the command on this machine; `opencode` writes the file named in FAKE_FILE.
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'sbx-task-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const bin = join(base, 'bin');
  const repo = join(base, 'repo');
  const box = join(base, 'box');
  mkdirSync(bin);
  mkdirSync(repo);
  const stub = (name, body) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  stub('sbx', 'shift; if [ "$1" = -e ]; then export "$2"; shift 2; fi; shift; exec "$@"');
  stub('opencode', 'mkdir -p "$(dirname "$FAKE_FILE")"; echo changed > "$FAKE_FILE"; eval "${FAKE_EXTRA:-}"');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  Object.assign(env, { PATH: `${bin}${delimiter}${env.PATH}`, SBX_BOX: box, TMPDIR: base });
  const git = (...args) => {
    const r = spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@invalid', '-c', 'core.hooksPath=', ...args], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  git('init', '-q');
  writeFileSync(join(repo, 'a.txt'), 'a\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const run = (file, extra = '') => spawnSync('sh', [script, 'do it'],
    { cwd: repo, env: { ...env, FAKE_FILE: file, FAKE_EXTRA: extra }, encoding: 'utf8' });
  return { repo, box, run, git };
}

test('a task comes back as a patch and the exchange folder is emptied', { skip }, (t) => {
  const { repo, box, run, git } = fixture(t);
  const result = run('a.txt');
  assert.equal(result.status, 0, result.stderr);
  const patch = /^Patch: (.+)$/m.exec(result.stdout)[1];
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8'), 'a\n', 'the script must not apply it');
  git('apply', patch);
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8'), 'changed\n');
  assert.deepEqual(readdirSync(box), []);
});

test('a patch that touches protected files is flagged', { skip }, (t) => {
  for (const file of ['.githooks/pre-commit', 'sub/.vscode/tasks.json', '.mcp.json']) {
    const { run } = fixture(t);
    const result = run(file);
    assert.equal(result.status, 3, `${file}: ${result.stdout}${result.stderr}`);
    assert.ok(result.stderr.includes(file), result.stderr);
  }
});

test('a folder that is not empty is left alone', { skip }, (t) => {
  const { box, run } = fixture(t);
  mkdirSync(box);
  writeFileSync(join(box, 'keep.txt'), 'mine\n');
  assert.equal(run('a.txt').status, 1);
  assert.deepEqual(readdirSync(box), ['keep.txt']);
});

test('a hook written inside the VM never runs on the host', { skip }, (t) => {
  const { repo, run, git } = fixture(t);
  git('config', 'core.hooksPath', '.githooks');
  const marker = join(repo, '..', 'hook-ran');
  const result = run('.githooks/post-index-change',
    `printf '#!/bin/sh\\ntouch "${marker}"\\n' > .githooks/post-index-change; chmod +x .githooks/post-index-change`);
  assert.equal(result.status, 3, result.stderr);
  assert.equal(existsSync(marker), false);
});

test('export attributes do not put changes in the patch that nobody made', { skip }, (t) => {
  const { repo, run, git } = fixture(t);
  writeFileSync(join(repo, '.gitattributes'), 'hidden.txt export-ignore\nversion.txt export-subst\n');
  writeFileSync(join(repo, 'hidden.txt'), 'hidden\n');
  writeFileSync(join(repo, 'version.txt'), '$Format:%H$\n');
  git('add', '-A');
  git('commit', '-qm', 'attributes');
  const result = run('a.txt');
  assert.equal(result.status, 0, result.stderr);
  const patch = readFileSync(/^Patch: (.+)$/m.exec(result.stdout)[1], 'utf8');
  assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]), ['a.txt']);
});

test('a new executable file comes back with mode 100755', { skip }, (t) => {
  const { repo, run, git } = fixture(t);
  git('config', 'core.filemode', 'false'); // as on Windows, where git ignores the bit
  const result = run('new.sh', 'chmod +x new.sh');
  assert.equal(result.status, 0, result.stderr);
  const patch = /^Patch: (.+)$/m.exec(result.stdout)[1];
  assert.match(readFileSync(patch, 'utf8'), /^new file mode 100755$/m);
  git('apply', patch);
  assert.equal(readFileSync(join(repo, 'new.sh'), 'utf8'), 'changed\n');
});

test('the folder is emptied even if the VM leaves it read-only, and apply works from anywhere', { skip }, (t) => {
  const { repo, box, run } = fixture(t);
  const result = run('a.txt', 'mkdir locked && touch locked/x && chmod 555 locked');
  assert.deepEqual(readdirSync(box), [], result.stderr);
  assert.ok(result.stdout.includes('git -C "'), result.stdout);
  assert.ok(result.stdout.includes('" apply "'), result.stdout);
});
