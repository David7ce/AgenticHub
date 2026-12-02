import test from 'node:test';
import assert from 'node:assert/strict';

import { createRedactedStream, redact, redactData, redactTail, isSecretPath } from '../redact.mjs';

// Token-shaped values are built by concatenation so the secret scanner does not flag this file.
test('masks token shapes', () => {
  for (const s of ['sk-' + 'abc123def456ghi789', 'ghp_' + 'a'.repeat(36), 'Bearer ' + 'eyJhbGciOi.x.y', 'github_pat_' + 'b'.repeat(40)])
    assert.equal(redact(`key ${s} end`), 'key [redacted] end');
});
test('masks .env paths but not .env.example', () => {
  assert.equal(redact('cat D:/repo/.env.local'), 'cat [redacted]');
  assert.equal(redact('read .env.example'), 'read .env.example');
});
test('isSecretPath', () => {
  assert.equal(isSecretPath('/a/.env'), true);
  assert.equal(isSecretPath('C:\\a\\.env.prod'), true);
  assert.equal(isSecretPath('/a/.env.example'), false);
});
test('token prefixes only match at the start of a word', () => {
  assert.equal(redact('see task-registry-entry-identifier now'), 'see task-registry-entry-identifier now');
});
test('masks .env paths followed or wrapped by punctuation, but not .env.example', () => {
  assert.equal(redact('cat .env;'), 'cat [redacted];');
  assert.equal(redact('cat (.env)'), 'cat ([redacted])');
  assert.equal(redact('cat .env.example;'), 'cat .env.example;');
});
test('leaves ordinary text alone', () => assert.equal(redact('ran npm test'), 'ran npm test'));
test('empty input is returned unchanged and is not a secret path', () => {
  assert.equal(redact(''), '');
  assert.equal(isSecretPath(''), false);
});

test('a live tail does not expose a long cut token or an incomplete prefix', () => {
  const key = 's' + 'k-' + 'Q'.repeat(5000);
  assert.doesNotMatch(redactTail(key), /Q{10}/);
  assert.equal(redactTail('value ' + key.slice(0, 12)), 'value [redacted]');
  assert.match(redactTail('normal words '.repeat(200)), /normal words/);
});

test('streamed tokens and Bearer credentials are redacted across chunks', () => {
  let output = '';
  const stream = createRedactedStream((text) => { output += text; });
  const key = 's' + 'k-' + 'Q'.repeat(24);
  for (const chunk of ['hello ', key.slice(0, 10), key.slice(10), ' and Bear', 'er\n', 'abcdefgh', ' done']) stream.write(chunk);
  stream.end();
  assert.equal(output, 'hello [redacted] and [redacted] done');
});

test('ordinary streamed text retains its content and whitespace', () => {
  let output = '';
  const stream = createRedactedStream((text) => { output += text; });
  const text = 'hello, world!\nlast word';
  for (const char of text) stream.write(char);
  stream.end(text);
  assert.equal(output, text);
});

test('a streamed secret path split across chunks is redacted', () => {
  let output = '';
  const stream = createRedactedStream((text) => { output += text; });
  stream.write('read ./repo/.e');
  stream.write('nv.local now');
  stream.end();
  assert.equal(output, 'read [redacted] now');
});

test('a very long unfinished stream token is omitted rather than leaked', () => {
  let output = '';
  const stream = createRedactedStream((text) => { output += text; }, { maxPending: 32 });
  stream.write('hello ' + 's' + 'k-' + 'Q'.repeat(50));
  stream.write('Q'.repeat(50) + ' more');
  stream.end();
  assert.equal(output, 'hello [redacted oversized token] more');
  assert.doesNotMatch(output, /Q{10}/);
});

test('a long Bearer whitespace gap does not expose the following token', () => {
  let output = '';
  const stream = createRedactedStream((text) => { output += text; }, { maxPending: 32 });
  stream.write('Bearer ' + ' '.repeat(40));
  stream.write('Q'.repeat(20));
  stream.write(' visible');
  stream.end();
  assert.equal(output, '[redacted oversized token] visible');
});

test('a long streamed token can be recovered in the final redacted output', () => {
  let output = '';
  const stream = createRedactedStream((text) => { output += text; }, { maxPending: 32 });
  const key = 's' + 'k-' + 'Q'.repeat(50);
  stream.write('hello ' + key);
  stream.write(' finished');
  stream.end('hello ' + key + ' finished');
  assert.match(output, /\[complete redacted output\]\nhello \[redacted\] finished$/);
  assert.doesNotMatch(output, /Q{10}/);
});

test('nested diagnostics redact string keys and values without changing numbers', () => {
  const key = 's' + 'k-' + 'Q'.repeat(24);
  const value = redactData({ nested: [{ [key]: `token ${key}`, count: 4 }] });
  assert.equal(value.nested[0]['[redacted]'], 'token [redacted]');
  assert.equal(value.nested[0].count, 4);
});
