import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manualNativeReading } from '../usage/rules.mjs';

test('manual native readings store only validated numeric fields, never pasted text', () => {
  const base = { agent: 'claude', metric: 'percent', period: 'week', value: '34.5', measuredAt: '2026-11-30T12:00:00Z', raw: 'private' };
  assert.deepEqual(manualNativeReading(base), { agent: 'claude', metric: 'percent', period: 'week', value: 34.5, measuredAt: '2026-11-30T12:00:00.000Z' });
  for (const invalid of [
    { ...base, value: '' }, { ...base, value: -1 }, { ...base, value: 101 },
    { ...base, metric: 'tokens', value: 1.2 }, { ...base, agent: 'other' },
    { ...base, period: 'unknown' }, { ...base, measuredAt: 'invalid' },
  ]) assert.equal(manualNativeReading(invalid), null);
  assert.equal(manualNativeReading({ ...base, metric: 'usd', value: 0 }).value, 0);
  assert.equal(manualNativeReading({ ...base, period: '5h' }).period, '5h');
});
