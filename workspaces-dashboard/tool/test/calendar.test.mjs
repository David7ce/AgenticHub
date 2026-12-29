// The shared year calendar: pure aggregation and period ranges.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../pages/shared/calendar.js', import.meta.url), 'utf8');

function loadCalendar() {
  const context = { Intl, Map };
  vm.runInNewContext(`${source}\nthis.CAL_COPY = CAL_COPY;`, context);
  return context;
}

test('aggregate_levels', () => {
  const c = loadCalendar();
  const levels = c.aggregateActivity(new Map([['2026-11-02', 4], ['2026-11-03', 1], ['2026-11-09', 0]]));
  assert.deepEqual({ ...levels.day.get('2026-11-02') }, { count: 4, level: 4 });
  assert.equal(levels.day.get('2026-11-03').level, 1);
  assert.equal(levels.day.get('2026-11-09').level, 0);
  assert.equal(levels.week.get('2026-11-02').count, 5);
  assert.equal(levels.month.get('2026-11').count, 5);
});

test('weeks start on Monday and cross the new year', () => {
  const c = loadCalendar();
  const levels = c.aggregateActivity(new Map([['2026-12-27', 2], ['2026-12-28', 3], ['2027-01-03', 4]]));
  assert.equal(levels.week.get('2026-12-21').count, 2);
  assert.equal(levels.week.get('2026-12-28').count, 7);
  assert.equal(c.weekStart('2027-01-03'), '2026-12-28');
});

test('period_ranges', () => {
  const c = loadCalendar();
  assert.deepEqual([...c.periodRange('day', '2026-11-24')], ['2026-11-24', '2026-11-24']);
  assert.deepEqual([...c.periodRange('week', '2026-11-23')], ['2026-11-23', '2026-11-29']);
  assert.deepEqual([...c.periodRange('month', '2026-02')], ['2026-02-01', '2026-02-28']);
});

test('cal_copy_parity', () => {
  const c = loadCalendar();
  assert.deepEqual(Object.keys(c.CAL_COPY.es).sort(), Object.keys(c.CAL_COPY.en).sort());
});

// A stand-in DOM where every property and call exists, so the calendar can run
// end to end in Node: a stale name or a typo fails here instead of in the page.
function stub() {
  const fn = function () {};
  return new Proxy(fn, {
    get: (target, key) => {
      if (key === Symbol.toPrimitive) return () => '';
      if (key === Symbol.iterator) return [][Symbol.iterator];
      if (['options', 'children'].includes(key)) return [];
      if (key === 'value' && !('value' in target)) return 'day'; // the group-by select
      if (key === 'querySelectorAll') return () => [];
      if (key in target) return target[key];
      return (target[key] = stub());
    },
    set: (target, key, value) => { target[key] = value; return true; },
    apply: () => stub(),
  });
}

test('createCalendar renders, selects and takes new days without missing names', () => {
  const context = {
    Intl, Map, Date, Math, Number, String, Array, JSON, Object, URLSearchParams,
    location: { search: '' }, window: { innerWidth: 1200 }, document: stub(),
    readStored: () => null, writeStored: () => {}, shellLang: () => 'es',
  };
  vm.runInNewContext(`${source}\nthis.createCalendar = createCalendar;`, context);
  let selected = 'unset';
  const cal = context.createCalendar({
    root: stub(), days: new Map([['2026-11-02', 3], ['2025-05-01', 1]]),
    countText: String, titleText: () => 'Actividad', yearText: (total, year) => `${total} ${year}`,
    onSelect: (range) => { selected = range; },
  });
  cal.render();
  cal.setDays(new Map([['2026-12-01', 2]]));
  cal.clear();
  assert.equal(selected, null);
});

