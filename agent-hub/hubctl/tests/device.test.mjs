// device.test.mjs — `hub device install` without a phone: a fake adb and a fake build,
// a real temporary Git repository. The point: the tree is always put back.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { bumpVersionText, installOnDevice, parseConfig, parsePackageInfo, pickDevice } from '../commands/device.mjs';

for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) delete process.env[key];

const CONFIG = {
  package: 'demo.app',
  build: ['build-it'],
  apk: 'out/app.apk',
  testCopy: { suffix: '.test', file: 'app.gradle', find: 'applicationId = "demo.app"', replace: 'applicationId = "demo.app"; applicationIdSuffix = ".test"' },
  version: { file: 'gradle.properties', name: 'v=(\\d+)\\.(\\d+)\\.(\\d+)', code: 'code=(\\d+)' },
};

function git(cwd, ...args) {
  const out = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  return out.stdout;
}

function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'hub-device-test-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.name', 'T');
  git(repo, 'config', 'user.email', 't@example.invalid');
  git(repo, 'config', 'core.autocrlf', 'false');
  git(repo, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(repo, 'hub-device.json'), JSON.stringify(CONFIG));
  writeFileSync(join(repo, 'app.gradle'), 'applicationId = "demo.app"\n');
  writeFileSync(join(repo, 'gradle.properties'), 'v=1.2.3\ncode=40\n');
  writeFileSync(join(repo, 'feature.txt'), 'old\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'init');
  return { root, repo, claimsDir: join(root, 'claims') };
}

