#!/usr/bin/env node
// hub.mjs -- `node hub.mjs <args>` runs hubctl with those args. It exists so the
// lead's permission rules can name a command inside this folder: Claude Code
// would not match an allow rule for `node ../../hubctl/hubctl.mjs`.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hubctl = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'hubctl', 'hubctl.mjs');
const run = spawnSync(process.execPath, [hubctl, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exitCode = run.status ?? 1;
