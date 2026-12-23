import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHandoffPrompt, MAX_PROMPT } from '../commands/handoff.mjs';

const fakeGit = (args) => {
  const cmd = args.join(' ');
  const out = cmd.includes('status') ? ' M a.js' : cmd.includes('log') ? 'abc123 fix' : 'main';
  return { status: 0, stdout: out };
};

test('the prompt names the target, the changes, the note, and stays under the cap', () => {
  const prompt = buildHandoffPrompt({
    cwd: 'D:/r', target: 'codex', note: 'x'.repeat(5000), run: (_c, args) => fakeGit(args),
  });
  assert.match(prompt, /You are codex/);
  assert.match(prompt, /M a\.js/);
  assert.match(prompt, /abc123 fix/);
  assert.ok(prompt.length <= MAX_PROMPT);
});

test('a failover prompt carries the original task and still respects the cap', () => {
  const prompt = buildHandoffPrompt({
    cwd: 'D:/r', target: 'opencode', from: 'claude', task: 'Fix the parser bug in src/p.js '.repeat(200),
    run: (_c, args) => fakeGit(args),
  });
  assert.match(prompt, /Task to carry out/);
  assert.match(prompt, /Fix the parser bug/);
  assert.ok(prompt.length <= MAX_PROMPT);
});

test('the prompt points at notes that exist, and at none when there are none', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'handoff-notes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const build = () => buildHandoffPrompt({ cwd: 'D:/r', target: 'codex', run: (_c, args) => fakeGit(args), workingDir: dir });
  assert.doesNotMatch(build(), /ROADMAP|docs\/agent/);
  writeFileSync(join(dir, 'ROADMAP.md'), '# R\n');
  assert.ok(build().includes(join(dir, 'ROADMAP.md')));
});
