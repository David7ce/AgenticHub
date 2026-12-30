import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { apply, serialize, parse, view } from '../board/model.mjs';
import { createBoard } from '../board/server.mjs';

const ROADMAP = `# ROADMAP

Intro.

## Ahora

### First — P0 (\`a\\b\`)

- **Estado:** open.
- **Siguiente:** go.

## Algún día

- **alpha:** one,
  still one.
- **beta:** two.

## Hecho

- **old:** done.
`;

const titles = (markdown) => view(markdown).map((c) => c.cards.map((card) => card.title));

test('reading and writing keeps every byte, with LF and CRLF', () => {
  for (const text of [ROADMAP, ROADMAP.replace(/\n/g, '\r\n')]) assert.equal(serialize(parse(text)), text);
});

test('columns are the ## sections and cards are ### blocks or bullets', () => {
  assert.deepEqual(titles(ROADMAP), [['First — P0 (`a\\b`)'], ['alpha', 'beta'], ['old']]);
  assert.equal(view(ROADMAP)[1].cards[0].body, 'one,\nstill one.');
});

test('add follows the style of the column', () => {
  const heading = apply(ROADMAP, { type: 'add', section: 0, title: 'Second', body: 'text' });
  assert.match(heading, /go\.\n\n### Second\n\ntext\n\n## Algún día/);
  const bullet = apply(ROADMAP, { type: 'add', section: 1, title: 'gamma', body: 'three.' });
  assert.match(bullet, /two\.\n- \*\*gamma:\*\* three\.\n\n## Hecho/);
});

test('edit, move and delete change only that card', () => {
  const edited = apply(ROADMAP, { type: 'edit', section: 1, card: 1, title: 'beta', body: 'new.' });
  assert.equal(edited, ROADMAP.replace('two.', 'new.'));
  const moved = apply(ROADMAP, { type: 'move', section: 0, card: 0, to: 1 });
  assert.deepEqual(titles(moved), [[], ['alpha', 'beta', 'First — P0 (`a\\b`)'], ['old']]);
  // In Algún día it becomes a bullet with its fields nested, and keeps them on the way back
  assert.match(moved, /- \*\*First — P0 \(`a\\b`\):\*\*\n  - \*\*Estado:\*\* open\.\n  - \*\*Siguiente:\*\* go\./);
  const returned = apply(moved, { type: 'move', section: 1, card: 2, to: 0 });
  assert.match(returned, /### First — P0 \(`a\\b`\)\n\n- \*\*Estado:\*\* open\.\n- \*\*Siguiente:\*\* go\./);
  const back = apply(ROADMAP, { type: 'move', section: 1, card: 0, to: 0 });
  assert.deepEqual(titles(back)[0], ['First — P0 (`a\\b`)', 'alpha']);
  assert.match(back, /### alpha\n\none,\nstill one\./);
  const gone = apply(ROADMAP, { type: 'delete', section: 2, card: 0 });
  assert.deepEqual(titles(gone)[2], []);
});

test('a title is needed and a body cannot open another card', () => {
  assert.throws(() => apply(ROADMAP, { type: 'add', section: 0, title: ' ' }), /vacío/);
  assert.throws(() => apply(ROADMAP, { type: 'add', section: 0, title: 'x', body: '## y' }), /#/);
});

test('the server saves, refuses a stale page and other origins, and undoes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'board-'));
  writeFileSync(join(dir, 'ROADMAP.md'), ROADMAP);
  const server = createBoard(dir).listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, origin = base) =>
    fetch(`${base}/api`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });
  const { version } = await (await fetch(`${base}/api`)).json();
  const remove = { type: 'delete', section: 2, card: 0, version };

  assert.equal((await post(remove, 'http://example.com')).status, 403);
  const saved = await (await post(remove)).json();
  assert.doesNotMatch(readFileSync(join(dir, 'ROADMAP.md'), 'utf8'), /old/);
  assert.equal((await post(remove)).status, 409);
  await post({ type: 'undo', version: saved.version });
  assert.equal(readFileSync(join(dir, 'ROADMAP.md'), 'utf8'), ROADMAP);
});
