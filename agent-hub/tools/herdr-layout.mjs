#!/usr/bin/env node
// herdr-layout.mjs — open an OpenCode workspace, or an explicit multi-agent layout.
//
//   node agent-hub/tools/herdr-layout.mjs               # workspace + OpenCode
//   node agent-hub/tools/herdr-layout.mjs --all         # OpenCode, Codex, Claude + hubctl live
//   node agent-hub/tools/herdr-layout.mjs --no-agents   # workspace with a plain shell
//   node agent-hub/tools/herdr-layout.mjs --watch       # control room: hubctl live, then one tab per agent run (hubctl tail); starts no agents
//   node agent-hub/tools/herdr-layout.mjs --dry-run     # print the herdr commands, run nothing
//   node agent-hub/tools/herdr-layout.mjs --cwd D:\repo --label MyRepo
//
//   +----------------------+-----------------+
//   |  OpenCode (surface)  |  Codex          |
//   |                      +-----------------+
//   +----------------------+  Claude         |
//   |  hubctl live         |                 |
//   +----------------------+-----------------+
//
// Herdr is a terminal workspace manager; this only drives its CLI. It does not
// touch consent: agents started here are interactive sessions, outside the hub's
// gate. Use them as surfaces, and send governed work through the hub.

import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');

export const AGENTS = [
  { name: 'opencode', kind: 'opencode' },
  { name: 'codex', kind: 'codex' },
  { name: 'claude', kind: 'claude' },
];

/** The ordered herdr commands for the layout; `ids` maps step names to pane ids once known. */
export function planLayout({ cwd, label, agents = true, all = false, watch = false }) {
  const hubctl = `node ${join('agent-hub', 'hubctl', 'hubctl.mjs')}`;
  if (watch) {
    return [
      { id: 'main', args: ['workspace', 'create', '--label', label, '--cwd', cwd, '--no-focus'], pick: (r) => r.root_pane.pane_id },
      { id: 'agents', args: (ids) => ['pane', 'split', ids.main, '--direction', 'down', '--ratio', '0.75', '--no-focus'], pick: (r) => r.pane.pane_id },
      { id: 'run-live', args: (ids) => ['pane', 'run', ids.main, `${hubctl} live`] },
      // Opens one tab per agent run, each following that run with `hubctl tail`.
      { id: 'run-agents', args: (ids) => ['pane', 'run', ids.agents, `${hubctl} watch --herdr-agents`] },
    ];
  }
  return [
    { id: 'main', args: ['workspace', 'create', '--label', label, '--cwd', cwd, '--no-focus'], pick: (r) => r.root_pane.pane_id },
    ...(all ? [
    { id: 'codex', args: (ids) => ['pane', 'split', ids.main, '--direction', 'right', '--ratio', '0.45', '--no-focus'], pick: (r) => r.pane.pane_id },
    { id: 'claude', args: (ids) => ['pane', 'split', ids.codex, '--direction', 'down', '--ratio', '0.5', '--no-focus'], pick: (r) => r.pane.pane_id },
    { id: 'live', args: (ids) => ['pane', 'split', ids.main, '--direction', 'down', '--ratio', '0.8', '--no-focus'], pick: (r) => r.pane.pane_id },
    ] : []),
    ...(agents
      ? (all ? AGENTS : AGENTS.slice(0, 1)).map((a) => ({
          id: `start-${a.name}`,
          args: (ids) => ['agent', 'start', a.name, '--kind', a.kind, '--pane', ids[a.name === 'opencode' ? 'main' : a.name]],
        }))
      : []),
    ...(all ? [{
      id: 'run-live',
      args: (ids) => ['pane', 'run', ids.live, `node ${join('agent-hub', 'hubctl', 'hubctl.mjs')} live`],
    }] : []),
  ];
}

function herdr(args) {
  const result = spawnSync('herdr', args, { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`herdr ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim()}`);
  try { return JSON.parse(result.stdout).result; } catch { return {}; }
}

function main(argv) {
  const flag = (name) => argv.includes(name);
  const value = (name, fallback) => { const i = argv.indexOf(name); return i === -1 ? fallback : argv[i + 1]; };
  const cwd = resolve(value('--cwd', ROOT));
  const label = value('--label', flag('--watch') ? 'AgentHub watch' : 'AgentHub');
  const steps = planLayout({ cwd, label, agents: !flag('--no-agents'), all: flag('--all'), watch: flag('--watch') });
  const ids = {};
  for (const step of steps) {
    const args = typeof step.args === 'function' ? step.args(ids) : step.args;
    if (flag('--dry-run')) { process.stdout.write(`herdr ${args.join(' ')}\n`); ids[step.id] = step.id; continue; }
    const result = herdr(args);
    if (step.pick) ids[step.id] = step.pick(result);
  }
  if (!flag('--dry-run')) process.stdout.write(`workspace "${label}" ready (${Object.keys(ids).length} panes). Attach with: herdr\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
