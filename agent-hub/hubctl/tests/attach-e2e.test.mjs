import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hubctl = fileURLToPath(new URL('../hubctl.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('../../mcp/tests/fixtures/fake-acp-agent.mjs', import.meta.url));

test('attach continues a session with an agent that only supports load', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hubctl-attach-'));
  const cwd = join(dir, 'tree');
  const registry = join(dir, 'agents.json');
  const consent = join(dir, 'consent.json');
  const log = join(dir, 'runs.jsonl');
  mkdirSync(cwd);
  writeFileSync(registry, JSON.stringify({ agents: { fake: { command: process.execPath, args: [fixture], env: { FAKE_ACP_CAPS: 'load' } } } }));
  writeFileSync(consent, JSON.stringify({ fake: { enabled: true, overseerAck: true, expires: '2099-01-01T00:00:00Z' } }));
  const result = spawnSync(process.execPath, [hubctl, 'attach', 'fake-session-1', '--agent', 'fake',
    '--cwd', cwd, '--permission', 'allow-all', '--prompt', 'ping', '--json'], {
    encoding: 'utf8', env: { ...process.env, AGENT_HUB_REGISTRY: registry, AGENT_HUB_CONSENT: consent,
      AGENT_HUB_LOG: log, AGENT_HUB_RESULTS: join(dir, 'results'), AGENT_HUB_LOCKS: join(dir, 'locks') },
  });
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(record.sessionMode, 'load');
  assert.equal(record.sessionId, 'fake-session-1');
  assert.equal(record.status, 'ok');
});