test('selectPeriod selects today inside the requested granularity', () => {
  const context = {
    Intl, Map, Date, Math, Number, String, Array, JSON, Object, URLSearchParams,
    location: { search: '' }, window: { innerWidth: 1200 }, document: stub(),
    readStored: () => null, writeStored: () => {}, shellLang: () => 'es',
  };
  vm.runInNewContext(`${source}\nthis.createCalendar = createCalendar;`, context);
  const calls = [];
  const cal = context.createCalendar({
    root: stub(), days: new Map([['2026-11-02', 3]]),
    countText: String, titleText: () => 'Actividad', yearText: (total, year) => `${total} ${year}`,
    onSelect: (range, from) => calls.push([range, from]),
  });
  cal.render();
  assert.ok(calls.every(([, from]) => from === 'render'), 'a re-render never looks like a user pick');

  const todayIso = new Date().toISOString().slice(0, 10);
  const monday = new Date(`${todayIso}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const monthStart = `${todayIso.slice(0, 7)}-01`;

  calls.length = 0;
  cal.selectPeriod('month');
  assert.equal(calls.at(-1)[0].join(' '), `${monthStart} ${lastDayOf(todayIso)}`);
  assert.equal(calls.at(-1)[1], 'user');
  calls.length = 0;
  cal.selectPeriod('week');
  assert.equal(calls.at(-1)[1], 'user');
  assert.equal(calls.at(-1)[0][0], monday.toISOString().slice(0, 10));
});

function lastDayOf(iso) {
  const [year, month] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

test('selectAll une toda la rejilla en una forma y un recuadro suelto sale del modo', () => {
  const context = {
    Intl, Map, Date, Math, Number, String, Array, JSON, Object, URLSearchParams,
    location: { search: '' }, window: { innerWidth: 1200 }, document: stub(),
    readStored: () => null, writeStored: () => {}, shellLang: () => 'es',
  };
  vm.runInNewContext(`${source}\nthis.createCalendar = createCalendar;`, context);
  const calls = [];
  const cal = context.createCalendar({
    root: stub(), days: new Map([['2026-11-02', 3]]),
    countText: String, titleText: () => 'Actividad', yearText: (total, year) => `${total} ${year}`,
    onSelect: (range, from) => calls.push([range, from]),
  });
  cal.render();
  calls.length = 0;
  cal.selectAll();
  // Todo no acota fechas (el rango es null) y lo elige el usuario.
  assert.deepEqual([calls.at(-1)[0], calls.at(-1)[1]], [null, 'user']);
  // Un re-render dentro del modo Todo no parece una elección del usuario.
  calls.length = 0;
  cal.render();
  assert.ok(calls.every(([, from]) => from === 'render'));
  cal.clear();
  assert.equal(calls.at(-1)[0], null);
});

test('the graph opens at its newest week, also when it was hidden at first', () => {
  const wrap = { clientWidth: 0, scrollWidth: 800, scrollLeft: 0 };
  let resized = () => {};
  const context = {
    Intl, Map, Date, Math, Number, String, Array, JSON, Object, URLSearchParams,
    location: { search: '?year=2025' }, window: { innerWidth: 412 }, document: stub(),
    readStored: () => null, writeStored: () => {}, shellLang: () => 'es',
    ResizeObserver: class { constructor(run) { resized = run; } observe() {} },
  };
  vm.runInNewContext(`${source}\nthis.createCalendar = createCalendar;`, context);
  const root = stub();
  const part = stub();
  root.querySelector = (selector) => (selector === '.grid-wrap' ? wrap : part(selector));
  const cal = context.createCalendar({
    root, days: new Map([['2025-05-01', 1], ['2026-11-02', 3]]),
    countText: String, titleText: () => 'Actividad', yearText: String, onSelect: () => {},
  });
  cal.render();
  assert.equal(wrap.scrollLeft, 0); // nothing to measure while closed
  wrap.clientWidth = 300;
  resized();
  assert.ok(wrap.scrollLeft >= 500, `scrollLeft ${wrap.scrollLeft}`);
  wrap.scrollLeft = 40; // the reader scrolled back: leave it there
  cal.render();
  resized();
  assert.equal(wrap.scrollLeft, 40);
});
