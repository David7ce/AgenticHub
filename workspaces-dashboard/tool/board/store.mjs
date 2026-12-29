// store.mjs — working/ROADMAP.md with a version check and undo, shared by the local server
// and the VS Code extension. The Markdown stays the only copy.

import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { apply, view } from './model.mjs';

const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export function createStore(workingDir) {
  const file = join(workingDir, 'ROADMAP.md');
  const undo = [];
  const read = () => readFileSync(file, 'utf8');
  const write = (text) => {
    writeFileSync(`${file}.tmp`, text);
    renameSync(`${file}.tmp`, file);
  };
  const state = () => {
    const text = read();
    return { version: hash(text), undo: undo.length > 0, columns: view(text) };
  };

  /** One change from the page: `{ status, answer }`. */
  function run(op) {
    try {
      const before = read();
      // An agent or the editor may have changed the file while the page was open.
      if (op.version !== hash(before)) return { status: 409, answer: { error: 'El fichero cambió. Se ha recargado.', ...state() } };
      if (op.type === 'undo') {
        const last = undo.pop();
        if (!last || last.after !== hash(before)) return { status: 409, answer: { error: 'No se puede deshacer.', ...state() } };
        write(last.before);
      } else {
        const after = apply(before, op);
        write(after);
        undo.push({ before, after: hash(after) });
      }
      return { status: 200, answer: state() };
    } catch (error) {
      return { status: 400, answer: { error: error.message } };
    }
  }

  return { file, state, run };
}
