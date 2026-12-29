// agenda.mjs — read `working/horario.ics` and render the Calendar tab. The .ics is
// the only editable copy (a phone calendar imports the same file); nothing here writes it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readPageAsset, renderDocument } from '../shared/document.mjs';
import { WORKING_DIR } from '../shared/notes.mjs';

export const CALENDAR_PATH = join(WORKING_DIR, 'horario.ics');

/** The file's text, or '' when this machine has none. */
export function readCalendar(path = CALENDAR_PATH) {
  try { return readFileSync(path, 'utf8'); } catch { return ''; }
}

const isoDate = (value) => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
const clock = (value) => (value?.includes('T') ? `${value.slice(9, 11)}:${value.slice(11, 13)}` : null);
const unescape = (text) => text.replace(/\\([,;\\])/g, '$1');

/** The subset of iCalendar this panel writes: VEVENT with DTSTART/DTEND, RRULE, EXDATE, CATEGORIES. */
export function parseCalendar(ics) {
  const events = [];
  let event = null;
  let nested = false; // inside VALARM, whose properties are not the event's
  for (const line of String(ics).replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') event = { title: '', category: '', date: '', start: null, end: null, freq: null, count: 0, byday: [], exdates: [] };
    else if (line === 'BEGIN:VALARM') nested = true;
    else if (line === 'END:VALARM') nested = false;
    else if (line === 'END:VEVENT') { if (event?.date) events.push(event); event = null; }
    else if (event && !nested) {
      const colon = line.indexOf(':');
      const name = line.slice(0, colon).split(';')[0];
      const value = line.slice(colon + 1);
      if (name === 'SUMMARY') event.title = unescape(value);
      else if (name === 'CATEGORIES') event.category = value.toLowerCase();
      else if (name === 'DTSTART') { event.date = isoDate(value); event.start = clock(value); }
      else if (name === 'DTEND') event.end = clock(value);
      else if (name === 'EXDATE') event.exdates.push(...value.split(',').map(isoDate));
      else if (name === 'RRULE') {
        const rule = Object.fromEntries(value.split(';').map((part) => part.split('=')));
        event.freq = rule.FREQ ?? null;
        event.count = Number(rule.COUNT ?? 0);
        event.byday = rule.BYDAY ? rule.BYDAY.split(',') : [];
      }
    }
  }
  return events;
}

/** My own place, from an `X-HOME-PLACE:ES-CN` line; its holidays count as mine. */
export function homePlace(ics) {
  const [, country, region] = /^X-HOME-PLACE:([A-Z]{2})(-[A-Z0-9]{1,3})?\s*$/m.exec(String(ics)) ?? [];
  return country ? { country, region: region ? country + region : '' } : null;
}

/** `dist/calendar.html`. */
export function renderCalendarPage({ ics = '', generatedAt = '' } = {}) {
  return renderDocument(readPageAsset('agenda/agenda.html'), 'calendar', {
    page: ['agenda/agenda.css', 'agenda/expand.js', 'agenda/holidays.js', 'agenda/sky.js', 'agenda/places.js', 'agenda/icons.js', 'agenda/copy.js', 'agenda/agenda.js'],
    data: { AGENDA: { generatedAt, events: parseCalendar(ics), home: homePlace(ics) } },
  });
}
