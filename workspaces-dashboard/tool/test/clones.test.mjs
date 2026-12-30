import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRepo, shrankTooMuch } from '../clones.mjs';

test('parseRepo normalises the URL and names the folder', () => {
  const expected = { name: '100r.co', url: 'https://github.com/hundredrabbits/100r.co' };
  assert.deepEqual(parseRepo('https://github.com/hundredrabbits/100r.co.git'), expected);
  assert.deepEqual(parseRepo('https://github.com/hundredrabbits/100r.co/'), expected);
  assert.equal(parseRepo('https://gitlab.com/group/sub/tool').name, 'tool');
});

test('parseRepo rejects what could leave Git-clones/ or is not a repository', () => {
  for (const url of ['https://github.com/a/..', 'https://github.com/only-owner', 'git@github.com:a/b', 'file:///c/x'])
    assert.throws(() => parseRepo(url), /not a repository URL/);
});

test('a copy that lost more than half its files is not replaced', () => {
  assert.equal(shrankTooMuch(100, 49), true);
  assert.equal(shrankTooMuch(100, 50), false);
  assert.equal(shrankTooMuch(0, 0), true);
  assert.equal(shrankTooMuch(0, 3), false);
});
