// icons.js — every icon the calendar draws: flags for a holiday of other places, else
// one line icon per kind of holiday, and the marks of the sky and the clock.
const icons = (() => {
  const HOLIDAY_PATHS = {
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
  // The lit part of a Moon is as seen from the north.
  const MOON_LIT = { new: '', first: 'M8 2a6 6 0 0 1 0 12z', full: 'M8 2a6 6 0 0 1 0 12a6 6 0 0 1 0-12z', last: 'M8 2a6 6 0 0 0 0 12z' };
  const SOLSTICE = 'M8 5a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5 13 13M13 3l-1.5 1.5M4.5 11.5 3 13';
  const EQUINOX = 'M8 3a5 5 0 1 0 0 10a5 5 0 1 0 0-10zM1 8h14';
  const CLOCK = 'M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM8 5v3l2 2';
  const LINES = { spring: EQUINOX, autumn: EQUINOX, summer: SOLSTICE, winter: SOLSTICE, forward: CLOCK, back: CLOCK };

  function node(tag, attributes) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    return element;
  }

  // One flag per image, however many places share it.
  function flags(places) {
    const found = new Map();
    for (const { country, region } of places) {
      const src = flagFor(country, region);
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

  return {
    holiday(event) {
      // A holiday of other places shows their flags.
      const shown = event.places && flags(event.places);
      if (shown) return shown;
      const kind = event.category === 'vacaciones' ? 'sun' : kindOf(event.title) ?? 'flag';
      const svg = node('svg', { viewBox: '0 0 24 24', class: `ag-icon cat-${event.category}`, 'aria-hidden': 'true' });
      svg.append(node('path', { d: HOLIDAY_PATHS[kind] }));
      return svg;
    },
    /** A mark of `marksOn`, named `label` for a screen reader and on hover. */
    mark(key, label) {
      const svg = node('svg', { viewBox: '0 0 16 16', class: 'ag-sky', role: 'img', 'aria-label': label });
      const title = node('title', {});
      title.textContent = label;
      svg.append(title);
      if (key in LINES) svg.append(node('path', { d: LINES[key] }));
      else svg.append(node('circle', { cx: 8, cy: 8, r: 6 }), node('path', { class: 'lit', d: MOON_LIT[key] }));
      return svg;
    },
  };
})();
