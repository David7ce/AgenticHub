// init.mjs — create what a new install needs: the private notes (working/) and this
// machine's settings (local/config.json). It only writes files that are missing.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { PROJECTS_DIR } from './paths.mjs';

const TEMPLATES = {
  'ROADMAP.md': (date) => `# ROADMAP

Actualizado: ${date}. Única lista de trabajo abierto. Cada entrada: estado, siguiente paso y responsable; «Dueño:» solo si espera a una persona. Lo terminado sale de aquí y se apunta en el [JOURNAL](JOURNAL.md).

P0: uno solo; P1: principal; P2: mejora; P3: aparcado.

## Ahora

### Primer proyecto — P1

- **Estado:** sin empezar.
- **Siguiente:** sustituir este ejemplo por una tarea real.
- **Responsable:** quién la lleva (una persona o un agente).
`,
  'HANDOFF.md': () => `# HANDOFF

Entorno que hace falta para retomar el trabajo: máquinas, rutas y avisos. Sin contraseñas ni claves.
`,
  'JOURNAL.md': (date) => `# Journal

Una línea por hecho; el detalle vive en git.

## ${date}

- Panel instalado.
`,
  'horario.ics': () => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AgenticHub//panel//ES', 'END:VCALENDAR', ''].join('\r\n'),
  'owners.txt': () => '# Other accounts that are also yours, one per line: Account or Account => User\n',
  // Two people adding lines to the journal keep both instead of a conflict.
  '.gitattributes': () => 'JOURNAL.md merge=union\n',
};

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const readGit = (key, run) => { try { return run(['config', '--get', key]); } catch { return ''; } };

/** Returns one `[status, path]` pair per file, so the caller can say what happened. */
export function initWorkspace({ dir = PROJECTS_DIR, today = new Date().toISOString().slice(0, 10), run = git } = {}) {
  const done = [];
  const write = (path, text) => {
    const full = join(dir, path);
    if (existsSync(full)) return done.push(['kept', path]);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
    return done.push(['created', path]);
  };
  for (const [name, template] of Object.entries(TEMPLATES)) write(`working/${name}`, template(today));

  const author = readGit('user.email', run);
  const githubUser = readGit('github.user', run);
  write('local/config.json', `${JSON.stringify({ ...(githubUser && { githubUser }), ...(author && { author }) }, null, 2)}\n`);

  if (!existsSync(join(dir, 'working', '.git'))) {
    run(['init', '--quiet'], join(dir, 'working'));
    done.push(['created', 'working/.git']);
  }
  return done;
}
