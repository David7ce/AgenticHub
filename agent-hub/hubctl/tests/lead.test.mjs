// lead.test.mjs -- the lead's command line: Opus at medium effort by default,
// its own settings file always, and no free-form values.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { LEAD_DIR, herdrResult, leadCommand } from '../commands/lead.mjs';

test('defaults to opus at medium effort with its own settings', () => {
  assert.deepEqual(leadCommand([]), ['claude', '--model', 'opus', '--effort', 'medium', '--settings', '.claude/settings.json']);
  assert.deepEqual(leadCommand(['--model', 'sonnet', '--effort', 'high']).slice(1, 5), ['--model', 'sonnet', '--effort', 'high']);
});

test('refuses models and efforts outside the list', () => {
  assert.throws(() => leadCommand(['--model', 'haiku']), /opus or sonnet/);
  assert.throws(() => leadCommand(['--effort', 'medium; rm -rf /']), /--effort/);
});

test('the role folder has its instructions, settings and both helpers', () => {
  for (const file of ['CLAUDE.md', 'hub.mjs', '.claude/settings.json', '.claude/agents/reader.md', '.claude/agents/reviewer.md']) {
    assert.ok(existsSync(join(LEAD_DIR, file)), file);
  }
  const settings = JSON.parse(readFileSync(join(LEAD_DIR, '.claude', 'settings.json'), 'utf8'));
  const { allow, deny } = settings.permissions;
  assert.ok(deny.includes('Edit') && deny.includes('Write'));
  assert.ok(deny.some((rule) => rule.includes('tasks accept')));
  assert.ok(!allow.some((rule) => /tasks (accept|done|retry)|git/.test(rule)));
  assert.ok(allow.includes('Bash(node hub.mjs tasks run --sandbox *)'), 'run is allowed only with --sandbox');
  assert.match(readFileSync(join(LEAD_DIR, '.claude', 'agents', 'reader.md'), 'utf8'), /^model: haiku$/m);
  assert.match(readFileSync(join(LEAD_DIR, '.claude', 'agents', 'reviewer.md'), 'utf8'), /^model: sonnet$/m);
});

test('Herdr replies are read from their result envelope', () => {
  // A real `herdr workspace list` answer: the list sits under `result`.
  const reply = '{"id":"cli:workspace:list","result":{"type":"workspace_list","workspaces":[{"label":"AgentHub watch","workspace_id":"w5"}]}}';
  assert.equal(herdrResult(reply).workspaces[0].workspace_id, 'w5');
  assert.deepEqual(herdrResult('not json'), {});
  assert.deepEqual(herdrResult(''), {});
});

test('--continue resumes the lead conversation', () => {
  assert.equal(leadCommand(['--continue']).at(-1), '--continue');
  assert.ok(!leadCommand([]).includes('--continue'));
});

test('a restored pane is a bare PowerShell prompt; a running one is not', async () => {
  const { idleShell } = await import('../commands/lead.mjs');
  assert.equal(idleShell(String.raw`PS D:\Workspaces\AgenticHub\agent-hub\roles\lead>` + '\n\n\n'), true);
  assert.equal(idleShell(String.raw`PS D:\x> claude --model opus` + '\n╭─ Claude Code ─╮\n│ > │'), false);
  assert.equal(idleShell('2 review · 0 running · $0.00'), false);
  assert.equal(idleShell(''), false);
});

test('findLeadTab finds the lead tab (with or without its state mark) and its panes', async () => {
  const { findLeadTab } = await import('../commands/lead.mjs');
  const tabs = { w1: [{ tab_id: 'w1:t1', label: 'cola' }], w8: [{ tab_id: 'w8:t1', label: '1' }, { tab_id: 'w8:t2', label: 'lead ○' }] };
  const panes = { w1: [], w8: [{ pane_id: 'w8:p1', tab_id: 'w8:t1' }, { pane_id: 'w8:p2', tab_id: 'w8:t2' }, { pane_id: 'w8:p3', tab_id: 'w8:t2' }] };
  const found = findLeadTab([{ workspace_id: 'w1' }, { workspace_id: 'w8' }], (id) => tabs[id], (id) => panes[id]);
  assert.equal(found.workspace, 'w8');
  assert.deepEqual(found.panes.map((p) => p.pane_id), ['w8:p2', 'w8:p3']);
  assert.equal(findLeadTab([{ workspace_id: 'w1' }], (id) => tabs[id], (id) => panes[id]), null);
  assert.equal(findLeadTab([{ workspace_id: 'w9' }], () => [{ tab_id: 'x', label: 'leader-board' }], () => []), null);
});
