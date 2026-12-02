import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { permissionSafetyReason } from '../consent.mjs';
import {
  isEnforcedReadOnly, prepareReadOnlySession, readOnlyProfile, readOnlyViolations,
} from '../readonly.mjs';

const opencode = { name: 'opencode', command: 'opencode.cmd', args: ['acp'] };

test('only the native OpenCode ACP adapter is enforced read-only', () => {
  assert.equal(isEnforcedReadOnly(opencode), true);
  const nativeExecutable = process.platform === 'win32' ? 'C:\\tools\\opencode.exe' : '/usr/bin/opencode';
  assert.equal(isEnforcedReadOnly({ ...opencode, command: nativeExecutable }), true);
  assert.equal(isEnforcedReadOnly({ ...opencode, name: 'alias' }), false);
  assert.equal(isEnforcedReadOnly({ ...opencode, command: process.execPath }), false);
  assert.equal(isEnforcedReadOnly({ ...opencode, args: ['run'] }), false);
  assert.equal(isEnforcedReadOnly({ name: 'claude', command: 'claude', args: ['acp'] }), false);
  assert.equal(isEnforcedReadOnly(null), false);
});

test('restricted policies stay closed except for the enforced adapter', () => {
  for (const permission of ['deny', 'allow-reads']) {
    assert.match(permissionSafetyReason(permission), /cannot be enforced/);
    assert.match(permissionSafetyReason(permission, { name: 'claude', command: 'claude', args: [] }), /cannot be enforced/);
    assert.equal(permissionSafetyReason(permission, opencode), null);
  }
  assert.equal(permissionSafetyReason('allow-all'), null);
});

test('the profile denies everything and allows reads only in the authorized tree', () => {
  const profile = readOnlyProfile('C:\\Work\\proj\\');
  assert.deepEqual(profile.permissions[0], { action: '*', resource: '*', effect: 'deny' });
  const allowed = profile.permissions.filter((rule) => rule.effect === 'allow').map((rule) => rule.action);
  assert.deepEqual(allowed, ['read', 'glob', 'grep', 'external_directory']);
  const external = profile.permissions.find((rule) => rule.action === 'external_directory');
  assert.match(external.resource, /\/Work\/proj\/\*$/);
  assert.doesNotMatch(external.resource, /\\/);
});

test('the scratch session is stable per tree and holds the profile, not the project', () => {
  const base = mkdtempSync(join(tmpdir(), 'readonly-'));
  const project = mkdtempSync(join(tmpdir(), 'project-'));
  const first = prepareReadOnlySession(project, { base });
  const second = prepareReadOnlySession(project, { base });
  assert.equal(first.cwd, second.cwd);
  assert.notEqual(first.cwd, project);
  const written = JSON.parse(readFileSync(join(first.cwd, 'opencode.json'), 'utf8'));
  assert.equal(written.permissions[0].effect, 'deny');
  const other = prepareReadOnlySession(mkdtempSync(join(tmpdir(), 'project-')), { base });
  assert.notEqual(other.cwd, first.cwd);
});

test('case-distinct Linux trees sharing a legacy profile fail closed', () => {
  const base = mkdtempSync(join(tmpdir(), 'readonly-case-'));
  const upper = join(base, 'Project');
  const lower = join(base, 'project');
  if (process.platform === 'linux') {
    mkdirSync(upper);
    mkdirSync(lower);
  }
  const first = prepareReadOnlySession(upper, { base, platform: 'linux' });
  const before = readFileSync(join(first.cwd, 'opencode.json'), 'utf8');
  assert.throws(() => prepareReadOnlySession(lower, { base, platform: 'linux' }), /different or unknown tree/);
  assert.equal(readFileSync(join(first.cwd, 'opencode.json'), 'utf8'), before);
  assert.equal(prepareReadOnlySession(upper, { base, platform: 'linux' }).cwd, first.cwd);
});

test('concurrent case-distinct trees cannot both claim the same profile', async () => {
  const base = mkdtempSync(join(tmpdir(), 'readonly-race-'));
  const moduleUrl = new URL('../readonly.mjs', import.meta.url).href;
  const script = `import {prepareReadOnlySession} from ${JSON.stringify(moduleUrl)};
    const [base,tree]=process.argv.slice(1);
    try { prepareReadOnlySession(tree,{base,platform:'linux'}); process.stdout.write('ok'); }
    catch { process.stdout.write('rejected'); }`;
  const run = (tree) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, base, tree]);
    let output = '';
    child.stdout.on('data', (data) => { output += data; });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve(output) : reject(new Error(`child exited ${code}`)));
  });
  const results = await Promise.all([run(join(base, 'Project')), run(join(base, 'project'))]);
  assert.deepEqual(results.sort(), ['ok', 'rejected']);
});

test('an unreadable profile is not overwritten', () => {
  const base = mkdtempSync(join(tmpdir(), 'readonly-bad-'));
  const project = join(base, 'project');
  const first = prepareReadOnlySession(project, { base });
  const file = join(first.cwd, 'opencode.json');
  writeFileSync(file, '{broken');
  assert.throws(() => prepareReadOnlySession(project, { base }), /profile is unreadable/);
  assert.equal(readFileSync(file, 'utf8'), '{broken');
});

test('a profile conflict is audited and rejected before the adapter starts', () => {
  const base = mkdtempSync(join(tmpdir(), 'readonly-audit-'));
  const tree = join(base, 'tree');
  mkdirSync(tree);
  const scratch = prepareReadOnlySession(tree, { base });
  const file = join(scratch.cwd, 'opencode.json');
  writeFileSync(file, '{broken');
  const registry = join(base, 'agents.json');
  const consent = join(base, 'consent.json');
  const log = join(base, 'runs.jsonl');
  writeFileSync(registry, JSON.stringify({ agents: { opencode: { command: 'opencode', args: ['acp'] } } }));
  writeFileSync(consent, JSON.stringify({ opencode: { enabled: true, overseerAck: true, expires: '2099-01-01T00:00:00Z' } }));
  const hub = fileURLToPath(new URL('../hub-acp.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [hub, '--agent', 'opencode', '--prompt', 'test', '--permission', 'deny', '--cwd', tree, '--registry', registry, '--json'], {
    encoding: 'utf8', env: { ...process.env, TMP: base, TEMP: base, TMPDIR: base, AGENT_HUB_CONSENT: consent, AGENT_HUB_LOG: log, AGENT_HUB_RESULTS: join(base, 'results') },
  });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'rejected');
  assert.match(JSON.parse(readFileSync(log, 'utf8').trim()).reason, /read-only profile/);
  assert.equal(readFileSync(file, 'utf8'), '{broken');
});

test('mutating tool calls are reported as violations; reads and skills are not', () => {
  const tools = new Map([
    ['1', { kind: 'read', status: 'completed', title: 'Read a' }],
    ['2', { kind: 'other', status: 'completed', title: 'skill' }],
    ['3', { kind: 'edit', status: 'completed', title: 'Write b' }],
    ['4', { kind: 'execute', status: 'failed', title: 'shell' }],
  ]);
  assert.deepEqual(readOnlyViolations(tools).map((tool) => tool.title), ['Write b', 'shell']);
});
