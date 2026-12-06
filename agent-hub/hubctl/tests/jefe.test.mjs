// jefe.test.mjs -- the lead's command line: Opus at medium effort by default,
// its own settings file always, and no free-form values.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { JEFE_DIR, jefeCommand } from '../commands/jefe.mjs';

test('defaults to opus at medium effort with its own settings', () => {
  assert.deepEqual(jefeCommand([]), ['claude', '--model', 'opus', '--effort', 'medium', '--settings', '.claude/settings.json']);
  assert.deepEqual(jefeCommand(['--model', 'sonnet', '--effort', 'high']).slice(1, 5), ['--model', 'sonnet', '--effort', 'high']);
});

test('refuses models and efforts outside the list', () => {
  assert.throws(() => jefeCommand(['--model', 'haiku']), /opus or sonnet/);
  assert.throws(() => jefeCommand(['--effort', 'medium; rm -rf /']), /--effort/);
});

test('the role folder has its instructions, settings and both helpers', () => {
  for (const file of ['CLAUDE.md', 'hub.mjs', '.claude/settings.json', '.claude/agents/lector.md', '.claude/agents/revisor.md']) {
    assert.ok(existsSync(join(JEFE_DIR, file)), file);
  }
  const settings = JSON.parse(readFileSync(join(JEFE_DIR, '.claude', 'settings.json'), 'utf8'));
  const { allow, deny } = settings.permissions;
  assert.ok(deny.includes('Edit') && deny.includes('Write'));
  assert.ok(deny.some((rule) => rule.includes('tasks accept')));
  assert.ok(!allow.some((rule) => /tasks (accept|done|retry)|git/.test(rule)));
  assert.ok(allow.includes('Bash(node hub.mjs tasks run --sandbox *)'), 'run is allowed only with --sandbox');
  assert.match(readFileSync(join(JEFE_DIR, '.claude', 'agents', 'lector.md'), 'utf8'), /^model: haiku$/m);
  assert.match(readFileSync(join(JEFE_DIR, '.claude', 'agents', 'revisor.md'), 'utf8'), /^model: sonnet$/m);
});