// A fake adb/build. `seen` records every command; `fail` picks a step to break.
function fakeRun({ seen, fail = null, pid = '4242', crash = '', build = null }) {
  return (command, args, { cwd } = {}) => {
    if (command === 'git') {
      const done = spawnSync('git', args, { encoding: 'utf8' });
      return { status: done.status, stdout: done.stdout ?? '', stderr: done.stderr ?? '' };
    }
    seen.push([command, ...args].join(' '));
    if (command === 'build-it') {
      build?.(cwd);
      return fail === 'build' ? { status: 1, stdout: '', stderr: 'BUILD FAILED' } : { status: 0, stdout: '', stderr: '' };
    }
    if (args.includes('devices')) return { status: 0, stdout: 'List of devices attached\nSERIAL1\tdevice\n', stderr: '' };
    if (args.includes('install')) return { status: fail === 'install' ? 1 : 0, stdout: 'Success', stderr: '' };
    if (args.includes('dumpsys')) return { status: 0, stdout: '  versionCode=41 minSdk=24\n  versionName=1.3.0\n', stderr: '' };
    if (args.includes('pidof')) return { status: 0, stdout: pid, stderr: '' };
    if (args.includes('logcat') && args.includes('-d')) return { status: 0, stdout: crash, stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
}

test('the pure helpers', () => {
  assert.equal(parsePackageInfo('versionCode=88 x\nversionName=1.28.0').versionName, '1.28.0');
  const patch = bumpVersionText('v=1.2.3\ncode=40\n', CONFIG.version, 'patch');
  assert.deepEqual([patch.version, patch.code, patch.text], ['1.2.4', 41, 'v=1.2.4\ncode=41\n']);
  const minor = bumpVersionText('v=1.2.3\ncode=40\n', CONFIG.version, 'minor');
  assert.deepEqual([minor.version, minor.text], ['1.3.0', 'v=1.3.0\ncode=41\n']);
  assert.equal(pickDevice('List of devices attached\nA\tdevice\n'), 'A');
  assert.throws(() => pickDevice('List of devices attached\nA\tunauthorized\n'), /no phone ready/);
  assert.throws(() => pickDevice('List of devices attached\nA\tdevice\nB\tdevice\n'), /several devices/);
  assert.equal(pickDevice('List of devices attached\nA\tdevice\nB\tdevice\n', 'B'), 'B');
  assert.throws(() => parseConfig('{"package":"x"}', '/r'), /build/);
  assert.throws(() => parseConfig('nope', '/r'), /not valid JSON/);
});

test('install builds a bumped test copy, checks it runs, and restores the tree', async () => {
  const { root, repo, claimsDir } = makeRepo();
  try {
    const seen = [];
    let editedDuringBuild = null;
    const run = fakeRun({
      seen,
      build: (cwd) => { editedDuringBuild = [readFileSync(join(cwd, 'app.gradle'), 'utf8'), readFileSync(join(cwd, 'gradle.properties'), 'utf8')]; },
    });
    const result = await installOnDevice({ repo, bump: 'minor' }, { run, sleep: async () => {}, adb: 'adb', claimsDir });
    assert.equal(result.ok, true);
    assert.equal(result.package, 'demo.app.test');
    assert.deepEqual(result.bumped, { version: '1.3.0', code: 41 });
    assert.equal(result.versionName, '1.3.0');
    assert.equal(result.pid, '4242');
    assert.match(editedDuringBuild[0], /applicationIdSuffix = ".test"/);
    assert.match(editedDuringBuild[1], /v=1\.3\.0/);
    assert.ok(seen.some((line) => line.includes('-s SERIAL1 install -r')));
    assert.ok(seen.some((line) => line.includes('monkey -p demo.app.test')));
    // Back to exactly what it was.
    assert.equal(readFileSync(join(repo, 'app.gradle'), 'utf8'), 'applicationId = "demo.app"\n');
    assert.equal(readFileSync(join(repo, 'gradle.properties'), 'utf8'), 'v=1.2.3\ncode=40\n');
    assert.equal(git(repo, 'status', '--short').trim(), '');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a task copy is applied for the build and undone after', async () => {
  const { root, repo, claimsDir } = makeRepo();
  try {
    const task = join(root, 'task');
    git(repo, 'worktree', 'add', '-q', '--detach', task);
    writeFileSync(join(task, 'feature.txt'), 'new\n');
    writeFileSync(join(task, 'added.txt'), 'brand new\n');
    const seen = [];
    let during = null;
    const run = fakeRun({ seen, build: (cwd) => { during = [readFileSync(join(cwd, 'feature.txt'), 'utf8'), readFileSync(join(cwd, 'added.txt'), 'utf8')]; } });
    const result = await installOnDevice({ repo, from: task }, { run, sleep: async () => {}, adb: 'adb', claimsDir });
    assert.equal(result.ok, true);
    assert.deepEqual(during.map((text) => text.trim()), ['new', 'brand new']);
    assert.equal(readFileSync(join(repo, 'feature.txt'), 'utf8').trim(), 'old');
    assert.equal(git(repo, 'status', '--short').trim(), '');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a failed build still restores everything and reports the cause', async () => {
  const { root, repo, claimsDir } = makeRepo();
  try {
    const seen = [];
    await assert.rejects(
      installOnDevice({ repo, bump: 'patch' }, { run: fakeRun({ seen, fail: 'build' }), sleep: async () => {}, adb: 'adb', claimsDir }),
      /the build failed.*BUILD FAILED/s,
    );
    assert.equal(readFileSync(join(repo, 'app.gradle'), 'utf8'), 'applicationId = "demo.app"\n');
    assert.equal(readFileSync(join(repo, 'gradle.properties'), 'utf8'), 'v=1.2.3\ncode=40\n');
    assert.ok(!seen.some((line) => line.includes('install -r')), 'nothing is installed after a failed build');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a crash or a dead app is a PROBLEM, not OK', async () => {
  const { root, repo, claimsDir } = makeRepo();
  try {
    const crashed = await installOnDevice({ repo }, { run: fakeRun({ seen: [], crash: 'FATAL EXCEPTION: main\n' }), sleep: async () => {}, adb: 'adb', claimsDir });
    assert.equal(crashed.ok, false);
    assert.equal(crashed.crashLines, 1);
    const dead = await installOnDevice({ repo }, { run: fakeRun({ seen: [], pid: '' }), sleep: async () => {}, adb: 'adb', claimsDir });
    assert.equal(dead.ok, false);
    assert.equal(dead.pid, null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('no phone attached stops before touching the tree', async () => {
  const { root, repo, claimsDir } = makeRepo();
  try {
    const run = (command, args) => (args?.includes('devices') ? { status: 0, stdout: 'List of devices attached\n', stderr: '' } : { status: 0, stdout: '', stderr: '' });
    await assert.rejects(installOnDevice({ repo, bump: 'patch' }, { run, adb: 'adb', claimsDir }), /no phone ready/);
    assert.equal(readFileSync(join(repo, 'gradle.properties'), 'utf8'), 'v=1.2.3\ncode=40\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
