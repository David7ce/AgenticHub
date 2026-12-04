// task-templates.test.mjs -- templates fill every placeholder or refuse.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { applyTemplate, listTemplates, parseVars, renderTemplate } from '../task-templates.mjs';

test('the shipped templates exist and render with just a prompt', () => {
  const names = listTemplates();
  for (const name of ['audit', 'change', 'fix', 'review']) assert.ok(names.includes(name), name);
  for (const name of names) {
    const out = applyTemplate(name, { prompt: 'Haz X' });
    assert.ok(out.includes('Haz X'), name);
    assert.doesNotMatch(out, /\{\{/, name);
  }
});

test('--acceptance and --var fill their placeholders; a missing one refuses', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-tpl-'));
  writeFileSync(join(dir, 't.md'), '{{prompt}} | {{acceptance}} | {{ area }}');
  assert.equal(applyTemplate('t', { prompt: 'p', acceptance: 'a', vars: { area: 'UI' }, dir }), 'p | a | UI');
  assert.throws(() => applyTemplate('t', { prompt: 'p', dir }), /needs a value for: area/);
  assert.throws(() => applyTemplate('nope', { prompt: 'p', dir }), /no template "nope" \(have: t\)/);
  assert.throws(() => applyTemplate('../t', { prompt: 'p', dir }), /bad template name/);
  assert.throws(() => renderTemplate('{{x}}', { x: '  ' }), /x/);
});

test('parseVars reads repeated key=value pairs', () => {
  assert.deepEqual(parseVars(['--var', 'a=1', '--x', '--var', 'b=c=d']), { a: '1', b: 'c=d' });
  assert.throws(() => parseVars(['--var', 'nokey']), /key=value/);
});
