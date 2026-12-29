// Year heatmap shared by Projects and AI Usage. Data and selection bounds are
// ISO dates in UTC. Years, months and the first day of the week follow the calendar system
// of the header menu (systems.js); Gregorian, Monday first, unless another one is chosen.
const CAL_COPY = {
  es: {
    locale: 'es-ES', groupBy: 'Agrupar por', day: 'Día', week: 'Semana', month: 'Mes', year: 'Año',
    prevYear: 'Año anterior', nextYear: 'Año siguiente', less: 'Menos', more: 'Más', clear: 'Quitar',
    tipDay: '{value} el {label}', tipWeek: '{value} en la semana del {label}', tipMonth: '{value} en {label}',
    weekOf: 'Semana del {label}', all: 'Todo',
  },
  en: {
    locale: 'en-US', groupBy: 'Group by', day: 'Day', week: 'Week', month: 'Month', year: 'Year',
    prevYear: 'Previous year', nextYear: 'Next year', less: 'Less', more: 'More', clear: 'Clear',
    tipDay: '{value} on {label}', tipWeek: '{value} in the week of {label}', tipMonth: '{value} in {label}',
    weekOf: 'Week of {label}', all: 'All',
  },
  pt: {
    locale: 'pt-PT', groupBy: 'Agrupar por', day: 'Dia', week: 'Semana', month: 'Mês', year: 'Ano',
    prevYear: 'Ano anterior', nextYear: 'Ano seguinte', less: 'Menos', more: 'Mais', clear: 'Remover',
    tipDay: '{value} em {label}', tipWeek: '{value} na semana de {label}', tipMonth: '{value} em {label}',
    weekOf: 'Semana de {label}', all: 'Tudo',
  },
  fr: {
    locale: 'fr-FR', groupBy: 'Grouper par', day: 'Jour', week: 'Semaine', month: 'Mois', year: 'Année',
    prevYear: 'Année précédente', nextYear: 'Année suivante', less: 'Moins', more: 'Plus', clear: 'Retirer',
    tipDay: '{value} le {label}', tipWeek: '{value} la semaine du {label}', tipMonth: '{value} en {label}',
    weekOf: 'Semaine du {label}', all: 'Tout',
  },
};

const calDate = (iso) => new Date(iso + 'T00:00:00Z');
const calIso = (date) => date.toISOString().slice(0, 10);

/**
 * 4 levels on a logarithmic scale between the view's least and most active day: each level
 * is the same ratio wider than the last, so one huge day does not flatten the rest and a
 * darker cell still means clearly more, not just a higher rank.
 */
function bucketLevels(counts) {
  const active = [...counts.values()].filter((count) => count > 0);
  const low = Math.log(Math.min(...active));
  const span = Math.log(Math.max(...active)) - low;
  return new Map([...counts].map(([key, count]) => [key, {
    count, level: count > 0 ? (span ? Math.min(4, 1 + Math.floor(((Math.log(count) - low) / span) * 4)) : 4) : 0,
  }]));
}

function addDays(iso, n) {
  const d = calDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return calIso(d);
}

const calSystem = () => (typeof shellSystem === 'function' ? shellSystem() : 'gregorian');

/** Days since the day that starts the week. */
function weekOffset(iso, system = 'gregorian') {
  return (calDate(iso).getUTCDay() - (system === 'gregorian' ? 1 : SYSTEMS[system].weekStart) + 7) % 7;
}
function weekStart(iso, system) { return addDays(iso, -weekOffset(iso, system)); }
/** A month block's key: `YYYY-MM` in the Gregorian calendar, its first day in the others. */
function monthKey(iso, system = 'gregorian') { return system === 'gregorian' ? iso.slice(0, 7) : monthStart(iso, system); }

