// redact.mjs — masks secrets before text reaches a transcript, registry entry or audit line.
//
// Pure and total: redact() and isSecretPath() accept any string, including the
// empty string, and never throw. Matching is by token shape, so a key pasted
// into a prompt or a log line is caught, not only one that a config file names.

// Each shape starts with a fixed prefix at a word boundary, so ordinary words
// such as "task-registry" are left alone.
const TOKEN_SHAPES = [
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g,
];

const REDACTED = '[redacted]';
const ENV_FILE = /^\.env(\..+)?$/;
// A path token may be wrapped in opening brackets and followed by punctuation,
// as in "(.env)" or "cat .env;". The wrapping is kept, only the path is masked.
const WRAPPED_TOKEN = /^([([{<]*)(.*?)([;,:)\]}>.!?]*)$/;

/** True for a `.env` or `.env.<name>` file, but not the committed `.env.example` template. */
export function isSecretPath(path) {
  const base = path.split(/[\\/]/).pop();
  return ENV_FILE.test(base) && base !== '.env.example';
}

/** `text` with token shapes and `.env` file paths replaced by `[redacted]`. */
export function redact(text) {
  let out = text;
  for (const shape of TOKEN_SHAPES) out = out.replace(shape, REDACTED);
  return out.replace(/[^\s'"`]+/g, (token) => {
    const [, lead, path, trail] = WRAPPED_TOKEN.exec(token);
    return isSecretPath(path) ? lead + REDACTED + trail : token;
  });
}

/** Redact string values and keys in bounded-depth JSON-like diagnostics. */
export function redactData(value, depth = 0) {
  if (typeof value === 'string') return redact(value);
  if (!value || typeof value !== 'object') return value;
  if (depth >= 32) return '[omitted: nesting limit]';
  if (Array.isArray(value)) return value.map((item) => redactData(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [redact(key), redactData(item, depth + 1)]));
}

/** A bounded live tail: omit a cut token and mask incomplete secret prefixes. */
export function redactTail(value, { scan = 1200, limit = 600 } = {}) {
  const text = String(value ?? '');
  const start = Math.max(0, text.length - scan);
  let tail = text.slice(start);
  const delimiter = /[\s'"`]/;
  if (start > 0 && !delimiter.test(text[start - 1]) && !delimiter.test(tail[0])) {
    const boundary = tail.search(delimiter);
    tail = boundary < 0 ? REDACTED : REDACTED + tail.slice(boundary);
  }
  // A streamed value may end before a key has reached its usual minimum
  // length. Mask known prefixes until the token is complete or delimited.
  tail = redact(tail).replace(/\b(?:sk-[A-Za-z0-9_-]*|gh[pousr]_[A-Za-z0-9]*|github_pat_[A-Za-z0-9_]*|Bearer\s+[A-Za-z0-9._~+/=-]*)$/g, REDACTED);
  return tail.slice(-limit);
}

/** Stream complete whitespace-delimited units, retaining any unfinished token. */
export function createRedactedStream(write, { maxPending = 16384 } = {}) {
  let pending = '';
  let discarding = null;
  let ended = false;
  let omitted = false;
  return {
    write(chunk) {
      if (ended) return;
      let added = String(chunk ?? '');
      if (discarding === 'bearer-gap') {
        added = added.replace(/^\s+/, '');
        if (!added) return;
        discarding = 'token';
      }
      if (discarding === 'token') {
        const boundary = added.search(/\s/);
        if (boundary < 0) return;
        write('[redacted oversized token]' + added[boundary]);
        added = added.slice(boundary + 1);
        discarding = null;
      }
      const previousLength = pending.length;
      pending += added;
      let end = -1;
      // Earlier pending text has no releasable boundary; inspect only this
      // chunk so a long token arriving one character at a time stays linear.
      for (let i = added.length - 1; i >= 0; i--) {
        if (/\s/.test(added[i])) { end = previousLength + i + 1; break; }
      }
      if (end > 0) {
        let complete = pending.slice(0, end);
        let rest = pending.slice(end);
        // Bearer credentials may include whitespace after the prefix; keep
        // that prefix until the following token can be redacted as a whole.
        const bearer = /\bBearer\s*$/.exec(complete);
        if (bearer) {
          rest = complete.slice(bearer.index) + rest;
          complete = complete.slice(0, bearer.index);
        }
        if (complete) write(redact(complete));
        pending = rest;
      }
      if (pending.length > maxPending) {
        discarding = /\bBearer\s*$/.test(pending) ? 'bearer-gap' : 'token';
        omitted = true;
        pending = '';
      }
    },
    end(completeText) {
      if (ended) return;
      ended = true;
      if (discarding) write('[redacted oversized token]');
      else if (pending) write(redactTail(pending, { scan: maxPending, limit: maxPending }));
      if (omitted && typeof completeText === 'string') {
        write('\n[complete redacted output]\n' + redact(completeText));
      }
      pending = '';
    },
  };
}
