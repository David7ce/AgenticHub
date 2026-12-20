// The Equipo tab: roles from roles/lead, runs per rung, the queue without prompts.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { claudeProjectDir, frontmatter, parseCodexMcp, parseOpenCodeMcp, readLeadUsage, readMcp, readRoles, readRuns, readTasks, roleOf, summarizeRuns, summarizeTasks } from '../pages/team/data.mjs';
import { formatDuration, renderHow, renderMcp, renderTeamPage } from '../pages/team/team.mjs';

function fakeHub() {
  const dir = mkdtempSync(join(tmpdir(), 'team-'));
  const agents = join(dir, 'roles', 'lead', '.claude', 'agents');
  mkdirSync(agents, { recursive: true });
  writeFileSync(join(dir, 'roles', 'lead', '.claude', 'settings.json'), JSON.stringify({ model: 'opus' }));
  writeFileSync(join(agents, 'reader.md'), '---\nname: reader\ndescription: lee\nmodel: haiku\n---\nbody');
  writeFileSync(join(agents, 'reviewer.md'), '---\r\nname: reviewer\r\nmodel: sonnet\r\n---\r\n');
  writeFileSync(join(dir, 'models.json'), JSON.stringify({ models: [
    { id: 'opencode-go/off', agent: 'opencode', tier: 'default', enabled: false },
    { id: 'opencode-go/flash', agent: 'opencode', tier: 'default' },
  ] }));
  return dir;
}

test('front matter reads key: value lines with either line ending', () => {
  assert.deepEqual(frontmatter('---\r\nname: a\r\nmodel: haiku\r\n---\r\n'), { name: 'a', model: 'haiku' });
  assert.deepEqual(frontmatter('no block'), {});
});

