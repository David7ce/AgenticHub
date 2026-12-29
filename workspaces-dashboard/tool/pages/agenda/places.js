// places.js — the places chosen for their holidays, and their years from date.nager.at
// (free, no key). Nothing is requested until a place is chosen or the picker is opened.
// Answers are cached in the browser and asked again after a month, so a chosen place
// keeps showing without a connection and a moved date arrives. Municipal holidays are not in that source. The rules are in holidays.mjs.
const places = (() => {
  const API = 'https://date.nager.at/api/v3';
  const MONTH = 30 * 864e5;
  const stored = (key, fallback) => { try { return JSON.parse(readStored(key)) ?? fallback; } catch { return fallback; } };
  const asked = new Map(); // url -> promise, so one address is requested once per visit
  const storing = new Set(); // urls whose answer is being cached

  function get(url) {
    if (!asked.has(url)) asked.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }));
    return asked.get(url);
  }

  const yearUrl = (country, year) => `${API}/PublicHolidays/${year}/${country}`;
  const list = () => stored('calendarPlaces', []);
  const save = (chosen) => writeStored('calendarPlaces', JSON.stringify(chosen));

  return {
    list,
    countries: async () => (await get(`${API}/AvailableCountries`)).map((c) => c.countryCode).filter((c) => COUNTRIES.includes(c)),
    /** The region codes that have holidays of their own this year. */
    async regions(country, year) {
      return [...new Set((await get(yearUrl(country, year))).flatMap((h) => h.counties ?? []))];
    },
    add(country, region) {
      const chosen = list();
      if (!chosen.some((p) => p.country === country && p.region === region)) save([...chosen, { country, region }]);
    },
    remove(index) { save(list().filter((_, i) => i !== index)); },
    /** Events for `years` as cached; missing or month-old ones are fetched and `ready` runs when they arrive. */
    events(years, ready, failed, home = null) {
      const isHome = (p) => p.country === home?.country && p.region === home?.region;
      const chosen = list().filter((p) => !isHome(p));
      return (home ? [{ ...home, mine: true }, ...chosen] : chosen).flatMap((place) => years.flatMap((year) => {
        const key = `calendarHolidays:${place.country}:${year}`;
        const cached = stored(key, null);
        // `{ at, list }`; a bare list was cached before it was dated, so it is old.
        const events = cached ? toEvents(cached.list ?? cached, place) : [];
        if (cached?.list && Date.now() - cached.at < MONTH) return events;
        const url = yearUrl(place.country, year);
        if (!storing.has(url)) {
          storing.add(url);
          get(url).then((data) => { writeStored(key, JSON.stringify({ at: Date.now(), list: data })); ready(); }, failed);
        }
        return events;
      }));
    },
  };
})();
