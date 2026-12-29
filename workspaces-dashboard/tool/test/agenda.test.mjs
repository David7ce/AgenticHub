// The Calendar tab: it reads working/horario.ics and shows each day's events.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import { SYSTEMS, monthStart, shiftMonth, startOfWeek, systemDay, yearRange } from '../pages/shared/systems.mjs';
import test from 'node:test';

import { homePlace, parseCalendar, renderCalendarPage } from '../pages/agenda/agenda.mjs';
import { eventsOn } from '../pages/agenda/expand.mjs';
import { COUNTRIES, flagFor, mergeHolidays } from '../pages/agenda/holidays.mjs';
import { marksOn, moonPhase, seasonStart } from '../pages/agenda/sky.mjs';
import { PAGE_ASSETS, readPageAsset, toClassicScript } from '../pages/shared/document.mjs';

const event = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const ICS = [
  'BEGIN:VCALENDAR',
  event('SUMMARY:Job', 'CATEGORIES:laboral', 'DTSTART;TZID=Atlantic/Canary:20270118T080000',
    'DTEND;TZID=Atlantic/Canary:20270118T103000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
    'EXDATE;TZID=Atlantic/Canary:20270202T080000', 'BEGIN:VALARM', 'DESCRIPTION:x', 'TRIGGER:-PT0M', 'END:VALARM'),
  event('SUMMARY:Wake', 'DTSTART;TZID=Atlantic/Canary:20261229T093000', 'RRULE:FREQ=DAILY;COUNT=4'),
  event('SUMMARY:Holiday\\, island', 'CATEGORIES:festivo', 'DTSTART;VALUE=DATE:20270202', 'DTEND;VALUE=DATE:20270203'),
  'END:VCALENDAR',
].join('\r\n');

const titles = (date) => eventsOn(parseCalendar(ICS), date).map((e) => e.title);

test('calendar_expands_weekly_daily_and_all_day_events', () => {
  assert.deepEqual(titles('2027-01-18'), ['Job']);
  assert.deepEqual(titles('2027-01-23'), [], 'Saturday');
  assert.deepEqual(titles('2027-01-11'), [], 'before the first occurrence');
  assert.deepEqual(titles('2027-01-01'), ['Wake'], 'fourth and last day');
  assert.deepEqual(titles('2027-01-02'), []);
  assert.deepEqual(titles('2027-02-02'), ['Holiday, island'], 'the work block is excluded that day');
});

test('calendar_page_carries_the_events_and_marks_its_tab', () => {
  const html = renderCalendarPage({ ics: ICS, generatedAt: 'now' });
  assert.match(html, /<a id="tabCalendar" href="calendar\.html" aria-current="page">/);
  assert.ok(html.includes('"title":"Job"') && !html.includes('<!--SHELL-->'));
  assert.doesNotThrow(() => renderCalendarPage(), 'a machine without the file still builds');
});

test('month_grid_follows_the_chosen_calendar', () => {
  // 1 January 2027 is 23 Rajab 1448, 22 Tevet 5787 and 11 Dey 1405.
  assert.deepEqual(['islamic', 'hebrew', 'persian'].map((s) => systemDay('2027-01-01', s)), [23, 22, 11]);
  assert.equal(monthStart('2027-01-01', 'islamic'), '2026-12-10');
  assert.equal(shiftMonth('2027-01-31', 'gregorian', 1), '2027-02-01', 'no month is skipped');
  for (const system of Object.keys(SYSTEMS)) {
    const next = shiftMonth('2027-01-01', system, 1);
    assert.equal(systemDay(next, system), 1, system);
    assert.equal(shiftMonth(next, system, -1), monthStart('2027-01-01', system), system);
  }
  assert.deepEqual(['gregorian', 'hebrew', 'persian'].map((s) => startOfWeek('2027-01-01', s)), ['2026-12-28', '2026-12-27', '2026-12-26']);
  assert.deepEqual(yearRange('2027-01-01', 'gregorian'), ['2027-01-01', '2027-12-31']);
  assert.deepEqual(yearRange('2027-01-01', 'persian'), ['2026-03-21', '2027-03-20']);
});

