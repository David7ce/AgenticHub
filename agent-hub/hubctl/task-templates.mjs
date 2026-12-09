// task-templates.mjs -- `tasks add --template NAME`: the working rules every
// task needs (stay in your copy, test, commit, end with a report) live in
// hubctl/templates/<name>.md instead of being retyped in each prompt.
//
// {{prompt}} is the task text, {{acceptance}} the --acceptance value (or a
// neutral default), any other {{key}} comes from --var key=value. A
// placeholder left without a value is an error, so a half-filled prompt is
// never queued.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TEMPLATE_DIR = join(dirname(fileURLToPath(import.meta.url)), 'templates');

export function listTemplates(dir = TEMPLATE_DIR) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();
}

export function renderTemplate(text, vars) {
  const missing = new Set();
  const out = String(text).replace(/\{\{\s*([\w-]+)\s*\}\}/g, (whole, key) => {
    const value = vars[key];
    if (value == null || String(value).trim() === '') { missing.add(key); return whole; }
    return String(value).trim();
  });
  if (missing.size) throw new Error(`the template needs a value for: ${[...missing].join(', ')} (use --var key=value)`);
  return out;
}

/** --var key=value pairs, repeated. */
export function parseVars(argv) {
  const vars = {};
  argv.forEach((arg, i) => {
    if (arg !== '--var') return;
    const pair = argv[i + 1] ?? '';
    const eq = pair.indexOf('=');
    if (eq < 1) throw new Error(`--var needs key=value, got: ${pair}`);
    vars[pair.slice(0, eq)] = pair.slice(eq + 1);
  });
  return vars;
}

export function applyTemplate(name, { prompt, acceptance, vars = {}, dir = TEMPLATE_DIR }) {
  if (!/^[\w-]+$/.test(String(name))) throw new Error(`bad template name: ${name}`);
  const file = join(dir, `${name}.md`);
  if (!existsSync(file)) throw new Error(`no template "${name}" (have: ${listTemplates(dir).join(', ') || 'none'})`);
  return renderTemplate(readFileSync(file, 'utf8'), {
    acceptance: 'the change works, the tests pass and the final report explains it',
    ...vars,
    prompt,
    ...(acceptance ? { acceptance } : {}),
  });
}
