// systems.mjs — the calendar systems the month grid can follow. The browser's Intl does
// the conversion, so there is nothing to install. Dates travel as Gregorian ISO strings;
// a system only decides where its months start and how a date is written.
// Dependency-free: the build tests it and the page runs the same source.

/** `weekStart` is a `Date#getDay` number: 0 Sunday, 1 Monday, 6 Saturday. */
export const SYSTEMS = {
  gregorian: { ca: 'gregory', weekStart: 1 },
  islamic: { ca: 'islamic-umalqura', weekStart: 0 },
  hebrew: { ca: 'hebrew', weekStart: 0 },
  persian: { ca: 'persian', weekStart: 6 },
};

export const shiftDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

const dayFormats = new Map();
/** The day of the month of `iso` in `system`. */
export function systemDay(iso, system) {
  if (!dayFormats.has(system)) {
    dayFormats.set(system, new Intl.DateTimeFormat(`en-u-ca-${SYSTEMS[system].ca}-nu-latn`, { day: 'numeric', timeZone: 'UTC' }));
  }
  return Number(dayFormats.get(system).formatToParts(Date.parse(iso)).find((p) => p.type === 'day').value);
}

/** The first day of the `system` month that holds `iso`. */
export const monthStart = (iso, system) => shiftDays(iso, 1 - systemDay(iso, system));

/** The first day of the next (`1`) or previous (`-1`) month. Months here last 28 to 31 days. */
export const shiftMonth = (iso, system, direction) => {
  const start = monthStart(iso, system);
  return monthStart(shiftDays(start, direction > 0 ? 32 : -1), system);
};

/** The first day of the week that holds `iso`. */
export const startOfWeek = (iso, system) => shiftDays(iso, -((new Date(Date.parse(iso)).getUTCDay() - SYSTEMS[system].weekStart + 7) % 7));

const yearFormats = new Map();
/** The year number of `iso` in `system`. */
export function systemYear(iso, system) {
  if (!yearFormats.has(system)) {
    yearFormats.set(system, new Intl.DateTimeFormat(`en-u-ca-${SYSTEMS[system].ca}-nu-latn`, { year: 'numeric', timeZone: 'UTC' }));
  }
  return Number(yearFormats.get(system).formatToParts(Date.parse(iso)).find((p) => p.type === 'year').value);
}

/** Inclusive first and last day of the `system` year that holds `iso`. */
export function yearRange(iso, system) {
  const year = systemYear(iso, system);
  let start = monthStart(iso, system);
  while (systemYear(shiftDays(start, -1), system) === year) start = shiftMonth(start, system, -1);
  let next = shiftMonth(iso, system, 1);
  while (systemYear(next, system) === year) next = shiftMonth(next, system, 1);
  return [start, shiftDays(next, -1)];
}
