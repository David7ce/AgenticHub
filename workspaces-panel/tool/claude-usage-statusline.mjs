// Optional Claude Code status line. Only subscription percentages and timestamps leave stdin.
import { readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { CLAUDE_LIVE_PATH, CLAUDE_USAGE_PATH, claudeLiveScript, claudeStatusWindows } from './usage/subscription.mjs';

function atomicWrite(path, text) {
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, text);
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

let usage = '';
try {
  const now = new Date();
  const windows = claudeStatusWindows(JSON.parse(readFileSync(0, 'utf8')), now);
  if (windows.length) {
    const snapshot = { measuredAt: now.toISOString(), windows };
    atomicWrite(CLAUDE_USAGE_PATH, JSON.stringify(snapshot) + '\n');
    try { atomicWrite(CLAUDE_LIVE_PATH, claudeLiveScript(snapshot)); } catch { /* panel not built yet */ }
    usage = windows.map(({ label, usedPercent }) => `${label === 'week' ? '7d' : '5h'}: ${usedPercent}%`).join(' · ');
  }
} catch {
  // Keep Claude usable even if the panel is missing or the cache isn't writable.
}

// The agent team (agent-hub `hubctl line`), only while a lead runs or tasks are
// in flight or waiting. Read-only, and any failure leaves the usage alone.
let hub = '';
try {
  const { isActive, readState, renderLine } = await import('../../agent-hub/hubctl/commands/line.mjs');
  const state = readState();
  if (isActive(state)) hub = renderLine(state);
} catch { /* agent-hub missing or not set up */ }

const line = [usage, hub].filter(Boolean).join('  │  ');
if (line) console.log(line);
