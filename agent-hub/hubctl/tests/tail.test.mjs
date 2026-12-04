// Unit tests for `hubctl tail` and `hubctl watch`: formatting transcript
// records, choosing the session a target names, splitting appended bytes into
// records, and the terminal layout.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createFormatter, renderLine, resolveTargets, sessionLabel, shortPath, splitRecords, textDelta } from '../tail.mjs';
import { planAgentTabs, tailCommand, windowsTerminalArgs } from '../commands/watch.mjs';

test('a read or edit shows the file it touches, relative to the agent worktree', () => {
  assert.equal(shortPath('D:\\R\\.git\\agent-worktrees\\w1\\src\\a.py'), 'src/a.py');
  assert.equal(shortPath('/home/x/b.ts'), '/home/x/b.ts');
  const fmt = createFormatter();
  const [line] = fmt.push({ t: T, kind: 'tool', id: 'p', title: 'read', toolKind: 'read', status: 'pending', path: 'D:\\R\\.git\\agent-worktrees\\w1\\README.md' });
  assert.equal(line.text, 'read README.md');
  const [edit] = createFormatter().push({ t: T, kind: 'tool', id: 'e', title: 'Edit config', toolKind: 'edit', status: 'in_progress', path: '/r/c.json' });
  assert.equal(edit.text, 'Edit config · /r/c.json');
});

test('a live run does not repeat its prose at the stop; a finished one shows it', () => {
  const live = createFormatter({ liveText: true });
  live.push({ t: T, kind: 'text', text: 'done' });
  assert.deepEqual(live.push({ t: T, kind: 'stop', reason: 'end_turn' }).map((l) => l.type), ['stop']);
});

test('textDelta returns only what the redacted tail gained, or the tail after a gap', () => {
  assert.equal(textDelta('', 'hola'), 'hola');
  assert.equal(textDelta('hola', 'hola mundo'), ' mundo');
  const prev = 'x'.repeat(10) + 'a'.repeat(40) + 'END-OF-PREVIOUS-WINDOW-MARKER';
  assert.equal(textDelta(prev, prev.slice(20) + ' more'), ' more');
  assert.equal(textDelta('abc', 'abc'), '');
  assert.match(textDelta('z'.repeat(200), 'completely different'), /^… /);
});

test('the tab supervisor opens one tab per new active run and marks finished ones once', () => {
  const known = new Map();
  const run = { sessionId: 's1', agent: 'opencode', cwd: 'D:\\Repo\\.git\\agent-worktrees\\w', alive: true };
  let plan = planAgentTabs({ known, inflight: [run, { sessionId: 's2', alive: false }, { pid: 3 }] });
  assert.deepEqual(plan.open, [{ sessionId: 's1', label: 'opencode:Repo' }]);
  known.set('s1', { tabId: 't1', label: 'opencode:Repo', done: false });
  assert.deepEqual(planAgentTabs({ known, inflight: [run] }), { open: [], finish: [] });
  plan = planAgentTabs({ known, inflight: [] });
  assert.equal(plan.finish[0].tabId, 't1');
  known.set('s1', { ...known.get('s1'), done: true });
  assert.deepEqual(planAgentTabs({ known, inflight: [] }).finish, []);
  assert.equal(tailCommand('ses_1', { node: 'node', entry: 'D:\\h\\hubctl.mjs' }), 'node "D:\\h\\hubctl.mjs" tail ses_1 --lines 200');
});

const T = '2026-12-04T05:00:00Z';

test('a tool call prints once, with the specific title that arrives after the generic one', () => {
  const fmt = createFormatter();
  assert.deepEqual(fmt.push({ t: T, kind: 'tool', id: 'a', title: 'shell', toolKind: 'execute', status: 'pending' }), []);
  const lines = fmt.push({ t: T, kind: 'tool', id: 'a', title: 'npm test', toolKind: 'execute', status: 'in_progress' });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].type, 'tool');
  assert.equal(lines[0].text, 'npm test');
  assert.deepEqual(fmt.push({ t: T, kind: 'tool', id: 'a', title: '', toolKind: '', status: 'completed' }), []);
});

test('a call that finishes with only a generic title still prints, and a failure is marked', () => {
  const fmt = createFormatter();
  fmt.push({ t: T, kind: 'tool', id: 'r', title: 'read', toolKind: 'read', status: 'pending' });
  const done = fmt.push({ t: T, kind: 'tool', id: 'r', title: '', status: 'completed' });
  assert.equal(done[0].text, 'read');
  const failed = fmt.push({ t: T, kind: 'tool', id: 'x', title: 'make build', toolKind: 'execute', status: 'failed' });
  assert.deepEqual(failed.map((l) => l.type), ['tool', 'failed']);
});

test('text chunks merge into one line, flushed before the next event', () => {
  const fmt = createFormatter({ width: 200 });
  assert.deepEqual(fmt.push({ t: T, kind: 'text', text: 'Hola ' }), []);
  fmt.push({ t: T, kind: 'text', text: 'mundo\n\nfin' });
  const lines = fmt.push({ t: T, kind: 'stop', reason: 'end_turn', status: 'ok' });
  assert.deepEqual(lines.map((l) => [l.type, l.text]), [['text', 'Hola mundo fin'], ['stop', 'end_turn']]);
});

test('long text is cut to the width; permission shows its decision; usage shows cost', () => {
  const [prompt] = createFormatter({ width: 10 }).push({ t: T, kind: 'prompt', text: 'a'.repeat(50) });
  assert.equal(prompt.text.length, 10);
  const [perm] = createFormatter().push({ t: T, kind: 'permission', title: 'edit x', decision: 'allow' });
  assert.equal(perm.text, 'edit x → allow');
  assert.deepEqual(createFormatter().push({ t: T, kind: 'usage', cost: null }), []);
  assert.equal(createFormatter().push({ t: T, kind: 'usage', cost: 0.5 })[0].text, 'cost $0.5000');
});

