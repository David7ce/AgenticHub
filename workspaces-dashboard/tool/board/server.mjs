// server.mjs — the local page that edits working/ROADMAP.md. It listens on 127.0.0.1 only and
// stops with Ctrl+C. The Markdown stays the only copy: every change is written straight to it.

import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { apply, view } from './model.mjs';

const PAGE = fileURLToPath(new URL('./board.html', import.meta.url));
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export function createBoard(workingDir) {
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

  return createServer(async (request, response) => {
    const send = (status, body, type = 'application/json') => {
      response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
      response.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    try {
      // Only this machine's browser, asking for this address: blocks other pages and DNS rebinding.
      const host = request.headers.host ?? '';
      if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return send(403, { error: 'Host no permitido.' });
      if (request.method === 'GET' && request.url === '/') return send(200, readFileSync(PAGE, 'utf8'), 'text/html');
      if (request.method === 'GET' && request.url === '/api') return send(200, state());
      if (request.method !== 'POST' || request.url !== '/api') return send(404, { error: 'No existe.' });
      if (request.headers.origin !== `http://${host}` || !request.headers['content-type']?.startsWith('application/json'))
        return send(403, { error: 'Petición no permitida.' });

      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 100_000) return send(413, { error: 'Demasiado grande.' });
      }
      const op = JSON.parse(body);
      const before = read();
      // An agent or the editor may have changed the file while the page was open.
      if (op.version !== hash(before)) return send(409, { error: 'El fichero cambió. Se ha recargado.', ...state() });
      if (op.type === 'undo') {
        const last = undo.pop();
        if (!last || last.after !== hash(before)) return send(409, { error: 'No se puede deshacer.', ...state() });
        write(last.before);
      } else {
        const after = apply(before, op);
        write(after);
        undo.push({ before, after: hash(after) });
      }
      send(200, state());
    } catch (error) {
      send(400, { error: error.message });
    }
  });
}
