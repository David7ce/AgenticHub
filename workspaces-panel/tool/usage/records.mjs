// Local usage-record readers and token arithmetic. No account requests or prompt persistence.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

export function numeric(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function collectFiles(root, extension = '.jsonl') {
  if (!existsSync(root)) return [];
  const files = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.isFile() && extname(entry.name).toLowerCase() === extension) files.push(path);
    }
  }
  return files.sort();
}

export function readJsonLines(path) {
  const out = [];
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // A partial final line is expected if the agent was writing during scan.
    }
  }
  return out;
}

/**
 * Tokens that cost allowance: input + output + cache writes, plus totals a
 * source cannot split (Codex reports one undisclosed total per thread).
 * Cache reads are shown apart.
 */
export function workTokens(row) {
  return numeric(row.input_tokens) + numeric(row.output_tokens) + numeric(row.cache_write_tokens)
    + numeric(row.unknown_tokens);
}

export const TOKEN_FIELDS = [
  'input_tokens',
  'cache_write_tokens',
  'cache_read_tokens',
  'output_tokens',
  'reasoning_tokens',
  'unknown_tokens',
];

export const EMPTY_TOKENS = () => Object.fromEntries(TOKEN_FIELDS.map((field) => [field, 0]));

export function addObservation(groups, dimensions, tokens, sessionId = null) {
  const { date, hour = null, source, agent, model, project, sessionAt } = dimensions;
  if (!date) return;
  const key = [date, hour ?? '?', source, agent, model, project, ...(sessionAt ? [sessionAt] : [])].join('\u001f');
  let row = groups.get(key);
  if (!row) {
    row = {
      date, hour: Number.isInteger(hour) ? hour : null, source, agent, model, project,
      ...(sessionAt ? { sessionAt } : {}),
      ...EMPTY_TOKENS(),
      observations: 0,
      sessions: 0,
      _sessions: new Set(),
    };
    groups.set(key, row);
  }
  for (const field of TOKEN_FIELDS) row[field] += numeric(tokens[field]);
  row.observations += 1;
  if (sessionId && !row._sessions.has(sessionId)) {
    row._sessions.add(sessionId);
    row.sessions += 1;
  } else if (!sessionId) {
    row.sessions += 1;
  }
}

export function finishGroups(groups) {
  return [...groups.values()]
    .map(({ _sessions, ...row }) => row)
    .sort((a, b) => a.date.localeCompare(b.date)
      || ((a.hour ?? -1) - (b.hour ?? -1))
      || a.source.localeCompare(b.source)
      || a.agent.localeCompare(b.agent)
      || a.model.localeCompare(b.model)
      || a.project.localeCompare(b.project));
}

export function rowKey(row) {
  return [row.date, row.hour ?? '?', row.source, row.agent, row.model, row.project].join('\u001f');
}
