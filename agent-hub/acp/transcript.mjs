// transcript.mjs — per-session transcripts: one JSONL file per ACP session.
//
// Records are redacted at write time, so a key the agent echoes never reaches
// disk. A turn's text is written as a whole when the turn ends, so a key split
// across streamed chunks cannot slip through. Legacy transcripts, written one
// text record per chunk, are redacted once after merging on read. Redact before
// truncating so a credential crossing the limit cannot leave a partial value.

import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { redact } from './redact.mjs';

const MAX_TITLE_CHARS = 300;
export const MAX_TEXT_CHARS = 4000;

const clean = (value, max) => redact(String(value ?? '')).slice(0, max);

export function transcriptPath(dir, acpSessionId) {
  return join(dir, `${String(acpSessionId).replace(/[^A-Za-z0-9._-]/g, '_')}.jsonl`);
}

function toolPath(update) {
  const located = Array.isArray(update?.locations) ? update.locations.find((l) => typeof l?.path === 'string' && l.path) : null;
  if (located) return located.path;
  const raw = update?.rawInput;
  if (!raw || typeof raw !== 'object') return null;
  // A shell command's path is its working directory, not a file it touches.
  if (typeof raw.command === 'string') return null;
  // A search names what it looks for, and where.
  if (typeof raw.pattern === 'string' && raw.pattern) {
    return typeof raw.path === 'string' && raw.path ? `${raw.pattern} in ${raw.path}` : raw.pattern;
  }
  for (const key of ['filePath', 'file_path', 'path']) {
    if (typeof raw[key] === 'string' && raw[key]) return raw[key];
  }
  return null;
}

/** Map a session/update to a transcript record, or null for kinds not kept. */
export function toRecord(update, now) {
  switch (update?.sessionUpdate) {
    // Streamed text is never mapped chunk by chunk: a key split across two
    // chunks matches no pattern in either. The turn's text is written whole by
    // hub-acp at the stop (eventRecord('text', ...)).
    case 'agent_message_chunk':
      return null;
    case 'tool_call':
    case 'tool_call_update': {
      const record = {
        t: now,
        kind: 'tool',
        id: clean(update.toolCallId, MAX_TITLE_CHARS),
        title: clean(update.title, MAX_TITLE_CHARS),
        toolKind: clean(update.kind, MAX_TITLE_CHARS),
        status: clean(update.status, MAX_TITLE_CHARS),
      };
      // The file a read or edit touches, so a viewer can say which one. Adapters
      // send it as locations or in the raw input; only the path is kept.
      const path = toolPath(update);
      if (path) record.path = clean(path, MAX_TITLE_CHARS);
      return record;
    }
    case 'usage_update':
      return { t: now, kind: 'usage', cost: update.cost?.amount ?? null };
    default:
      return null;
  }
}

/** Build a prompt/permission/stop record with the same redact-then-truncate rules. */
export function eventRecord(kind, fields, now) {
  const out = { t: now, kind };
  for (const [key, value] of Object.entries(fields)) {
    out[key] = clean(value, key === 'text' ? MAX_TEXT_CHARS : MAX_TITLE_CHARS);
  }
  return out;
}

export function appendTranscript(dir, acpSessionId, record) {
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(transcriptPath(dir, acpSessionId), JSON.stringify(record) + '\n', 'utf8');
  } catch {}
}

/** Newest first. `before` is a record index (after merging) for paging. */
export function readTranscript(dir, acpSessionId, { before, limit = 50, textOnly = false } = {}) {
  const file = transcriptPath(dir, acpSessionId);
  if (!existsSync(file)) return { records: [], total: 0 };
  const merged = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    if (textOnly && rec.kind !== 'text' && rec.kind !== 'prompt') continue;
    const last = merged[merged.length - 1];
    if (rec.kind === 'text' && last?.kind === 'text') last.text += rec.text;
    else merged.push(rec);
  }
  // A turn's text now arrives already redacted as one record. Older transcripts
  // hold one record per streamed chunk, and a key split across two of those
  // matched nothing at write time but reassembles here. One pass over the
  // merged records makes both safe and is linear, unlike redacting after every
  // merge.
  for (const record of merged) {
    if (record.kind === 'text') record.text = redact(record.text);
  }
  const total = merged.length;
  const end = Math.min(before ?? total, total);
  const start = Math.max(0, end - limit);
  const records = [];
  for (let i = end - 1; i >= start; i--) records.push({ index: i, ...merged[i] });
  return { records, total };
}

/** Read only the newest turns for handoff, without loading older history. */
export function readTranscriptTurns(dir, acpSessionId, turns) {
  const file = transcriptPath(dir, acpSessionId);
  let fd;
  try { fd = openSync(file, 'r'); } catch (error) {
    if (error.code === 'ENOENT') return { text: '', turns: 0 };
    throw error;
  }
  const records = [];
  let prompts = 0;
  const addLine = (line) => {
    if (!line.length) return;
    let record;
    try { record = JSON.parse(line.toString('utf8')); } catch { return; }
    records.push(record);
    if (record?.kind === 'prompt') prompts += 1;
  };
  try {
    let position = fstatSync(fd).size;
    let pending = [];
    let pendingBytes = 0;
    while (position > 0 && prompts < turns) {
      const length = Math.min(64 * 1024, position);
      position -= length;
      const chunk = Buffer.allocUnsafe(length);
      if (readSync(fd, chunk, 0, length, position) !== length) throw new Error('transcript changed during handoff');
      let end = chunk.length;
      for (let i = chunk.length - 1; i >= 0; i--) {
        if (chunk[i] !== 10) continue;
        const segment = chunk.subarray(i + 1, end);
        addLine(pending.length ? Buffer.concat([segment, ...pending.reverse()], segment.length + pendingBytes) : segment);
        pending = [];
        pendingBytes = 0;
        end = i;
        if (prompts >= turns) break;
      }
      if (end > 0) {
        pending.push(chunk.subarray(0, end));
        pendingBytes += end;
      }
    }
    if (position === 0 && prompts < turns && pending.length) addLine(Buffer.concat(pending.reverse(), pendingBytes));
  } finally {
    closeSync(fd);
  }
  if (!prompts) return { text: '', turns: 0 };
  const groups = [];
  let lastWasText = false;
  for (const record of records.reverse()) {
    if (record?.kind === 'text' && typeof record.text === 'string') {
      if (lastWasText) groups[groups.length - 1] += record.text;
      else groups.push(record.text);
      lastWasText = true;
    } else lastWasText = false;
  }
  return { text: groups.map((group) => redact(group)).filter((text) => text.trim()).join('\n\n'), turns: prompts };
}