test('renderLine prints the clock, an optional label, and no escapes without colour', () => {
  const out = renderLine({ t: T, type: 'tool', kind: 'execute', text: 'ls' }, { color: false, label: 'opencode:repo' });
  assert.equal(out, '05:00:00 [opencode:repo] $ ls');
  assert.match(renderLine({ t: T, type: 'failed', text: 'x' }, { color: true }), /\x1b\[31m/);
});

test('sessionLabel names the repo, skipping the worktree folders', () => {
  assert.equal(sessionLabel({ agent: 'opencode', cwd: 'D:\\W\\Repo\\.git\\agent-worktrees\\2026-x' }), 'opencode:Repo');
  assert.equal(sessionLabel({ agent: 'codex', cwd: '/home/d7/proj' }), 'codex:proj');
  assert.equal(sessionLabel({ agent: 'opencode', cwd: 'C:\\Temp\\agenthub-readonly\\14bb', projectCwd: 'D:\\W\\Hub\\.git\\agent-worktrees\\x' }), 'opencode:Hub');
});

const inflight = [
  { pid: 1, agent: 'opencode', cwd: 'D:\\A\\.git\\agent-worktrees\\w1', started: '2026-12-04T04:00:00Z', sessionId: 's1' },
  { pid: 2, agent: 'codex', cwd: 'D:\\B', started: '2026-12-04T05:00:00Z', sessionId: 's2' },
  { pid: 3, agent: 'claude', cwd: 'D:\\C', started: '2026-12-04T06:00:00Z' },
];

test('no target picks the newest active run with a session, else the newest transcript', () => {
  assert.equal(resolveTargets({ inflight })[0].sessionId, 's2');
  assert.deepEqual(resolveTargets({ newest: 'old' }), [{ sessionId: 'old', label: 'latest', live: false }]);
  assert.deepEqual(resolveTargets({}), []);
});

test('--all follows every active run that has a session', () => {
  assert.deepEqual(resolveTargets({ all: true, inflight }).map((t) => t.sessionId), ['s1', 's2']);
});

test('a run whose pid is dead is not followed as live', () => {
  const dead = [{ pid: 9, agent: 'opencode', cwd: 'D:\\Z', started: '2026-12-04T09:00:00Z', sessionId: 'sz', alive: false }];
  assert.deepEqual(resolveTargets({ all: true, inflight: dead }), []);
  assert.throws(() => resolveTargets({ target: '9', inflight: dead }), /no active run/);
  assert.equal(resolveTargets({ target: 'sz', inflight: dead })[0].live, false);
});

test('a task resolves to its running worktree, else its last logged run', () => {
  const tasks = [{ id: 't-1', worktree: 'd:/a/.git/agent-worktrees/w1' }];
  assert.equal(resolveTargets({ target: 't-1', inflight, tasks })[0].sessionId, 's1');
  const runs = [
    { taskId: 't-2', sessionId: 'old', agent: 'opencode', cwd: 'D:\\X' },
    { taskId: 't-2', sessionId: 'new', agent: 'opencode', cwd: 'D:\\X' },
  ];
  const [done] = resolveTargets({ target: 't-2', runs, tasks: [] });
  assert.equal(done.sessionId, 'new');
  assert.equal(done.live, false);
  assert.throws(() => resolveTargets({ target: 't-9', runs, tasks: [] }), /no run found/);
});

test('a pid or session id selects that run', () => {
  assert.equal(resolveTargets({ target: '2', inflight })[0].sessionId, 's2');
  assert.throws(() => resolveTargets({ target: '99', inflight }), /no active run/);
  assert.equal(resolveTargets({ target: 's1', inflight })[0].live, true);
  assert.equal(resolveTargets({ target: 'ses_other', inflight })[0].live, false);
});

test('splitRecords keeps a partial trailing line and skips torn ones', () => {
  const first = splitRecords('', '{"kind":"text","text":"a"}\n{"kind":"to');
  assert.equal(first.records.length, 1);
  const second = splitRecords(first.rest, 'ol"}\nnot json\n');
  assert.deepEqual(second.records, [{ kind: 'tool' }]);
  assert.equal(second.rest, '');
});

test('the watch window puts live on top and tail --all below, in one new window', () => {
  const args = windowsTerminalArgs({ cwd: 'D:\\hub', node: 'node', entry: 'hubctl.mjs' });
  assert.deepEqual(args.slice(0, 3), ['-w', 'new', 'new-tab']);
  const split = args.indexOf(';');
  assert.equal(args[split - 1], 'live');
  assert.ok(args.includes('split-pane'));
  assert.deepEqual(args.slice(-2), ['tail', '--all']);
});

test('tasks run --herdr uses the caller workspace or AgentHub watch, and drops --herdr from the queue command', async () => {
  const { pickWorkspace, queueCommand } = await import('../commands/watch.mjs');
  assert.equal(pickWorkspace([{ label: 'AgentHub watch', workspace_id: 'w5' }], {}), 'w5');
  assert.equal(pickWorkspace([{ label: 'other', workspace_id: 'w1' }], { HERDR_WORKSPACE_ID: 'w9' }), 'w9');
  assert.equal(pickWorkspace([{ label: 'other', workspace_id: 'w1' }], {}), null);
  assert.equal(
    queueCommand(['--parallel', '3', '--herdr', '--permission', 'allow-all'], { node: 'node', entry: 'D:\h\hubctl.mjs' }),
    'node "D:\h\hubctl.mjs" tasks run --parallel 3 --permission allow-all',
  );
});
