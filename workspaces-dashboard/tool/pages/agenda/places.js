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
    countries: async () => (await get(`${API}/AvailableCountries`)).map((c) => c.countryCode),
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
    /** Events for `years` already cached; missing ones are fetched and `ready` runs when they arrive. */
    events(years, ready, failed) {
      return places().flatMap(({ country, region }) => years.flatMap((year) => {
        const key = `calendarHolidays:${country}:${year}`;
        const list = stored(key, null);
        if (!list) {
          const url = `${API}/PublicHolidays/${year}/${country}`;
          if (!asked.has(url)) get(url).then((data) => { writeStored(key, JSON.stringify(data)); ready(); }, failed);
          return [];
        }
        return list
          .filter((h) => h.types?.includes('Public') && (h.global || h.counties?.includes(region)))
          .map((h) => ({
            title: `${country === 'ES' ? h.localName : h.name} (${region ? regionName(region) : country})`, category: 'otros', date: h.date,
            start: null, end: null, freq: null, count: 0, byday: [], exdates: [],
          }));
      }));
    },
  };
})();
