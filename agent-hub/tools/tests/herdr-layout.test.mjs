import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planLayout } from '../herdr-layout.mjs';

test('the layout makes a workspace, three splits, one start per agent and a live pane', () => {
  const plan = planLayout({ cwd: 'D:/r', label: 'AgentHub', agents: true, all: true });
  assert.deepEqual(plan.map((s) => s.id), ['main', 'codex', 'claude', 'live', 'start-opencode', 'start-codex', 'start-claude', 'run-live']);
  const ids = { main: 'w1:p1', codex: 'w1:p2', claude: 'w1:p3', live: 'w1:p4' };
  const args = (id) => { const s = plan.find((p) => p.id === id); return typeof s.args === 'function' ? s.args(ids) : s.args; };
  assert.deepEqual(args('start-codex'), ['agent', 'start', 'codex', '--kind', 'codex', '--pane', 'w1:p2']);
  assert.deepEqual(args('start-opencode').slice(-2), ['--pane', 'w1:p1']);
  assert.ok(args('run-live').join(' ').includes('hubctl.mjs live'));
});

test('default starts only OpenCode in one pane', () => {
  const plan = planLayout({ cwd: 'D:/r', label: 'x' });
  assert.deepEqual(plan.map((s) => s.id), ['main', 'start-opencode']);
});

test('--no-agents starts nothing', () => {
  const plan = planLayout({ cwd: 'D:/r', label: 'x', agents: false });
  assert.ok(!plan.some((s) => s.id.startsWith('start-')));
});

test('the CLI entry point runs a dry plan without starting Herdr', () => {
  const script = fileURLToPath(new URL('../herdr-layout.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--dry-run'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /herdr workspace create/);
  assert.match(result.stdout, /herdr agent start opencode/);
});

test('--watch is a control room: live plus the per-run tab supervisor, no agents', () => {
  const plan = planLayout({ cwd: 'D:/r', label: 'x', watch: true });
  assert.deepEqual(plan.map((s) => s.id), ['main', 'agents', 'run-live', 'run-agents']);
  const ids = { main: 'p1', agents: 'p2' };
  assert.match(plan[2].args(ids).at(-1), /hubctl\.mjs live$/);
  assert.match(plan[3].args(ids).at(-1), /hubctl\.mjs watch --herdr-agents$/);
  assert.ok(!plan.some((s) => s.id.startsWith('start-')));
});
