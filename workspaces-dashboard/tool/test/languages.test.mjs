// every language offers every text.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const literal = (source, name) => {
  const start = source.indexOf(`const ${name} = {`);
  const open = source.indexOf('{', start);
  const end = source.search(new RegExp(`(?<=const ${name} = \\{[\\s\\S]*?)\\r?\\n\\s{0,2}\\};`));
  return new Function(`return (${source.slice(open, source.indexOf('}', end))}})`)();
};
const COPIES = [
  ['shared/shell.js', 'SHELL_COPY'], ['shared/calendar.js', 'CAL_COPY'], ['shared/filter.js', 'FILTER_COPY'],
  ['home/home.js', 'HOME_COPY'], ['agenda/copy.js', 'AGENDA_COPY'], ['roadmap/roadmap.js', 'ROADMAP_COPY'],
  ['repos/i18n.js', 'I18N'], ['usage/copy.js', 'USAGE_COPY'],
];

test('every_language_has_every_text', () => {
  for (const [file, name] of COPIES) {
    const copy = literal(read(`../pages/${file}`), name);
    for (const lang of ['en', 'pt', 'fr']) assert.deepEqual(Object.keys(copy[lang]).sort(), Object.keys(copy.es).sort(), `${file} ${lang}`);
  }
});
