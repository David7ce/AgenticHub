// Draws the Calendar tab with a minimal DOM: every view runs, so a wrong name fails here.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import test from 'node:test';

import { renderCalendarPage } from '../pages/agenda/agenda.mjs';
import { sharedAssets } from '../pages/shared/document.mjs';

class Node {
  constructor(tag) { Object.assign(this, { tag, children: [], dataset: {}, attributes: {}, listeners: {}, className: '', textContent: '', value: '', hidden: false, open: false }); }
  get classList() {
    const add = (name) => { this.className = `${this.className} ${name}`.trim(); };
    return { add, toggle: (name, on) => { if (on) add(name); } };
  }
  get length() { return this.children.length; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(type, listener) { this.listeners[type] = listener; }
}

const all = (node) => [node, ...(node.children ?? []).filter((c) => c instanceof Node).flatMap(all)];
const event = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');

/** Runs the page's own scripts, in the order it links them, on `view`. */
function draw(view) {
  const today = new Date();
  const iso = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const day = iso.replaceAll('-', '');
  const html = renderCalendarPage({
    generatedAt: 'now',
    ics: ['BEGIN:VCALENDAR', 'X-HOME-PLACE:ES-CN',
      event('SUMMARY:Task', 'CATEGORIES:personal', `DTSTART;VALUE=DATE:${day}`),
      event('SUMMARY:Off', 'CATEGORIES:vacaciones', `DTSTART;VALUE=DATE:${day}`),
      event('SUMMARY:Work', 'CATEGORIES:laboral', `DTSTART:${day}T080000`, `DTEND:${day}T090000`, 'RRULE:FREQ=DAILY'),
      'END:VCALENDAR'].join('\r\n'),
  });
  const holiday = [{ date: iso, localName: 'Fiesta', name: 'Holiday', global: true, types: ['Public'] }];
  const store = { calendarView: view, calendarPlaces: JSON.stringify([{ country: 'US', region: '' }]) };
  for (const country of ['ES', 'US']) {
    for (const year of [-1, 0, 1].map((n) => today.getFullYear() + n)) {
      store[`calendarHolidays:${country}:${year}`] = JSON.stringify({ at: Date.now(), list: holiday });
    }
  }
  const ids = new Map();
  const byId = (id) => ids.get(id) ?? ids.set(id, new Node(id)).get(id);
  const document = { getElementById: byId, createElement: (tag) => new Node(tag), createElementNS: (_, tag) => new Node(tag), querySelectorAll: () => [] };
  const assets = new Map(sharedAssets().map((a) => [a.name, a.content]));
  const linked = [...html.matchAll(/src="shared\/((?:agenda\/[\w-]+|systems)\.js)\?/g)].map((m) => assets.get(m[1]));
  const data = html.match(/<script>\n(const AGENDA[\s\S]*?)\n<\/script>/)[1];
  const stubs = {
    document, location: { search: '' }, matchMedia: () => ({ matches: false }), fetch: async () => { throw new Error('no network in tests'); },
    readStored: (key) => store[key] ?? null, writeStored: (key, value) => { store[key] = value; },
    shellLang: () => 'es', shellSystem: () => 'gregorian', initShell: () => {}, localTime: (v) => v,
  };
  new Function(...Object.keys(stubs), [data, ...linked].join('\n'))(...Object.values(stubs));
  return byId;
}

const shown = { month: 'agGrid', week: 'agWeek', day: 'agDayView', year: 'agYear' };
for (const [view, id] of Object.entries(shown)) {
  test(`calendar_draws_the_${view}_view`, () => {
    const $ = draw(view);
    assert.equal($(id).hidden, false);
    assert.ok(all($(id)).length > 1, 'something was drawn');
    assert.ok(all($('agDay')).some((n) => n.textContent === 'Task'));
    // Both places celebrate it, and the home one tints the day.
    assert.ok(all($('agDayOff')).some((n) => n.tag === 'img' && n.src.endsWith('/ic.svg')));
    if (view !== 'day') assert.ok(all($(id)).some((n) => n.className.split(' ').includes('holiday')));
  });
}
