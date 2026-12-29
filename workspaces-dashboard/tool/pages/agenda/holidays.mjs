// holidays.mjs — the rules for public holidays: which places are offered, their flags,
// the kind of a holiday, and how those of several places join my own calendar.
// Dependency-free: the build tests it and the page runs the same source.

// The countries offered: the EU, the US, the UK and where Spanish is official.
export const HISPANIC = 'AR BO CL CO CR CU DO EC ES GQ GT HN MX NI PA PE PR PY SV UY VE'.split(' ');
export const COUNTRIES = [...HISPANIC, ...'AT BE BG CY CZ DE DK EE FI FR GB GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK US'.split(' ')];

const SPAIN_REGIONS = {
  AN: 'Andalucía', AR: 'Aragón', AS: 'Asturias', CB: 'Cantabria', CE: 'Ceuta', CL: 'Castilla y León',
  CM: 'Castilla-La Mancha', CN: 'Canarias', CT: 'Cataluña', EX: 'Extremadura', GA: 'Galicia', IB: 'Baleares',
  MC: 'Murcia', MD: 'Madrid', ML: 'Melilla', NC: 'Navarra', PV: 'País Vasco', RI: 'La Rioja', VC: 'Comunidad Valenciana',
};
const UK_REGIONS = { ENG: 'England', NIR: 'Northern Ireland', SCT: 'Scotland', WLS: 'Wales' };
export const regionName = (code) => ({ ES: SPAIN_REGIONS, GB: UK_REGIONS }[code.slice(0, 2)]?.[code.slice(3)]) ?? code;

// Regions with a flag of their own in flags/; the rest show their country's.
const REGION_FLAGS = { 'ES-CN': 'ic', 'ES-CT': 'es-ct', 'ES-GA': 'es-ga', 'ES-PV': 'es-pv' };
/** The flag image of a place, or null for a country that is not offered. */
export const flagFor = (country, region) => (COUNTRIES.includes(country)
  ? `shared/agenda/flags/${REGION_FLAGS[region] ?? country.toLowerCase()}.svg` : null);

// Titles come from horario.ics (Spanish) and from date.nager.at (Spanish or English).
// First match wins, so the narrower names go first.
const KINDS = [
  [/año nuevo|new year/i, 'spark'], [/reyes|epiphany/i, 'crown'], [/carnaval|carnival/i, 'mask'],
  [/santos|saints|candelaria/i, 'candle'], [/cruz|viernes santo|jueves santo|good friday|maundy|easter/i, 'cross'],
  [/trabaj|labou?r|workers/i, 'tools'], [/navidad|christmas/i, 'tree'], [/constitu/i, 'book'],
  [/virgen|inmaculada|asunci|assumption|immaculate/i, 'star'], [/canarias/i, 'island'],
];
/** A holiday's kind, or undefined when it is not a known one. */
export const kindOf = (title) => KINDS.find(([re]) => re.test(title))?.[1];

/** One place's year, as date.nager.at answers it, as calendar events. */
export function toEvents(list, { country, region, mine }) {
  return list
    .filter((h) => h.types?.includes('Public') && (h.global || h.counties?.includes(region)))
    .map((h) => {
      const label = HISPANIC.includes(country) ? h.localName : h.name;
      return {
        title: `${label} (${region ? regionName(region) : country})`, label, name: h.name, mine, category: 'otros',
        date: h.date, country, region, start: null, end: null, freq: null, count: 0, byday: [], exdates: [],
      };
    });
}

const placeOf = ({ country, region }) => ({ country, region });
const writtenOn = (events, date, test = () => true) => events.find((e) => e.category === 'festivo' && !e.freq && e.date === date && test(e));
const addPlaces = (event, places) => { event.places = [...(event.places ?? []), ...places]; };

/**
 * One entry per holiday: places that share it are listed in its `places`, and one that
 * is already in my calendar that day only adds them to my event. My own place's
 * holidays are mine: they tint the day, and any holiday I wrote that day stands for them.
 */
export function mergeHolidays(own, elsewhere) {
  const mine = own.map((e) => ({ ...e }));
  for (const e of elsewhere.filter((x) => x.mine)) {
    const written = writtenOn(mine, e.date);
    if (written) addPlaces(written, [placeOf(e)]);
    else mine.push({ ...e, title: e.label, category: 'festivo', places: [placeOf(e)] });
  }
  const groups = new Map();
  for (const e of elsewhere.filter((x) => !x.mine)) {
    const key = `${e.date}|${kindOf(e.label) ?? e.name}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const others = [];
  for (const group of groups.values()) {
    const same = (o) => group.some((e) => o.title === e.label || (kindOf(o.title) && kindOf(o.title) === kindOf(e.label)));
    const match = writtenOn(mine, group[0].date, same);
    if (match) { addPlaces(match, group.map(placeOf)); continue; }
    const first = group.find((e) => HISPANIC.includes(e.country)) ?? group[0];
    others.push({ ...first, title: group.length > 1 ? first.label : first.title, places: group.map(placeOf) });
  }
  return [...mine, ...others];
}
