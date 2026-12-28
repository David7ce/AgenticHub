// expand.mjs — which calendar events fall on a day. Dependency-free: the build
// tests it and the page runs the same source.

/** `2027-01-04` -> days since 1970, so date arithmetic needs no time zone. */
export const dayNumber = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** True when `event` happens on `iso`. Supports no rule, DAILY (COUNT) and WEEKLY (BYDAY). */
export function occursOn(event, iso) {
  const offset = dayNumber(iso) - dayNumber(event.date);
  if (offset < 0 || event.exdates.includes(iso)) return false;
  if (!event.freq) return offset === 0;
  if (event.freq === 'DAILY') return !event.count || offset < event.count;
  if (event.freq === 'WEEKLY') return event.byday.includes(WEEKDAYS[new Date(dayNumber(iso) * 864e5).getUTCDay()]);
  return false;
}

/** The events of one day: all-day first, then by start time. */
export const eventsOn = (events, iso) => events.filter((e) => occursOn(e, iso))
  .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
