// notes.mjs — read the three working notes as Markdown, their only form.
//
// The panel links to the `.md` files instead of rendering them: agents edit and
// review the Markdown, and a generated view only adds a second copy to keep in
// sync. This module exists so Inicio can still summarise the roadmap.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECTS_DIR } from '../core/paths.mjs';

export const WORKING_DIR = join(PROJECTS_DIR, 'working');

/** The notes, in the order they are read. `file` is the source under working/. */
export const NOTES = [
  { id: 'roadmap', file: 'ROADMAP.md' },
  { id: 'handoff', file: 'HANDOFF.md' },
  { id: 'journal', file: 'JOURNAL.md' },
];

/** Read the notes; a missing file stays a visible line, not a failed build. */
export function readNotes(dir = WORKING_DIR) {
  return NOTES.map((note) => {
    let markdown;
    try {
      markdown = readFileSync(join(dir, note.file), 'utf8');
    } catch {
      markdown = `_No se encontró \`${note.file}\`._`;
    }
    return { ...note, markdown };
  });
}
