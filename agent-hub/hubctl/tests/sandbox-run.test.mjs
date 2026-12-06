// sandbox-run.test.mjs -- the pure parts of `tasks run --sandbox`: paths,
// template choice, the guest command and what is read back from the agent.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  agentCommand, createArgs, defaultModel, gitDirOf, parseAgentOutput, pickTemplate, sandboxName, sandboxPrompt, toGuestPath,
} from '../sandbox-run.mjs';

test('a Windows path becomes the path sbx mounts it at; POSIX paths stay', () => {
  assert.equal(toGuestPath('D:\\Workspaces\\repo\\.git\\agent-worktrees\\x'), '/d/Workspaces/repo/.git/agent-worktrees/x');
  assert.equal(toGuestPath('C:/Users/a/'), '/c/Users/a');
  assert.equal(toGuestPath('D:\\'), '/d');
  assert.equal(toGuestPath('/home/agent/w'), '/home/agent/w');
});

test('the newest agentichub template of that agent wins; other agents and images are ignored', () => {
  const ls = [
    'REPOSITORY                                TAG                IMAGE ID       FLAVOR     CREATED',
    'docker.io/library/sandbox-kit-assembled   3f6c894ae8df59c9   7e9ba32e28eb   claude     1d',
    'docker.io/agentichub/claude               20261206-1434      9acd39646683   claude     2h',
    'docker.io/agentichub/claude               20261207-0900      1111aaaa2222   claude     1m',
    'docker.io/agentichub/opencode             20261208-0000      dee9a7142778   opencode   5s',
  ].join('\r\n');
  assert.equal(pickTemplate(ls, 'claude'), 'agentichub/claude:20261207-0900');
  assert.equal(pickTemplate(ls, 'opencode'), 'agentichub/opencode:20261208-0000');
  assert.equal(pickTemplate(ls, 'codex'), null);
});

test('sandbox names are valid sbx names derived from the task id', () => {
  assert.equal(sandboxName('t-20261206-143000-ab12cd34'), 'task-20261206-143000-ab12cd34');
  const long = sandboxName(`t-${'x'.repeat(100)}`);
  assert.ok(long.length <= 63 && /^[A-Za-z0-9-]+$/.test(long) && !long.endsWith('-'));
});

test('the worktree git dir comes from its .git file', () => {
  const read = () => 'gitdir: D:/Workspaces/repo/.git/worktrees/x\n';
  assert.equal(gitDirOf('D:/Workspaces/repo/.git/agent-worktrees/x', read), 'D:/Workspaces/repo/.git/worktrees/x');
  assert.throws(() => gitDirOf('D:/w', () => 'not a worktree'), /not a linked worktree/);
});

test('the default model is the enabled default-tier model of that agent', () => {
  const catalog = { models: [
    { id: 'opencode-go/off', agent: 'opencode', tier: 'default', enabled: false },
    { id: 'opencode-go/deepseek', agent: 'opencode', tier: 'default' },
    { id: 'sonnet', agent: 'claude', tier: 'strong' },
  ] };
  assert.equal(defaultModel('opencode', catalog), 'opencode-go/deepseek');
  assert.equal(defaultModel('claude', catalog), null);
});

test('guest commands run the native CLIs and refuse model ids a shell would read', () => {
  assert.match(agentCommand('claude', 'haiku'), /^claude -p --dangerously-skip-permissions --output-format json --model haiku < \/tmp\/hub-prompt\.md$/);
  assert.match(agentCommand('claude', null), /^claude -p .* < \/tmp\/hub-prompt\.md$/);
  assert.equal(agentCommand('opencode', 'opencode-go/deepseek-v4.1-flash'),
    'opencode run --auto -m opencode-go/deepseek-v4.1-flash "$(cat /tmp/hub-prompt.md)"');
  assert.throws(() => agentCommand('opencode', null), /needs a model/);
  assert.throws(() => agentCommand('claude', 'haiku; rm -rf /'), /shell would read/);
  assert.throws(() => agentCommand('codex', null), /no sandbox runner/);
});

test('claude JSON: the result is the summary; a list price is never recorded as cost', () => {
  const out = `noise\n${JSON.stringify({
    type: 'result', subtype: 'success', is_error: false, result: 'PASS', total_cost_usd: 0.0047,
    terminal_reason: 'completed', modelUsage: { 'claude-haiku-5-5': {} },
  })}\n`;
  const r = parseAgentOutput('claude', out, 0);
  assert.equal(r.ok, true);
  assert.equal(r.text, 'PASS');
  assert.equal(r.model, 'claude-haiku-5-5');
  assert.equal(r.listCostUsd, 0.0047);
  assert.equal(r.cost, undefined);
  const failed = parseAgentOutput('claude', JSON.stringify({ subtype: 'error_max_turns', is_error: true }), 1);
  assert.equal(failed.ok, false);
  assert.equal(parseAgentOutput('claude', 'no json here', 1).error, 'claude printed no JSON result');
});

test('opencode output is the summary; the exit code decides', () => {
  assert.deepEqual(parseAgentOutput('opencode', 'did it\nPASS\n', 0), { ok: true, status: 'ok', text: 'did it\nPASS', error: null });
  assert.equal(parseAgentOutput('opencode', 'boom', 2).status, 'failed');
});

test('create mounts the worktree first and the git dir read-only', () => {
  const args = createArgs({ name: 'task-1', agent: 'claude', template: 'agentichub/claude:1', tree: 'D:/r/.git/agent-worktrees/a', commonDir: 'D:/r/.git' });
  assert.deepEqual(args.slice(-3), ['claude', 'D:/r/.git/agent-worktrees/a', 'D:/r/.git:ro']);
  assert.ok(args.includes('--pull') && args[args.indexOf('--pull') + 1] === 'never');
  assert.equal(args[args.indexOf('--memory') + 1], '4g');
});

test('a sandbox prompt says not to commit, whatever the template asked', () => {
  const out = sandboxPrompt('Haz X.\n- un commit por paso lógico\n\n');
  assert.ok(out.startsWith('Haz X.\n- un commit por paso lógico\n\nModo sandbox:'));
  assert.match(out, /No hagas commit/);
  assert.match(out, /python3/);
  assert.equal(sandboxPrompt(null).trim().startsWith('Modo sandbox:'), true);
});