// places.js is a classic page script: run it after the module it uses, with the two storage helpers.
const places = (store = {}) => new Function('readStored', 'writeStored',
  `${toClassicScript(readPageAsset('agenda/holidays.mjs'))}\n${readPageAsset('agenda/places.js')}\nreturn places;`)(
  (key) => store[key] ?? null, (key, value) => { store[key] = value; });

test('every_offered_country_and_region_flag_is_built', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ['ES', 'JP', 'US'].map((countryCode) => ({ countryCode })) }));
  assert.deepEqual(await places().countries(), ['ES', 'US'], 'only the offered countries');
  assert.equal(flagFor('JP'), null);
  assert.equal(flagFor('ES', 'ES-MD'), 'shared/agenda/flags/es.svg');
  assert.equal(flagFor('ES', 'ES-CN'), 'shared/agenda/flags/ic.svg');
  assert.equal(COUNTRIES.length, 49);
  const built = new Set(PAGE_ASSETS);
  for (const src of [...COUNTRIES.map((c) => flagFor(c)), ...['ES-CN', 'ES-CT', 'ES-GA', 'ES-PV'].map((r) => flagFor('ES', r))]) {
    assert.ok(built.has(src.replace('shared/', '')), src);
  }
});

test('spanish_speaking_countries_keep_their_local_holiday_names', () => {
  const day = (localName, name) => [{ date: '2027-05-01', localName, name, global: true, types: ['Public'] }];
  const chosen = places({
    calendarPlaces: JSON.stringify([{ country: 'MX', region: '' }, { country: 'FR', region: '' }]),
    'calendarHolidays:MX:2027': JSON.stringify({ at: Date.now(), list: day('Día del Trabajo', 'Labour Day') }),
    'calendarHolidays:FR:2027': JSON.stringify({ at: Date.now(), list: day('Fête du Travail', 'Labour Day') }),
  });
  assert.deepEqual(chosen.events([2027], () => {}, () => {}).map((e) => [e.title, e.country]),
    [['Día del Trabajo (MX)', 'MX'], ['Labour Day (FR)', 'FR']]);
});

test('a_holiday_shared_by_several_places_is_listed_once', () => {
  const other = (country, date, name, label = name) => ({ title: `${label} (${country})`, label, name, date, country, region: '', category: 'otros', freq: null });
  const merged = mergeHolidays(
    [{ title: 'Año Nuevo', category: 'festivo', date: '2027-01-01', freq: null }],
    [other('US', '2027-01-01', "New Year's Day"), other('MX', '2027-01-01', "New Year's Day", 'Año Nuevo'),
      other('FR', '2027-05-01', 'Labour Day'), other('MX', '2027-05-01', 'Labour Day', 'Día del Trabajo'),
      other('US', '2027-07-04', 'Independence Day')]);
  assert.deepEqual(merged.map((e) => [e.title, e.category, e.places.map((p) => p.country).join()]), [
    ['Año Nuevo', 'festivo', 'US,MX'],
    ['Día del Trabajo', 'otros', 'FR,MX'],
    ['Independence Day (US)', 'otros', 'US'],
  ]);
});

test('my_own_place_counts_as_my_holidays', () => {
  assert.deepEqual(homePlace('X-HOME-PLACE:ES-CN\r\n'), { country: 'ES', region: 'ES-CN' });
  assert.deepEqual(homePlace('X-HOME-PLACE:MX\n'), { country: 'MX', region: '' });
  assert.equal(homePlace(ICS), null);
  const home = (date, label) => ({ title: `${label} (Canarias)`, label, name: label, date, country: 'ES', region: 'ES-CN', mine: true, category: 'otros', freq: null });
  const merged = mergeHolidays([{ title: 'Fiesta nacional', category: 'festivo', date: '2027-10-12', freq: null }],
    [home('2027-10-12', 'Hispanidad'), home('2028-05-30', 'Día de Canarias')]);
  assert.deepEqual(merged.map((e) => [e.title, e.category, e.places.length]),
    [['Fiesta nacional', 'festivo', 1], ['Día de Canarias', 'festivo', 1]]);
});

