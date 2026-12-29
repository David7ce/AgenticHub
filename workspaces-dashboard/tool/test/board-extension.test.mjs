import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROADMAP = '# ROADMAP\n\n## Ahora\n\n### One\n\ntext\n';

test('the VS Code extension serves the page and saves through messages', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'board-ext-'));
  const dashboard = join(root, 'workspaces-dashboard');
  cpSync(fileURLToPath(new URL('../board', import.meta.url)), join(dashboard, 'tool', 'board'), { recursive: true });
  mkdirSync(join(dashboard, 'working'));
  writeFileSync(join(dashboard, 'working', 'ROADMAP.md'), ROADMAP);

  const sent = [];
  let receive;
  let dispose;
  let command;
  const panel = {
    webview: { postMessage: (m) => sent.push(m), onDidReceiveMessage: (f) => (receive = f) },
    onDidDispose: (f) => (dispose = f)
  };
  const vscode = {
    workspace: { workspaceFolders: [{ uri: { fsPath: root } }] },
    window: { createWebviewPanel: () => panel, showErrorMessage: assert.fail, registerUriHandler: () => {} },
    commands: { registerCommand: (name, f) => (command = f) },
    ViewColumn: { Active: -1 }
  };
  const load = Module._load;
  Module._load = (request, ...rest) => (request === 'vscode' ? vscode : load(request, ...rest));
  t.after(() => {
    Module._load = load;
    dispose?.();
    rmSync(root, { recursive: true, force: true });
  });
  createRequire(import.meta.url)('../../vscode-board/extension.js').activate({ subscriptions: [] });
  await command();

  assert.match(panel.webview.html, /Content-Security-Policy[^>]+script-src 'nonce-/);
  assert.match(panel.webview.html, /<script type="module" nonce=/);
  receive({ id: 1 });
  const { version } = sent.at(-1).answer;
  receive({ id: 2, op: { type: 'add', section: 0, title: 'Two', body: '', version } });
  assert.equal(sent.at(-1).status, 200);
  assert.match(readFileSync(join(dashboard, 'working', 'ROADMAP.md'), 'utf8'), /### Two/);
});
