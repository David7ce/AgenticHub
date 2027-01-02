import assert from 'node:assert/strict';
import test from 'node:test';

import { modelPrices, readModelPrices } from '../usage/prices.mjs';
import { apiCost, rankBy } from '../usage/rules.mjs';

const catalog = {
  anthropic: { models: { opus: { cost: { input: 4, output: 20, cache_read: 0.2, cache_write: 5 } } } },
  'opencode-go': { models: { flash: { cost: { input: 1, output: 2 } } } },
};
const rows = [
  { agent: 'claude', model: 'opus' },
  { agent: 'opencode', model: 'flash (opencode-go)' },
  { agent: 'opencode', model: 'unknown-model' },
  { agent: 'other', model: 'gemma (ollama)' },
];

test('prices are picked by provider and only for models with input and output', () => {
  assert.deepEqual(modelPrices(catalog, rows), {
    opus: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
    'flash (opencode-go)': { input: 1, output: 2, cacheRead: 1, cacheWrite: 1 },
  });
});

test('a failed download gives null, so the previous prices are kept', async () => {
  assert.equal(await readModelPrices(rows, async () => ({ ok: false })), null);
  assert.equal(await readModelPrices(rows, async () => { throw new Error('offline'); }), null);
});

test('API cost adds reasoning only for OpenCode and leaves unpriced rows out', () => {
  const prices = modelPrices(catalog, rows);
  const tokens = { input_tokens: 1e6, output_tokens: 1e6, reasoning_tokens: 1e6, cache_read_tokens: 1e6, cache_write_tokens: 1e6 };
  assert.equal(apiCost({ ...tokens, model: 'opus', source: 'claude-code' }, prices), 29.2);
  assert.equal(apiCost({ ...tokens, model: 'flash (opencode-go)', source: 'opencode' }, prices), 7);
  assert.equal(apiCost({ ...tokens, model: 'unknown-model' }, prices), null);
  assert.equal(apiCost({ model: 'opus', unknown_tokens: 5 }, prices), null);
  assert.equal(rankBy([{ apiUsd: 2 }, { apiUsd: null }, { apiUsd: 1 }], () => 'a')[0].apiUsd, 3);
});