test('roles come from the role files: lead model, subagents and the enabled default worker', () => {
  const dir = fakeHub();
  try {
    const roles = readRoles(dir);
    assert.equal(roles.available, true);
    assert.equal(roles.lead.model, 'opus');
    assert.deepEqual(roles.helpers.map((h) => [h.name, h.model]), [['reader', 'haiku'], ['reviewer', 'sonnet']]);
    assert.deepEqual(roles.workers.map((w) => [w.role, w.model]), [['opencode', 'opencode-go/flash'], ['haiku', 'haiku'], ['sonnet', 'sonnet']]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const none = readRoles(join(tmpdir(), 'no-such-hub-xyz'));
  assert.equal(none.available, false);
  assert.deepEqual(none.helpers, []);
});

test('a run belongs to OpenCode or to its Claude model family', () => {
  assert.equal(roleOf({ agent: 'opencode', model: 'x' }), 'opencode');
  assert.equal(roleOf({ agent: 'claude', model: 'claude-haiku-5-5' }), 'haiku');
  assert.equal(roleOf({ agent: 'claude', model: 'sonnet' }), 'sonnet');
  assert.equal(roleOf({ agent: 'claude' }), 'claude');
});

test('only queue runs inside the window are read; bad lines are skipped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'team-runs-'));
  const path = join(dir, 'runs.jsonl');
  writeFileSync(path, [
    JSON.stringify({ time: '2026-12-06T10:00:00Z', agent: 'opencode', taskId: 't1', status: 'ok' }),
    JSON.stringify({ time: '2026-12-06T10:00:00Z', agent: 'opencode', taskId: null, status: 'ok' }),
    JSON.stringify({ time: '2026-10-01T10:00:00Z', agent: 'opencode', taskId: 't0', status: 'ok' }),
    '{broken',
  ].join('\n'));
  try {
    const runs = readRuns(path, { now: new Date('2026-12-06T12:00:00Z'), days: 30 });
    assert.deepEqual(runs.map((r) => r.taskId), ['t1']);
    assert.deepEqual(readRuns(join(dir, 'missing.jsonl')), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('runs add up per rung; list price stays apart from money', () => {
  const s = summarizeRuns([
    { time: '2026-12-06T10:00:00Z', agent: 'opencode', status: 'ok', durationMs: 60_000, usage: { input_tokens: 100, output_tokens: 50 } },
    { time: '2026-12-06T11:00:00Z', agent: 'opencode', status: 'timeout', durationMs: 20_000 },
    { time: '2026-12-06T09:00:00Z', agent: 'opencode', status: 'denied' },
    { time: '2026-12-06T10:00:00Z', agent: 'claude', model: 'haiku', status: 'ok', durationMs: 5000, listCostUsd: 0.01 },
  ]);
  assert.deepEqual({ ...s.opencode }, { role: 'opencode', runs: 3, ok: 1, failed: 1, blocked: 1, tokens: 150, cost: 0, listCost: 0, lastAt: '2026-12-06T11:00:00Z', medianMs: 40_000 });
  assert.equal(s.haiku.listCost, 0.01);
  assert.equal(s.haiku.cost, 0);
});

test('the queue summary counts states and never carries prompts', () => {
  const q = summarizeTasks([
    { id: 'a', title: 'one', repo: 'D:\\W\\repo-a\\', agent: 'opencode', state: 'review', prompt: 'secret ask', created_at: '2026-12-06T10:00:00Z' },
    { id: 'b', title: 'two', repo: '/x/repo-b', agent: 'claude', model: 'sonnet', state: 'blocked', attempts: 2,
      prompt: 'p\n--- Escalada 2026: opencode -> claude sonnet ---\n', error: 'needs owner: failed', created_at: '2026-12-06T11:00:00Z' },
    { id: 'c', title: 'three', repo: 'r', agent: 'opencode', state: 'done', created_at: '2026-12-05T10:00:00Z' },
  ], { now: new Date('2026-12-06T00:00:00Z') });
  assert.equal(q.counts.review, 1);
  assert.equal(q.counts.blocked, 1);
  assert.equal(q.waitingOwner, 2);
  assert.equal(q.escalated, 1);
  assert.deepEqual([q.shown, q.hiddenClosed], [3, 0]);
  assert.deepEqual(q.rows.map((r) => [r.id, r.repo, r.role]), [['b', 'repo-b', 'sonnet'], ['a', 'repo-a', 'opencode'], ['c', 'r', 'opencode']]);
  assert.equal(q.rows[0].needsOwner, true);
  assert.ok(!JSON.stringify(q).includes('secret ask'));
});

test('a closed row leaves the page after a day; open and blocked work stays', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const q = summarizeTasks([
    { id: 'old-done', title: 'old', repo: 'r', agent: 'opencode', state: 'done', finished_at: '2026-12-07T11:59:00Z' },
    { id: 'new-done', title: 'new', repo: 'r', agent: 'opencode', state: 'done', finished_at: '2026-12-07T12:01:00Z' },
    { id: 'old-blocked', title: 'stuck', repo: 'r', agent: 'opencode', state: 'blocked', finished_at: '2026-12-01T10:00:00Z' },
    { id: 'queued', title: 'next', repo: 'r', agent: 'opencode', state: 'queued', created_at: '2026-11-01T10:00:00Z' },
  ], { now });
  assert.deepEqual(q.rows.map((r) => r.id).sort(), ['new-done', 'old-blocked', 'queued']);
  assert.deepEqual([q.total, q.shown, q.hiddenClosed], [4, 3, 1]);
  assert.equal(q.counts.done, 2);
});

test('a failing hubctl leaves the queue empty with the reason', () => {
  const dir = mkdtempSync(join(tmpdir(), 'team-hub-'));
  mkdirSync(join(dir, 'hubctl'));
  writeFileSync(join(dir, 'hubctl', 'hubctl.mjs'), '');
  try {
    const failed = readTasks({ hubDir: dir, run: () => ({ status: 1, stderr: 'boom\nmore' }) });
    assert.deepEqual(failed, { tasks: [], error: 'boom' });
    const ok = readTasks({ hubDir: dir, run: () => ({ status: 0, stdout: '[{"id":"t"}]' }) });
    assert.deepEqual(ok, { tasks: [{ id: 't' }], error: null });
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(readTasks({ hubDir: join(tmpdir(), 'no-hub-xyz') }).error, 'agent-hub not found');
});

test('the page renders the org chart, the queue and escapes task titles', () => {
  const dir = fakeHub();
  try {
    const html = renderTeamPage({
      days: 30,
      roles: readRoles(dir),
      runs: summarizeRuns([{ time: '2026-12-06T10:00:00Z', agent: 'opencode', status: 'ok', durationMs: 63_000 }]),
      queue: summarizeTasks([{ id: 't1', title: '<b>x</b>', repo: 'r', agent: 'opencode', state: 'review', created_at: '2026-12-06T10:00:00Z' }]),
      tasksError: null,
    }, { generatedAt: 'now' });
    assert.match(html, /<a id="tabTeam" href="team\.html" aria-current="page">/);
    assert.match(html, /data-role="opencode"/);
    assert.match(html, /<code>flash<\/code>/);
    assert.match(html, /1 min 03 s/);
    assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && !html.includes('<b>x</b>'));
    for (const marker of ['<!--TM_', '{{']) assert.ok(!html.includes(marker), marker);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a parked lead is marked and closed rows leave the queue after a day', () => {
  const dir = fakeHub();
  try {
    const html = renderTeamPage({
      days: 30, leadParked: true, roles: readRoles(dir), runs: {},
      queue: summarizeTasks([
        { id: 'a', title: 't', repo: 'r', agent: 'opencode', state: 'done', finished_at: '2026-12-01T00:00:00Z' },
      ], { now: new Date('2026-12-08T00:00:00Z') }),
      tasksError: null,
    });
    assert.match(html, /data-parked/);
    assert.match(html, /data-k="leadParked"/);
    assert.match(html, /data-k="closedHidden"/);
    assert.match(html, /La cola está vacía/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('team copy has the same keys in both languages and covers every label', () => {
  const source = readFileSync(new URL('../pages/team/team.js', import.meta.url), 'utf8');
  const context = {};
  vm.runInNewContext(`${source.replace(/\(\(\) => \{[\s\S]*\}\)\(\);\s*$/, '')}\nthis.TEAM_COPY = TEAM_COPY;`, context);
  const { es, en } = context.TEAM_COPY;
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  const dir = fakeHub();
  try {
    const html = renderTeamPage({
      days: 30, roles: readRoles(dir), runs: summarizeRuns([{ time: 't', agent: 'opencode', status: 'ok', listCostUsd: 1, cost: 1 }]),
      queue: summarizeTasks([{ id: 't', title: 't', repo: 'r', agent: 'opencode', state: 'blocked', error: 'needs owner: x', prompt: '\n--- Escalada ', created_at: 'x' }]),
      tasksError: 'down',
    });
    const keys = new Set([...html.matchAll(/data-k="([^"]+)"/g)].map((m) => m[1]));
    for (const key of keys) assert.ok(key in es, `missing copy for ${key}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('durations read as seconds or minutes', () => {
  assert.equal(formatDuration(null), '—');
  assert.equal(formatDuration(9_400), '9 s');
  assert.equal(formatDuration(125_000), '2 min 05 s');
});

test('the lead spend comes from its own transcripts, split by subagent, deduped and without text', () => {
  const hub = fakeHub();
  const projects = mkdtempSync(join(tmpdir(), 'team-claude-'));
  try {
    assert.equal(claudeProjectDir('D:/W s/agent-hub'), 'D--W-s-agent-hub');
    assert.deepEqual(readLeadUsage({ hubDir: hub, projectsDir: projects }), { available: false, roles: {} });
    // Claude Code may write the drive letter in either case.
    const dir = join(projects, claudeProjectDir(join(hub, 'roles', 'lead')).toLowerCase());
    const sub = join(dir, 's1', 'subagents');
    mkdirSync(sub, { recursive: true });
    const line = (id, model, time, usage, extra = {}) => JSON.stringify({ sessionId: 's1', timestamp: time, message: { id, model, usage, content: 'secret prompt' }, ...extra });
    const u = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000 };
    writeFileSync(join(dir, 's1.jsonl'), [
      line('m1', 'claude-opus-5-5', '2026-12-06T10:00:00Z', { ...u, output_tokens: 1 }),
      line('m1', 'claude-opus-5-5', '2026-12-06T10:00:01Z', u), // streamed snapshot of m1: counted once, last wins
      line('m2', 'claude-opus-5-5', '2026-10-01T10:00:00Z', u), // outside the 30 days
      line('m3', '<synthetic>', '2026-12-06T10:00:00Z', u),
      'not json',
    ].join('\n'));
    writeFileSync(join(sub, 'agent-a.jsonl'), line('r1', 'claude-haiku-5-5', '2026-12-06T11:00:00Z', u));
    writeFileSync(join(sub, 'agent-a.meta.json'), JSON.stringify({ agentType: 'reader' }));
    writeFileSync(join(sub, 'agent-b.jsonl'), line('x1', 'claude-sonnet-5-5', '2026-12-06T11:00:00Z', u));
    const usage = readLeadUsage({ hubDir: hub, projectsDir: projects, now: new Date('2026-12-07T00:00:00Z') });
    assert.equal(usage.available, true);
    assert.deepEqual(usage.roles.lead, { role: 'lead', sessions: 1, messages: 1, models: ['claude-opus-5-5'], tokens: 115, cacheRead: 1000, lastAt: '2026-12-06T10:00:01.000Z' });
    assert.equal(usage.roles.reader.tokens, 115);
    assert.equal(usage.roles.subagent.models[0], 'claude-sonnet-5-5');
    assert.ok(!JSON.stringify(usage).includes('secret'));

    const html = renderTeamPage({
      days: 30, roles: readRoles(hub), runs: {}, leadUsage: usage,
      queue: summarizeTasks([]), tasksError: null,
    });
    assert.match(html, /data-k="planNote"/);
    assert.match(html, /data-k="workTokens"/);
    const source = readFileSync(new URL('../pages/team/team.js', import.meta.url), 'utf8');
    const ctx = {};
    vm.runInNewContext(`${source.split('(() => {')[0]}; this.copy = TEAM_COPY;`, ctx);
    for (const key of new Set([...html.matchAll(/data-k="([^"]+)"/g)].map((m) => m[1]))) {
      assert.ok(key in ctx.copy.es && key in ctx.copy.en, `missing copy for ${key}`);
    }
  } finally {
    rmSync(hub, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
  }
});

test('the how-it-works section embeds the three diagrams and survives a missing one', () => {
  assert.equal(renderHow().match(/data:image\/svg\+xml;base64,/g)?.length, 3);
  const missing = renderHow(join(tmpdir(), 'no-such-assets-xyz'));
  assert.doesNotMatch(missing, /<img/);
  assert.match(missing, /agentichub-panel\.svg/);
});

test('MCP servers: Codex tables, OpenCode maps and Claude files give names and transport, never secrets', () => {
  assert.deepEqual(parseCodexMcp('[mcp_servers.a]\ncommand = "x"\n\n[mcp_servers.a.env]\nKEY = "secret"\n\n[mcp_servers."b c"]\nurl = "https://h/mcp"\nenabled = false\n\n[other]\nurl = "u"\n'),
    [{ name: 'a', transport: 'local', enabled: true }, { name: 'b c', transport: 'remote', enabled: false }]);
  assert.deepEqual(parseOpenCodeMcp({ mcp: { servers: { x: { type: 'remote', url: 'https://h' } } } }), [{ name: 'x', transport: 'remote', enabled: true }]);
  assert.deepEqual(parseOpenCodeMcp({ mcp: { y: { type: 'local', command: ['c'], enabled: false }, z: true } }), [{ name: 'y', transport: 'local', enabled: false }]);
  assert.deepEqual(parseOpenCodeMcp({}), []);

  const dir = mkdtempSync(join(tmpdir(), 'mcp-'));
  try {
    const home = join(dir, 'home');
    const hubRoot = join(dir, 'hub');
    mkdirSync(join(home, '.codex'), { recursive: true });
    mkdirSync(hubRoot, { recursive: true });
    writeFileSync(join(home, '.claude.json'), JSON.stringify({
      mcpServers: { shared: { command: 'node', args: ['TOKEN-ARG'] }, web: { type: 'http', url: 'https://secret.example/mcp', headers: { Authorization: 'Bearer SECRET' } } },
      projects: { p: { mcpServers: { only: { command: 'x' } } }, [join(dir, 'music')]: {} },
    }));
    mkdirSync(join(dir, 'music'), { recursive: true });
    writeFileSync(join(dir, 'music', '.mcp.json'), JSON.stringify({ mcpServers: { daw: { type: 'stdio', command: 'node', args: ['TOKEN-ARG'] } } }));
    writeFileSync(join(home, '.codex', 'config.toml'), '[mcp_servers.shared]\ncommand = "node"\n[mcp_servers.shared.env]\nK = "SECRET"\n');
    writeFileSync(join(hubRoot, 'opencode.json'), JSON.stringify({ mcp: { servers: { shared: { type: 'local', command: ['node'] } } } }));
    const mcp = readMcp({ home, hubRoot, codexDir: join(home, '.codex'), openCodeDir: join(dir, 'none') });
    assert.deepEqual(mcp.servers.map((s) => s.name), ['daw', 'only', 'shared', 'web']);
    assert.deepEqual(mcp.servers.find((s) => s.name === 'daw').clients.claude.scopes, ['project']);
    assert.deepEqual(Object.keys(mcp.servers.find((s) => s.name === 'shared').clients), ['claude', 'opencode', 'codex']);
    assert.equal(mcp.servers.find((s) => s.name === 'web').transport, 'remote');
    assert.deepEqual(mcp.servers.find((s) => s.name === 'only').clients.claude.scopes, ['project']);
    assert.ok(!/SECRET|TOKEN-ARG|secret\.example/.test(JSON.stringify(mcp)), 'no commands, URLs or keys in the data');
    assert.equal(readMcp({ home: join(dir, 'empty'), hubRoot: join(dir, 'empty'), codexDir: join(dir, 'empty'), openCodeDir: join(dir, 'empty') }).available, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the MCP card is collapsed, escapes names and has copy in both languages', () => {
  const source = readFileSync(new URL('../pages/team/team.js', import.meta.url), 'utf8');
  const context = {};
  vm.runInNewContext(`${source.replace(/\(\(\) => \{[\s\S]*\}\)\(\);\s*$/, '')}\nthis.TEAM_COPY = TEAM_COPY;`, context);
  const { es, en } = context.TEAM_COPY;
  const mcp = { available: true, clients: ['claude', 'codex'], servers: [
    { name: '<b>x</b>', transport: 'remote', clients: { claude: { scopes: ['user', 'plugin'], enabled: true }, codex: { scopes: ['user'], enabled: false } } },
  ] };
  const html = renderMcp({ mcp });
  assert.match(html, /<details class="tm-more tm-mcp-list">/);
  assert.ok(!/<details[^>]*\sopen/.test(html));
  assert.ok(!html.includes('<b>x</b>') && html.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.match(html, /tm-off/);
  for (const key of new Set([...html.matchAll(/data-k="([^"]+)"/g)].map((m) => m[1]))) assert.ok(key in es && key in en, `missing copy for ${key}`);
  assert.equal(renderMcp({}), '');
  assert.match(renderMcp({ mcp: { available: false, clients: [], servers: [] } }), /mcpNone/);
});
