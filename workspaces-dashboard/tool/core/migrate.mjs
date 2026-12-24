// migrate.mjs — the folder was `workspaces-panel/` until 2026-12-24.
//
// A pull moves the tracked files only. This brings the rest (this PC's settings,
// cost logs and the private notes clone) along, the first time anything runs.
// Import it before whatever reads those folders.

import { existsSync, readdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function adoptOldFolder(target) {
  const old = join(target, '..', 'workspaces-panel');
  const moved = [];
  const move = (path) => {
    const from = join(old, path);
    const to = join(target, path);
    if (!existsSync(from)) return;
    if (!existsSync(to)) {
      renameSync(from, to);
      moved.push(path);
    } else if (statSync(from).isDirectory() && statSync(to).isDirectory()) {
      for (const name of readdirSync(from)) move(`${path}/${name}`);
    }
  };
  for (const folder of ['local', 'logs', 'working']) move(folder);
  return moved;
}

try {
  const moved = adoptOldFolder(fileURLToPath(new URL('../..', import.meta.url)));
  if (moved.length) {
    console.error(`workspaces-panel/ -> workspaces-dashboard/: moved ${moved.join(', ')}. `
      + 'Delete the old folder, and register the scheduled refresh again if this PC had one.');
  }
} catch (error) {
  console.error(`could not move the old workspaces-panel/ data: ${error.message}`);
}
