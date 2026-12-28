// The Calendar tab: it reads working/horario.ics and shows each day's events.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import test from 'node:test';

import { parseCalendar, renderCalendarPage } from '../pages/agenda/agenda.mjs';
import { eventsOn } from '../pages/agenda/expand.mjs';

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