function aggregateActivity(days, system = 'gregorian') {
  const sums = { day: new Map(), week: new Map(), month: new Map() };
  for (const [date, count] of days) {
    for (const [granularity, key] of [['day', date], ['week', weekStart(date, system)], ['month', monthKey(date, system)]]) {
      sums[granularity].set(key, (sums[granularity].get(key) || 0) + count);
    }
  }
  return { day: bucketLevels(sums.day), week: bucketLevels(sums.week), month: bucketLevels(sums.month) };
}

/** Inclusive ISO dates of one heatmap block. */
function periodRange(granularity, key, system = 'gregorian') {
  if (granularity === 'day') return [key, key];
  if (granularity === 'week') return [key, addDays(key, 6)];
  if (key.length > 7) return [key, addDays(shiftMonth(key, system, 1), -1)];
  const d = calDate(`${key}-01`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return [`${key}-01`, calIso(d)];
}

function createCalendar({ root, days, countText, titleText, yearText, hintText, onSelect, storageKey }) {
  const part = (name) => root.querySelector('[data-cal="' + name + '"]');
  const yearEl = part('year');
  const granularityEl = part('granularity');
  const weeksEl = part('weeks');
  const monthsEl = part('months');
  const params = new URLSearchParams(location.search);
  const today = () => calIso(new Date());
  const copy = () => CAL_COPY[shellLang()];
  const localized = new Map();
  const fmt = (options) => {
    const locale = system === 'gregorian' ? copy().locale : `${copy().locale}-u-ca-${SYSTEMS[system].ca}`;
    const key = JSON.stringify([locale, options]);
    if (!localized.has(key)) localized.set(key, new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }));
    return localized.get(key);
  };
  const say = (key, vars = {}) => copy()[key].replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? '');
  let levels;
  let system = calSystem();
  let shownDays = days;
  let years;
  let selection = null;
  // Modo Todo: toda la rejilla del año como una sola forma, con su contorno, en vez de recuadros sueltos.
  let allMode = false;
  let tabStop = null;
  const gridWrap = root.querySelector('.grid-wrap');
  let revealed = null; // the year already scrolled into place
  let newest = 1; // share of the grid's width up to the week to show

  let tooltip = document.getElementById('tooltip');
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.id = 'tooltip';
    tooltip.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltip);
  }
  if (storageKey) {
    if (readStored(storageKey) === 'closed') root.open = false;
    root.addEventListener('toggle', () => writeStored(storageKey, root.open ? 'open' : 'closed'));
  }
  if (['day', 'week', 'month'].includes(params.get('granularity'))) granularityEl.value = params.get('granularity');

  const yearLabel = (iso) => (system === 'gregorian' ? iso.slice(0, 4) : String(systemYear(iso, system)));
  function replaceDays(nextDays, anchor) {
    shownDays = nextDays;
    levels = aggregateActivity(nextDays, system);
    const dates = [today(), ...nextDays.keys()].sort();
    years = [];
    if (system === 'gregorian') {
      for (let y = Number(dates[0].slice(0, 4)); y <= Number(dates.at(-1).slice(0, 4)); y++) {
        years.unshift({ start: `${y}-01-01`, end: `${y}-12-31` });
      }
    } else {
      for (let iso = dates[0]; ;) {
        const [start, end] = yearRange(iso, system);
        years.unshift({ start, end });
        if (end >= dates.at(-1)) break;
        iso = addDays(end, 1);
      }
    }
    yearEl.replaceChildren(...years.map(({ start }) => {
      const option = document.createElement('option');
      option.value = start;
      option.textContent = yearLabel(start);
      return option;
    }));
    const numericYear = params.get('year');
    const requested = !anchor && /^\d+$/.test(numericYear ?? '')
      ? years.find((item) => item.start.startsWith(numericYear)) : null;
    const containing = years.find(({ start, end }) => start <= (anchor || today()) && (anchor || today()) <= end);
    yearEl.value = (requested || containing || years[0]).start;
  }
  replaceDays(days);

  function weekLabel(key) {
    const date = fmt({ month: 'short', day: 'numeric' });
    return date.format(calDate(key)) + ' – ' + fmt({ month: 'short', day: 'numeric', year: 'numeric' }).format(calDate(addDays(key, 6)));
  }

  function period(iso, granularity) {
    const key = granularity === 'week' ? weekStart(iso, system)
      : granularity === 'month' ? monthKey(iso, system) : iso;
    const entry = levels[granularity].get(key);
    const count = entry?.count ?? 0;
    const label = granularity === 'week' ? weekLabel(key) : fmt(granularity === 'month'
      ? { month: 'long', year: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }).format(calDate(iso));
    const tip = say({ day: 'tipDay', week: 'tipWeek', month: 'tipMonth' }[granularity], { label, value: countText(count) });
    return { iso, key, count, level: entry?.level ?? 0, label: granularity === 'week' ? say('weekOf', { label }) : label, tip, granularity };
  }

  function range() {
    return selection && selection.granularity !== 'all' ? periodRange(selection.granularity, selection.key, system) : null;
  }

  /** Todo: desde el primer día con datos hasta hoy. */
  function allSpan() {
    const first = [...levels.day.keys()].sort()[0] ?? today();
    return { from: first < today() ? first : today(), to: today() };
  }

  function allSelection(iso) {
    let count = 0;
    for (const entry of levels.day.values()) count += entry.count;
    const { from, to } = allSpan();
    const day = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
    const label = `${say('all')} · ${day.format(calDate(from))} – ${day.format(calDate(to))}`;
    return { iso, key: 'all', count, level: 4, label, tip: label, granularity: 'all' };
  }

  /** Sale del modo Todo y vuelve a dibujar los recuadros sueltos. */
  function leaveAll() {
    if (!allMode) return false;
    allMode = false;
    selection = null;
    render();
    return true;
  }

  const EDGE = {
    top: 'inset 0 2px 0 0 var(--accent)', bottom: 'inset 0 -2px 0 0 var(--accent)',
    left: 'inset 2px 0 0 0 var(--accent)', right: 'inset -2px 0 0 0 var(--accent)',
  };
  // Week and month blocks are many cells: ring the outer edges of the block, not each cell.
  function paintBlock(el, on) {
    const box = el.dataset.shadow || '';
    // Todo es un bloque sólido: sin contorno (cortaría los huecos que rellena), lo resalta el resto atenuado.
    if (!on || el.dataset.mode === 'day' || el.dataset.mode === 'all') { el.style.boxShadow = box; return; }
    const edges = (el.dataset.edges || '').split(' ').filter(Boolean).map((side) => EDGE[side]);
    el.style.boxShadow = [box, ...edges].filter(Boolean).join(', ');
  }

  function select(next, from = 'user') {
    selection = next;
    for (const el of weeksEl.querySelectorAll('button.day')) {
      const on = Boolean(selection && selection.key === el.dataset.key);
      el.classList.toggle('is-selected', on);
      el.setAttribute('aria-pressed', String(on));
      paintBlock(el, on);
    }
    weeksEl.classList.toggle('has-selection', Boolean(selection));
    part('selection').hidden = !selection;
    if (selection) {
      const label = document.createElement('b');
      label.textContent = selection.label;
      part('selectionText').replaceChildren(label, ` · ${countText(selection.count)}`);
    }
    onSelect(range(), from);
  }

  function showTip(x, y, text) {
    if (tooltip.textContent !== text) tooltip.textContent = text;
    const edge = tooltip.offsetWidth / 2 + 8;
    const below = y < tooltip.offsetHeight + 8;
    tooltip.style.left = Math.max(edge, Math.min(window.innerWidth - edge, x)) + 'px';
    tooltip.style.top = (below ? y + 16 : y - 8) + 'px';
    tooltip.classList.toggle('below', below);
    tooltip.classList.add('visible');
  }
  const hideTip = () => tooltip.classList.remove('visible');

  function setTabStop(cell) {
    if (!cell) return;
    if (tabStop && tabStop !== cell) tabStop.tabIndex = -1;
    tabStop = cell;
    tabStop.tabIndex = 0;
  }
  weeksEl.addEventListener('focusin', (event) => {
    if (event.target.matches('button.day')) setTabStop(event.target);
  });
  weeksEl.addEventListener('keydown', (event) => {
    if (!event.target.matches('button.day')) return;
    if (event.key === 'Escape' && selection) {
      if (!leaveAll()) select(null);
      event.preventDefault();
      return;
    }
    const offset = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key];
    if (!offset && !['Home', 'End'].includes(event.key)) return;
    const cells = [...weeksEl.querySelectorAll('button.day')];
    const target = event.key === 'Home' ? cells[0] : event.key === 'End' ? cells.at(-1)
      : cells[cells.indexOf(event.target) + offset];
    event.preventDefault();
    target?.focus();
  });

  function render() {
    hideTip();
    if (system !== calSystem()) {
      // Another calendar: its years and blocks are others, so nothing stays selected.
      system = calSystem();
      selection = null;
      allMode = false;
      replaceDays(shownDays);
    }
    const focusedDate = weeksEl.contains(document.activeElement) ? document.activeElement.dataset.date : null;
    const c = copy();
    part('title').textContent = titleText();
    part('hint').textContent = hintText ? hintText() : '';
    for (const key of ['clear', 'less', 'more']) part(key).textContent = c[key];
    for (const option of granularityEl.options) option.textContent = c[option.value];
    granularityEl.setAttribute('aria-label', c.groupBy);
    yearEl.setAttribute('aria-label', c.year);
    part('yearPrev').title = c.prevYear;
    part('yearNext').title = c.nextYear;

    const index = years.findIndex((y) => y.start === yearEl.value);
    const { start, end } = years[index];
    const granularity = allMode ? 'day' : granularityEl.value;
    const offset = weekOffset(start, system);
    const firstDay = system === 'gregorian' ? 1 : SYSTEMS[system].weekStart;
    const cells = Array(offset).fill(null);
    for (let iso = start; iso <= end; iso = addDays(iso, 1)) cells.push(iso);
    while (cells.length % 7) cells.push(null);
    const weekCount = cells.length / 7;
    weeksEl.replaceChildren();
    monthsEl.replaceChildren();
    weeksEl.setAttribute('aria-label', `${titleText()} ${yearLabel(start)}`);
    weeksEl.style.gridTemplateColumns = monthsEl.style.gridTemplateColumns = `repeat(${weekCount}, 12px)`;
    weeksEl.style.gridTemplateRows = 'repeat(7, 12px)';
    weeksEl.classList.toggle('mode-week', granularity === 'week');
    weeksEl.classList.toggle('mode-month', granularity === 'month');
    weeksEl.classList.toggle('mode-all', allMode);
    monthsEl.style.columnGap = granularity === 'month' ? '2px' : '3px';
    const labels = part('weekdayLabels');
    labels.classList.toggle('compact', granularity === 'week');
    labels.classList.toggle('compact-month', granularity === 'month');
    const weekday = fmt({ weekday: 'short' });
    labels.replaceChildren(document.createElement('span'), ...Array.from({ length: 7 }, (_, i) => {
      const label = document.createElement('span');
      // Label Monday, Wednesday and Friday.
      const dow = (firstDay + i) % 7;
      if ([1, 3, 5].includes(dow)) label.textContent = weekday.format(calDate(addDays('2026-11-01', dow)));
      return label;
    }));

    const dayOffset = (iso) => offset + Math.round((calDate(iso) - calDate(start)) / 86400000);
    const monthKeys = cells.map((iso) => iso && monthKey(iso, system));
    const span = allMode ? allSpan() : null;
    const inAll = (iso) => Boolean(span && iso && iso >= span.from && iso <= span.to);
    const allSel = allMode ? allSelection(start) : null;
    const allTip = allSel ? `${allSel.label} · ${countText(allSel.count)}` : '';
    const keyOf = cells.map((iso) => (!iso ? null : inAll(iso) ? 'all' : period(iso, granularity).key));
    cells.forEach((iso, i) => {
      if (!iso) {
        const blank = document.createElement('span');
        blank.className = 'day is-empty-cell';
        weeksEl.append(blank);
        return;
      }
      const p = period(iso, granularity);
      const el = document.createElement('button');
      el.type = 'button';
      el.tabIndex = -1;
      el.className = 'day';
      const solid = inAll(iso);
      // Todo es un único bloque: un solo nivel (el más alto, como cualquier bloque único) y el mismo tono en todas sus celdas.
      el.dataset.level = String(solid ? 4 : p.level);
      el.dataset.key = solid ? 'all' : p.key;
      el.dataset.date = iso;
      el.dataset.mode = solid ? 'all' : granularity;
      // Block limits: which sides of this cell border a different day, week or month.
      const edges = [];
      if (i % 7 === 0 || keyOf[i - 1] !== keyOf[i]) edges.push('top');
      if (i % 7 === 6 || keyOf[i + 1] !== keyOf[i]) edges.push('bottom');
      if (i < 7 || keyOf[i - 7] !== keyOf[i]) edges.push('left');
      if (keyOf[i + 7] !== keyOf[i]) edges.push('right');
      el.dataset.edges = edges.join(' ');
      if (solid) {
        // Solo las esquinas del contorno exterior son redondas, y los huecos entre celdas del bloque se rellenan.
        const has = (a, b) => (edges.includes(a) && edges.includes(b) ? '3px' : '0');
        el.style.borderRadius = [has('top', 'left'), has('top', 'right'), has('bottom', 'right'), has('bottom', 'left')].join(' ');
        const right = keyOf[i + 7] === 'all';
        const below = i % 7 < 6 && keyOf[i + 1] === 'all';
        const shadows = [right && '3px 0 0 0 var(--heat-4)', below && '0 3px 0 0 var(--heat-4)',
          right && below && '3px 3px 0 0 var(--heat-4)'].filter(Boolean);
        // Esquina interior del escalón: el cuadrito del hueco entre cuatro celdas cuando tres son del bloque
        // (una sombra de 3×3 px, sin invadir la cuarta). Lo dibuja la celda de arriba a la izquierda o, si esa no
        // es del bloque, la de arriba a la derecha.
        const inBlock = (j) => keyOf[j] === 'all';
        const canDown = i % 7 < 6;
        if (canDown && !(right && below) && inBlock(i + 8) && (right || below)) shadows.push('7.5px 7.5px 0 -4.5px var(--heat-4)');
        if (canDown && !inBlock(i - 7) && below && inBlock(i - 6)) shadows.push('-7.5px 7.5px 0 -4.5px var(--heat-4)');
        if (shadows.length) el.dataset.shadow = shadows.join(', ');
      }
      if (allMode && !solid) {
        // En Todo solo existe la forma: los días sueltos de fuera no se pueden señalar ni elegir.
        el.disabled = true;
        el.setAttribute('aria-hidden', 'true');
        el.style.pointerEvents = 'none';
        weeksEl.append(el);
        return;
      }
      // En Todo cada celda del bloque habla de la forma entera (un día suelto no tiene hover ni selección).
      const tip = solid ? allTip : p.tip;
      el.setAttribute('aria-label', tip);
      el.addEventListener('click', () => {
        // Pulsar la forma de Todo la quita; si no, elige o quita el bloque de ese día.
        if (solid) { leaveAll(); return; }
        select(selection?.key === p.key ? null : p);
      });
      el.addEventListener('mouseenter', (e) => showTip(e.clientX, e.clientY, tip));
      el.addEventListener('mousemove', (e) => showTip(e.clientX, e.clientY, tip));
      el.addEventListener('mouseleave', hideTip);
      el.addEventListener('focus', () => {
        const r = el.getBoundingClientRect();
        showTip(r.left + r.width / 2, r.top, tip);
      });
      el.addEventListener('blur', hideTip);
      if (granularity === 'month') {
        const right = monthKeys[i + 7] === monthKeys[i];
        const below = i % 7 < 6 && monthKeys[i + 1] === monthKeys[i];
        const color = `var(--heat-${p.level})`;
        const shadows = [right && `2px 0 0 0 ${color}`, below && `0 2px 0 0 ${color}`,
          right && below && `2px 2px 0 0 ${color}`].filter(Boolean);
        if (shadows.length) el.dataset.shadow = shadows.join(', ');
      }
      weeksEl.append(el);
    });
    const monthFmt = fmt({ month: 'short' });
    for (let iso = start; iso <= end; ) {
      const [, last] = periodRange('month', monthKey(iso, system), system);
      const label = document.createElement('span');
      label.style.gridColumn = `${Math.floor(dayOffset(iso) / 7) + 1} / ${Math.floor(dayOffset(last < end ? last : end) / 7) + 2}`;
      label.textContent = monthFmt.format(calDate(iso));
      monthsEl.append(label);
      iso = addDays(last, 1);
    }
    let total = 0;
    for (const [date, entry] of levels.day) if (date >= start && date <= end) total += entry.count;
    part('yearStat').innerHTML = yearText(total, Number(yearLabel(start)), [start, end]);
    part('yearPrev').disabled = index >= years.length - 1;
    part('yearNext').disabled = index <= 0;
    const keep = selection && selection.iso >= start && selection.iso <= end ? selection.iso : null;
    const buttons = [...weeksEl.querySelectorAll('button.day')];
    const oldFocus = buttons.find((button) => button.dataset.date === focusedDate);
    setTabStop(oldFocus || buttons.find((button) => button.dataset.date === (keep || today())) || buttons[0]);
    select(allMode ? allSelection(start) : keep ? period(keep, granularity) : null, 'render');
    oldFocus?.focus({ preventScroll: true });
    // A phone shows a third of the year: this year opens at this week, a past one at its end.
    const now = today();
    newest = now >= start && now <= end ? Math.min(1, (Math.floor(dayOffset(now) / 7) + 3) / weekCount) : 1;
    reveal();
  }

  /** Scrolls a newly shown year into place, once it has a width; the reader's own scroll stays. */
  function reveal() {
    if (!gridWrap?.clientWidth || revealed === yearEl.value) return;
    revealed = yearEl.value;
    gridWrap.scrollLeft = Math.max(0, newest * gridWrap.scrollWidth - gridWrap.clientWidth);
  }
  // A closed card or a hidden tab has no width yet.
  if (typeof ResizeObserver === 'function' && gridWrap) new ResizeObserver(reveal).observe(gridWrap);

  const step = (direction) => {
    const next = years[years.findIndex((y) => y.start === yearEl.value) + direction];
    if (next) { yearEl.value = next.start; render(); }
  };
  part('yearPrev').addEventListener('click', () => step(1));
  part('yearNext').addEventListener('click', () => step(-1));
  yearEl.addEventListener('change', render);
  granularityEl.addEventListener('change', () => { allMode = false; render(); });
  part('clear').addEventListener('click', () => {
    if (!leaveAll()) select(null);
    tabStop?.focus();
  });

  return {
    render, range,
    clear() { if (!leaveAll() && selection) select(null); },
    /** Todo el historial: la rejilla del año actual se une en una sola forma. */
    selectAll() {
      allMode = true;
      const target = today();
      const year = years.find((item) => item.start <= target && target <= item.end);
      if (year && yearEl.value !== year.start) yearEl.value = year.start;
      render();
      select(allSelection(yearEl.value), 'user');
    },
    setDays(nextDays) { replaceDays(nextDays, yearEl.value); render(); },
    /** Selects today's block at one granularity, for the page's period presets. */
    selectPeriod(granularity) {
      allMode = false;
      const target = today();
      if (granularityEl.value !== granularity) granularityEl.value = granularity;
      const year = years.find((item) => item.start <= target && target <= item.end);
      if (year && yearEl.value !== year.start) yearEl.value = year.start;
      render();
      select(period(target, granularity));
    },
  };
}
