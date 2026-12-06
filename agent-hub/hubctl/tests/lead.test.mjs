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
