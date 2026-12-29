// server.mjs — the local page that edits working/ROADMAP.md. It listens on 127.0.0.1 only and
// stops with Ctrl+C. The Markdown stays the only copy: every change is written straight to it.

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

import { createStore } from './store.mjs';

const PAGE = fileURLToPath(new URL('./board.html', import.meta.url));

export function createBoard(workingDir) {
  const store = createStore(workingDir);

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
      if (request.method === 'GET' && request.url === '/api') return send(200, store.state());
      if (request.method !== 'POST' || request.url !== '/api') return send(404, { error: 'No existe.' });
      if (request.headers.origin !== `http://${host}` || !request.headers['content-type']?.startsWith('application/json'))
        return send(403, { error: 'Petición no permitida.' });

      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 100_000) return send(413, { error: 'Demasiado grande.' });
      }
      const { status, answer } = store.run(JSON.parse(body));
      send(status, answer);
    } catch (error) {
      send(400, { error: error.message });
    }
  });
}
