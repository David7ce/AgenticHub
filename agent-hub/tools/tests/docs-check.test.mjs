import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { checkDocumentation } from '../docs-check.mjs';

function fixture(t, readme) {
  const root = mkdtempSync(join(tmpdir(), 'hub-docs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'README.md'), readme);
  writeFileSync(join(root, 'AGENTS.md'), '[Guide](docs/guide.md)\n');
  writeFileSync(join(root, 'docs', 'guide.md'), '# Guide\n[Home](../README.md)\n');
  spawnSync('git', ['init', '-q'], { cwd: root });
  return root;
}

test('documentation check catches missing files while ignoring code and external URLs', (t) => {
  const root = fixture(t, '[Missing](docs/gone.md)\n[External](https://example.com)\n[Heading](#local)\n# Local\n```md\n[Example](not-a-file.md)\n```\n`[Inline](also-not-a-file.md)`\n');
  assert.deepEqual(checkDocumentation(root).errors, ['README.md: missing target docs/gone.md']);
});

test('documentation check supports relative, encoded and angle-bracket paths', (t) => {
  const root = fixture(t, '[Guide](docs/guide.md#guide)\n[Space](docs/with%20spaces.md)\n[Space](<docs/with spaces.md>)\n');
  writeFileSync(join(root, 'docs', 'with spaces.md'), '# Page\n');
  assert.deepEqual(checkDocumentation(root), { files: 4, errors: [] });
});

test('documentation check reports malformed URLs and missing root entry points', (t) => {
  const root = fixture(t, '[Bad](docs/%ZZ.md)\n');
  rmSync(join(root, 'AGENTS.md'));
  assert.deepEqual(checkDocumentation(root).errors, ['AGENTS.md: file is missing', 'README.md: invalid URL docs/%ZZ.md']);
});

test('every Markdown file is checked, except the ones git ignores', (t) => {
  const root = fixture(t, '# Home\n');
  mkdirSync(join(root, 'tools'));
  mkdirSync(join(root, 'private'));
  writeFileSync(join(root, '.gitignore'), '/private/\n');
  writeFileSync(join(root, 'tools', 'README.md'), '[Gone](gone.md)\n');
  writeFileSync(join(root, 'private', 'notes.md'), '[Gone](gone.md)\n');
  assert.deepEqual(checkDocumentation(root).errors, ['tools/README.md: missing target gone.md']);
});

test('heading anchors are checked, in the same file and in others', (t) => {
  const root = fixture(t, '# Home\n[Ok](#home)\n[Ok](docs/guide.md#guide)\n[Bad](#nope)\n[Bad](docs/guide.md#nope)\n');
  assert.deepEqual(checkDocumentation(root).errors, [
    'README.md: missing anchor #nope',
    'README.md: missing anchor docs/guide.md#nope',
  ]);
});

test('links to git-ignored files pass, whether or not they exist on this machine', (t) => {
  const root = fixture(t, '[Notes](private/notes.md#x)\n[Folder](private/)\n[Page](index.html)\n[Gone](gone.md)\n');
  writeFileSync(join(root, '.gitignore'), '/private/\n/index.html\n');
  assert.deepEqual(checkDocumentation(root).errors, ['README.md: missing target gone.md']);
});
