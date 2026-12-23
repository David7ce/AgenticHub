import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = new URL('../../../.claude/skills/deepseek/permissions.json', import.meta.url);
const rules = JSON.parse(readFileSync(file, 'utf8')).agents.delegado.permissions;

test('the delegate cannot edit files that run code later or widen permissions', () => {
  const denied = new Set(rules.filter((r) => r.action === 'edit' && r.effect === 'deny').map((r) => r.resource));
  for (const path of ['.git', '.githooks', '.vscode', '.claude', '.opencode']) {
    assert.ok(denied.has(`${path}/*`) && denied.has(`*/${path}/*`), path);
  }
  for (const name of ['.mcp.json', 'opencode.json*']) {
    assert.ok(denied.has(name) && denied.has(`*/${name}`), name);
  }
});
