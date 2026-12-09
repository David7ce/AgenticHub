// task-preflight.test.mjs -- `tasks add` names what would block a task before
// it is queued, and --init fixes only what it may fix.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { initRepo, preflight, renderPreflight } from '../task-preflight.mjs';

const granted = () => ({ ok: true });
const refused = () => ({ ok: false, reason: 'permission allow-all is not granted (not under limits.writeTrees)' });
const failing = (checks) => checks.filter((c) => !c.ok).map((c) => c.name);

// Isolated from the user's global git config, so "no identity" is real.
// A git hook exports GIT_AUTHOR_*, GIT_DIR and GIT_INDEX_FILE: drop them too.
const isolated = Object.fromEntries(Object.entries({
  ...process.env, GIT_CONFIG_GLOBAL: join(tmpdir(), 'hub-no-global-gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
  // macOS (and some Linux hosts) let git guess an identity from the account name and host: forbid it.
  GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.useConfigOnly', GIT_CONFIG_VALUE_0: 'true',
}).filter(([key]) => !/^GIT_(AUTHOR|COMMITTER|DIR|INDEX_FILE|WORK_TREE)/.test(key)));
function withEnv(env, fn) {
  const saved = { ...process.env };
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
  try { return fn(); } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
}
const folder = () => { const d = join(mkdtempSync(join(tmpdir(), 'hub-preflight-')), 'r'); mkdirSync(d); return d; };
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: isolated });

test('a plain folder fails repo, and the grant is checked too', () => {
  withEnv(isolated, () => {
    const repo = folder();
    assert.deepEqual(failing(preflight({ repo, agent: 'x', consent: refused })), ['repo', 'consent']);
    assert.match(renderPreflight(preflight({ repo, agent: 'x', consent: granted })), /repo: not a git repository\n\s+fix: --init/);
  });
});

test('a repo without commits or identity is named; --init refuses to invent an identity', () => {
  withEnv(isolated, () => {
    const repo = folder();
    git(repo, 'init', '-q');
    assert.deepEqual(failing(preflight({ repo, agent: 'x', consent: granted })), ['head', 'identity']);
    assert.throws(() => initRepo(repo), /no git author identity/);
  });
});

test('--init makes a folder with an identity ready', () => {
  withEnv(isolated, () => {
    const repo = folder();
    git(repo, 'init', '-q');
    git(repo, 'config', 'user.name', 't');
    git(repo, 'config', 'user.email', 't@example.invalid');
    assert.deepEqual(initRepo(repo), ['first empty commit']);
    assert.deepEqual(failing(preflight({ repo, agent: 'x', consent: granted })), []);
    assert.deepEqual(initRepo(repo), [], 'a ready repo is left alone');
  });
});

test('a missing folder stops at the first check', () => {
  assert.deepEqual(failing(preflight({ repo: join(tmpdir(), 'hub-no-such-folder-xyz'), agent: 'x', consent: granted })), ['repo']);
});

test('consent is asked for the worktree folder the run will use, not the repo', () => {
  withEnv(isolated, () => {
    const repo = folder();
    git(repo, 'init', '-q');
    let asked = null;
    preflight({ repo, agent: 'x', consent: (_agent, _path, request) => { asked = request.cwd; return { ok: true }; } });
    assert.match(asked.replace(/\\/g, '/'),/\/r\/\.git\/agent-worktrees\/preflight$/);
  });
});
