// task-preflight.mjs -- what `tasks add` checks before a task enters the queue.
//
// Every one of these used to surface only when the worker picked the task up
// and blocked it ("not a git repository", "invalid reference: HEAD", "Author
// identity unknown", a writeTrees refusal). Checking at add time puts the
// reason in front of the person typing the command.
//
//   repo      the folder is a git repository                  (--init fixes)
//   head      it has a first commit, so a worktree can branch  (--init fixes)
//   identity  git can author a commit there, so the agent can commit
//   consent   the agent's grant is live and the repo is under its writeTrees
//
// --init never invents an identity and never widens a grant: those two stay
// the owner's call, so they are reported with the command that fixes them.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { testConsent } from '../acp/consent.mjs';

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}

/** The checks, in order; each { name, ok, reason?, fix? }. */
export function preflight({ repo, agent, permission = 'allow-all', consentPath, consent = testConsent } = {}) {
  const checks = [];
  const add = (name, ok, reason = null, fix = null) => { checks.push({ name, ok, reason, fix }); return ok; };
  if (!existsSync(repo)) {
    add('repo', false, `no such folder: ${repo}`);
    return checks;
  }
  const top = git(['rev-parse', '--show-toplevel'], repo);
  if (add('repo', top.ok, top.ok ? null : 'not a git repository', '--init (git init + first empty commit)')) {
    const head = git(['rev-parse', '--verify', '--quiet', 'HEAD'], repo);
    add('head', head.ok, head.ok ? null : 'no commits yet: a worktree needs HEAD', '--init (first empty commit)');
    const ident = git(['var', 'GIT_AUTHOR_IDENT'], repo);
    add('identity', ident.ok, ident.ok ? null : 'git has no author identity here: the agent cannot commit',
      `git -C "${repo}" config user.name "..." && git -C "${repo}" config user.email "..."`);
  }
  // Ask about the folder the run will use, not the repo: a grant may cover only
  // `<repo>/.git/agent-worktrees` (ROOT/**/.git/agent-worktrees in writeTrees).
  const common = top.ok ? git(['rev-parse', '--path-format=absolute', '--git-common-dir'], repo) : { ok: false };
  const cwd = common.ok && common.out ? join(common.out, 'agent-worktrees', 'preflight') : repo;
  const grant = consent(agent, consentPath, { permission, cwd });
  add('consent', grant.ok, grant.ok ? null : grant.reason, 'the owner edits consent.json (an agent never widens a grant)');
  return checks;
}

/**
 * Make the repo usable by a worktree: init when it is not a repository and a
 * first empty commit when it has none. Needs an identity; returns what it did.
 */
export function initRepo(repo) {
  const done = [];
  if (!git(['rev-parse', '--show-toplevel'], repo).ok) {
    const r = git(['init', '-q'], repo);
    if (!r.ok) throw new Error(`git init failed: ${r.err}`);
    done.push('git init');
  }
  if (!git(['rev-parse', '--verify', '--quiet', 'HEAD'], repo).ok) {
    if (!git(['var', 'GIT_AUTHOR_IDENT'], repo).ok) {
      throw new Error(`no git author identity in ${repo}: set user.name and user.email there first`);
    }
    const r = git(['commit', '-q', '--allow-empty', '-m', 'Initial commit'], repo);
    if (!r.ok) throw new Error(`first commit failed: ${r.err}`);
    done.push('first empty commit');
  }
  return done;
}

export function renderPreflight(checks) {
  return checks.filter((c) => !c.ok)
    .map((c) => `  ✗ ${c.name}: ${c.reason}${c.fix ? `\n      fix: ${c.fix}` : ''}`)
    .join('\n');
}