test('moon_phases_fall_on_their_published_days', () => {
  const on = (iso) => moonPhase(Date.parse(`${iso}T00:00Z`), Date.parse(`${iso}T00:00Z`) + 864e5);
  assert.deepEqual(['2000-01-06', '2024-04-08', '2025-03-14'].map(on), ['new', 'new', 'full']);
  assert.deepEqual(['2027-01-07', '2027-01-15', '2027-01-22', '2027-01-29'].map(on), ['new', 'first', 'full', 'last']);
  let found = 0;
  for (let day = Date.UTC(2027, 0, 1); day < Date.UTC(2028, 0, 1); day += 864e5) if (moonPhase(day, day + 864e5)) found++;
  assert.ok(found >= 49 && found <= 50, `${found} phases in a year`);
});

test('seasons_start_on_their_published_days', () => {
  const found = [];
  for (let day = Date.UTC(2024, 0, 1); day < Date.UTC(2025, 0, 1); day += 864e5) {
    const season = seasonStart(day, day + 864e5);
    if (season) found.push([new Date(day).toISOString().slice(0, 10), season]);
  }
  assert.deepEqual(found, [['2024-03-20', 'spring'], ['2024-06-20', 'summer'], ['2024-09-22', 'autumn'], ['2024-12-21', 'winter']]);
});

test('a_place_added_after_listing_its_regions_shows_without_reloading', async (t) => {
  const day = { date: '2027-07-04', localName: 'Independence Day', name: 'Independence Day', global: true, types: ['Public'] };
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => [day] }));
  const chosen = places();
  await chosen.regions('US', 2027);
  chosen.add('US', '');
  let repainted = 0;
  chosen.events([2027], () => { repainted++; }, () => {});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(repainted, 1);
  assert.equal(chosen.events([2027], () => {}, () => {}).length, 1);
});

test('marks_include_the_clock_change_of_the_time_zone', () => {
  const midnight = (iso, offset) => ({ getTime: () => Date.parse(`${iso}T00:00Z`) + offset * 6e4, getTimezoneOffset: () => offset });
  assert.deepEqual(marksOn(midnight('2027-03-28', 0), midnight('2027-03-29', -60)), ['forward']);
  assert.deepEqual(marksOn(midnight('2027-10-31', -60), midnight('2027-11-01', 0)), ['back']);
  assert.deepEqual(marksOn(midnight('2027-03-20', 0), midnight('2027-03-21', 0)), ['spring']);
});

test('cached_holidays_are_asked_again_after_a_month_and_kept_until_then', async (t) => {
  const day = (name) => [{ date: '2027-07-04', localName: name, name, global: true, types: ['Public'] }];
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => { requests++; return { ok: true, json: async () => day('New date') }; });
  const cache = (days) => ({
    calendarPlaces: JSON.stringify([{ country: 'US', region: '' }]),
    'calendarHolidays:US:2027': JSON.stringify({ at: Date.now() - days * 864e5, list: day('Old date') }),
  });
  const labels = (chosen) => chosen.events([2027], () => {}, () => {}).map((e) => e.label);
  assert.deepEqual(labels(places(cache(29))), ['Old date']);
  assert.equal(requests, 0, 'still fresh');
  const chosen = places(cache(31));
  assert.deepEqual(labels(chosen), ['Old date'], 'shown while it is asked again');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(labels(chosen), ['New date']);
  assert.equal(requests, 1);
});
