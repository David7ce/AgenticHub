// The ROADMAP board in an editor tab: no server and no port. The logic and the page come from
// the AgenticHub open in the workspace, so the extension does not need reinstalling when they change.
const vscode = require('vscode');
const { existsSync, readFileSync, watch } = require('node:fs');
const { dirname, join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomBytes } = require('node:crypto');

/** The workspaces-dashboard folder, whether VS Code has AgenticHub or its parent open. */
function findDashboard() {
  for (const { uri } of vscode.workspace.workspaceFolders ?? []) {
    for (const base of ['workspaces-dashboard', 'AgenticHub/workspaces-dashboard']) {
      const dir = join(uri.fsPath, base);
      if (existsSync(join(dir, 'tool', 'board', 'store.mjs'))) return dir;
    }
  }
  return null;
}

let panel = null;
let shown = null; // the board.html the tab was drawn from
let render = () => {};

async function open() {
  if (panel) {
    render();
    return panel.reveal();
  }
  const dashboard = findDashboard();
  if (!dashboard) return vscode.window.showErrorMessage('No encuentro workspaces-dashboard en esta carpeta.');
  const board = join(dashboard, 'tool', 'board');
  const { createStore } = await import(pathToFileURL(join(board, 'store.mjs')).href);
  const store = createStore(join(dashboard, 'working'));

  panel = vscode.window.createWebviewPanel('roadmapBoard', 'ROADMAP', vscode.ViewColumn.Active, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: []
  });
  // Drawn again when the page changed on disk: a tab left open would keep the old one.
  render = () => {
    const page = readFileSync(join(board, 'board.html'), 'utf8');
    if (page === shown) return;
    shown = page;
    const nonce = randomBytes(16).toString('base64');
    const policy = `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'`;
    panel.webview.html = page
      .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy}">`)
      .replace('<script type="module">', `<script type="module" nonce="${nonce}">`);
  };
  render();

  panel.webview.onDidReceiveMessage(({ id, op }) => {
    let result;
    try {
      result = op ? store.run(op) : { status: 200, answer: store.state() };
    } catch (error) {
      result = { status: 500, answer: { error: error.message } };
    }
    panel?.webview.postMessage({ id, ...result });
  });

  // Agents and editors change the file too: redraw when they do.
  let pending;
  const watcher = watch(dirname(store.file), (_, name) => {
    if (name !== 'ROADMAP.md') return;
    clearTimeout(pending);
    pending = setTimeout(() => panel?.webview.postMessage({ changed: true }), 300);
  });
  panel.onDidDispose(() => {
    watcher.close();
    clearTimeout(pending);
    panel = null;
    shown = null;
  });
}

// The panel's «Kanban» button is a vscode://david7ce.roadmap-board link: it lands here.
exports.activate = (context) => context.subscriptions.push(
  vscode.commands.registerCommand('roadmapBoard.open', open),
  vscode.window.registerUriHandler({ handleUri: open })
);
