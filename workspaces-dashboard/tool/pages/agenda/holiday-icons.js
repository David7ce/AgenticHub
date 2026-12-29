// holiday-icons.js — flags for a holiday of other places, else one line icon per kind, matched on its name. The names
// come from horario.ics (Spanish) and from date.nager.at (Spanish or English).
const holidayIcon = (() => {
  const PATHS = {
    spark: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3',
    crown: 'M4 18h16M4 15 3 6l5 4 4-6 4 6 5-4-1 9z',
    candle: 'M9 21V10h6v11M6 21h12M12 3c2 2 2 4 0 5-2-1-2-3 0-5z',
    mask: 'M3 7c3-2 6 0 9 0s6-2 9 0c0 7-3 10-6 10-1.500 0-2-2-3-2s-1.500 2-3 2c-3 0-6-3-6-10zM7 11h2M15 11h2',
    cross: 'M12 3v18M6 8h12',
    tools: 'M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9M5 4l5 5',
    island: 'M3 20h18M12 20c0-6 0-9 1-11M13 9c-2-3-5-3-7-1M13 9c2-3 5-3 7-1M13 9c0-2-1-4-3-5',
    star: 'm12 3 2.600 6 6.400.500-5 4.200 1.500 6.300L12 16.700 6.500 20 8 13.700l-5-4.200L9.400 9z',
    flag: 'M5 21V4M5 5h13l-3 4 3 4H5',
    book: 'M12 6c-2-2-5-2-8-1v13c3-1 6-1 8 1 2-2 5-2 8-1V5c-3-1-6-1-8 1zM12 6v13',
    tree: 'm12 3 5 7h-3l5 7H5l5-7H7zM12 17v4',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  };
  // First match wins, so the narrower names go first.
  const KINDS = [
    [/año nuevo|new year/i, 'spark'], [/reyes|epiphany/i, 'crown'], [/carnaval|carnival/i, 'mask'],
    [/santos|saints|candelaria/i, 'candle'], [/cruz|viernes santo|jueves santo|good friday|maundy|easter/i, 'cross'],
    [/trabaj|labou?r|workers/i, 'tools'], [/navidad|christmas/i, 'tree'], [/constitu/i, 'book'],
    [/virgen|inmaculada|asunci|assumption|immaculate/i, 'star'], [/canarias/i, 'island'],
  ];
  const kindOf = (title) => KINDS.find(([re]) => re.test(title))?.[1];
  // One flag per image, however many places share it.
  function flags(places) {
    const found = new Map();
    for (const { country, region } of places) {
      const src = holidays.flag(country, region);
      if (src) found.set(src, [...(found.get(src) ?? []), region || country]);
    }
    if (!found.size) return null;
    const box = document.createElement('span');
    box.className = 'ag-flags';
    box.append(...[...found].map(([src, codes]) => {
      const img = document.createElement('img');
      img.src = src;
      img.alt = img.title = codes.join(', ');
      img.className = 'ag-flag';
      return img;
    }));
    return box;
  }
  const icon = (event) => {
    // A holiday of other places shows their flags.
    const shown = event.places && flags(event.places);
    if (shown) return shown;
    const kind = event.category === 'vacaciones' ? 'sun' : kindOf(event.title) ?? 'flag';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', `ag-icon cat-${event.category}`);
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', PATHS[kind]);
    svg.append(path);
    return svg;
  };
  icon.kind = kindOf;
  return icon;
})();
