// places.js — public holidays of other places, from date.nager.at (free, no key).
// Nothing is requested until a place is chosen or the picker is opened. Answers are
// cached in the browser, so a chosen place keeps showing without a connection.
// Municipal holidays are not in that source.
const holidays = (() => {
  const API = 'https://date.nager.at/api/v3';
  const SPAIN = {
    AN: 'Andalucía', AR: 'Aragón', AS: 'Asturias', CB: 'Cantabria', CE: 'Ceuta', CL: 'Castilla y León',
    CM: 'Castilla-La Mancha', CN: 'Canarias', CT: 'Cataluña', EX: 'Extremadura', GA: 'Galicia', IB: 'Baleares',
    MC: 'Murcia', MD: 'Madrid', ML: 'Melilla', NC: 'Navarra', PV: 'País Vasco', RI: 'La Rioja', VC: 'Comunidad Valenciana',
  };
  // The countries offered: the EU, the US, the UK and where Spanish is official.
  const HISPANIC = 'AR BO CL CO CR CU DO EC ES GQ GT HN MX NI PA PE PR PY SV UY VE'.split(' ');
  const COUNTRIES = [...HISPANIC, ...'AT BE BG CY CZ DE DK EE FI FR GB GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK US'.split(' ')];
  // Regions with a flag of their own in flags/; the rest show their country's.
  const REGION_FLAGS = { 'ES-CN': 'ic', 'ES-CT': 'es-ct', 'ES-GA': 'es-ga', 'ES-PV': 'es-pv' };
  /** The flag image of a place, or null for a country that is not offered. */
  const flag = (country, region) => (COUNTRIES.includes(country)
    ? `shared/agenda/flags/${REGION_FLAGS[region] ?? country.toLowerCase()}.svg` : null);
  const stored = (key, fallback) => { try { return JSON.parse(readStored(key)) ?? fallback; } catch { return fallback; } };
  const asked = new Map(); // url -> promise, so one address is requested once per visit

  function get(url) {
    if (!asked.has(url)) asked.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }));
    return asked.get(url);
  }

  const places = () => stored('calendarPlaces', []);
  const save = (list) => writeStored('calendarPlaces', JSON.stringify(list));
  const regionName = (code) => (code.startsWith('ES-') ? SPAIN[code.slice(3)] : null) ?? code;

  return {
    places,
    regionName,
    flag,
    countries: async () => (await get(`${API}/AvailableCountries`)).map((c) => c.countryCode).filter((c) => COUNTRIES.includes(c)),
    /** The region codes that have holidays of their own this year. */
    async regions(country, year) {
      const list = await get(`${API}/PublicHolidays/${year}/${country}`);
      return [...new Set(list.flatMap((h) => h.counties ?? []))];
    },
    add(country, region) {
      const list = places();
      if (!list.some((p) => p.country === country && p.region === region)) save([...list, { country, region }]);
    },
    remove(index) { save(places().filter((_, i) => i !== index)); },
    /**
     * One entry per holiday: places that share it are listed in its `places`, and one that
     * is already in my calendar that day only adds them to my event. My own place's
     * holidays are mine: they tint the day, and any holiday I wrote that day stands for
     * them. `kindOf` names a holiday's kind, or nothing when it is not a known one.
     */
    merge(own, elsewhere, kindOf) {
      const mine = own.map((e) => ({ ...e }));
      const groups = new Map();
      for (const e of elsewhere.filter((x) => x.mine)) {
        const place = { country: e.country, region: e.region };
        const written = mine.find((o) => o.category === 'festivo' && !o.freq && o.date === e.date);
        if (written) written.places = [...(written.places ?? []), place];
        else mine.push({ ...e, title: e.label, category: 'festivo', places: [place] });
      }
      for (const e of elsewhere.filter((x) => !x.mine)) {
        const key = `${e.date}|${kindOf(e.label) ?? e.name}`;
        groups.set(key, [...(groups.get(key) ?? []), e]);
      }
      const others = [];
      for (const group of groups.values()) {
        const shared = group.map(({ country, region }) => ({ country, region }));
        const match = mine.find((o) => o.category === 'festivo' && !o.freq && o.date === group[0].date
          && group.some((e) => o.title === e.label || (kindOf(o.title) && kindOf(o.title) === kindOf(e.label))));
        if (match) { match.places = [...(match.places ?? []), ...shared]; continue; }
        const first = group.find((e) => HISPANIC.includes(e.country)) ?? group[0];
        others.push({ ...first, title: group.length > 1 ? first.label : first.title, places: shared });
      }
      return [...mine, ...others];
    },
    /** Events for `years` already cached; missing ones are fetched and `ready` runs when they arrive. */
    events(years, ready, failed, home = null) {
      const isHome = (p) => p.country === home?.country && p.region === home?.region;
      const chosen = places().filter((p) => !isHome(p));
      return (home ? [{ ...home, mine: true }, ...chosen] : chosen).flatMap(({ country, region, mine }) => years.flatMap((year) => {
        const key = `calendarHolidays:${country}:${year}`;
        const list = stored(key, null);
        if (!list) {
          const url = `${API}/PublicHolidays/${year}/${country}`;
          if (!asked.has(url)) get(url).then((data) => { writeStored(key, JSON.stringify(data)); ready(); }, failed);
          return [];
        }
        return list
          .filter((h) => h.types?.includes('Public') && (h.global || h.counties?.includes(region)))
          .map((h) => {
            const label = HISPANIC.includes(country) ? h.localName : h.name;
            return {
              title: `${label} (${region ? regionName(region) : country})`, label, name: h.name, mine, category: 'otros', date: h.date, country, region,
              start: null, end: null, freq: null, count: 0, byday: [], exdates: [],
            };
          });
      }));
    },
  };
})();
