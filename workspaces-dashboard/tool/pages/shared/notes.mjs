// notes.mjs — read the three working notes as Markdown, their only form.
//
// The panel renders the roadmap for reading (dist/roadmap.html), but the
// `.md` files stay the source: agents edit and review them, and the generated
// page is rebuilt from ROADMAP.md on every refresh. This module reads the notes
// so Inicio can summarise them and the Roadmap page can render them.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECTS_DIR } from '../../core/paths.mjs';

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
