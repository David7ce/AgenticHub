// agenda.js — month grid, the selected day and the next dates. AGENDA is page data;
// eventsOn comes from expand.js.
(() => {
  const COPY = {
    es: {
      locale: 'es-ES', today: 'Hoy', upcoming: 'Próximas fechas', free: 'Nada apuntado.', allDay: 'Todo el día',
      prev: 'Mes anterior', next: 'Mes siguiente', generated: 'Generado',
      none: 'No hay working/horario.ics en este equipo.',
      sourceNote: 'Edita working/horario.ics y ejecuta refresh. El mismo fichero se importa en el calendario del móvil.',
      laboral: 'Laboral', personal: 'Trabajo personal', organizacion: 'Organización', ocio: 'Ocio', festivo: 'Festivo', vacaciones: 'Vacaciones',
    },
    en: {
      locale: 'en-GB', today: 'Today', upcoming: 'Upcoming dates', free: 'Nothing planned.', allDay: 'All day',
      prev: 'Previous month', next: 'Next month', generated: 'Generated',
      none: 'There is no working/horario.ics on this machine.',
      sourceNote: 'Edit working/horario.ics and run refresh. A phone calendar imports the same file.',
      laboral: 'Work', personal: 'Personal projects', organizacion: 'Organisation', ocio: 'Leisure', festivo: 'Holiday', vacaciones: 'Time off',
    },
  };
  const CATEGORIES = ['laboral', 'personal', 'organizacion', 'ocio', 'festivo', 'vacaciones'];
  const $ = (id) => document.getElementById(id);
  const copy = () => COPY[shellLang()];
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromIso = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const today = iso(new Date());
  let selected = today;
  let month = fromIso(today);
  month.setDate(1);

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const format = (date, options) => new Intl.DateTimeFormat(copy().locale, options).format(date);

  function row(event, when) {
    const item = el('li');
    item.append(el('span', `ag-dot cat-${event.category}`), el('span', 'ag-time', when), el('span', '', event.title));
    item.firstChild.title = copy()[event.category] ?? '';
    return item;
  }

  function paintGrid() {
    const grid = $('agGrid');
    grid.replaceChildren();
    // 2024-01-01 was a Monday.
    for (let i = 0; i < 7; i++) grid.append(el('span', 'ag-weekday', format(new Date(2024, 0, 1 + i), { weekday: 'short' })));
    const day = new Date(month);
    day.setDate(1 - ((month.getDay() + 6) % 7));
    for (let i = 0; i < 42; i++, day.setDate(day.getDate() + 1)) {
      const date = iso(day);
      const events = eventsOn(AGENDA.events, date);
      const cell = el('button', 'ag-cell');
      cell.type = 'button';
      cell.classList.toggle('other', day.getMonth() !== month.getMonth());
      cell.classList.toggle('holiday', events.some((e) => e.category === 'festivo' || e.category === 'vacaciones'));
      cell.classList.toggle('is-today', date === today);
      cell.setAttribute('aria-pressed', String(date === selected));
      cell.append(el('b', '', String(day.getDate())));
      for (const e of events.filter((x) => !x.start)) cell.append(el('span', 'ag-name', e.title));
      const dots = el('span', 'ag-dots');
      for (const c of CATEGORIES) if (events.some((e) => e.start && e.category === c)) dots.append(el('span', `ag-dot cat-${c}`));
      cell.append(dots);
      cell.addEventListener('click', () => { selected = date; paint(); });
      grid.append(cell);
    }
  }

  function paintLists() {
    $('agDayTitle').textContent = format(fromIso(selected), { weekday: 'long', day: 'numeric', month: 'long' });
    const events = eventsOn(AGENDA.events, selected);
    $('agDay').replaceChildren(...events.map((e) => row(e, e.start ? `${e.start}–${e.end}` : copy().allDay)));
    if (!events.length) $('agDay').append(el('li', '', copy().free));
    const next = AGENDA.events.filter((e) => !e.start && !e.freq && e.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
    $('agNext8').replaceChildren(...next.map((e) => row(e, format(fromIso(e.date), { weekday: 'short', day: 'numeric', month: 'short' }))));
    if (!next.length) $('agNext8').append(el('li', '', copy().free));
  }

  function paint() {
    document.querySelectorAll('[data-k]').forEach((node) => { node.textContent = copy()[node.dataset.k]; });
    $('agPrev').setAttribute('aria-label', copy().prev);
    $('agNext').setAttribute('aria-label', copy().next);
    $('agMonth').textContent = format(month, { month: 'long', year: 'numeric' });
    $('agNone').hidden = AGENDA.events.length > 0;
    $('agLegend').replaceChildren(...CATEGORIES.map((c) => {
      const item = el('span');
      item.append(el('span', `ag-dot cat-${c}`), el('span', '', copy()[c]));
      return item;
    }));
    paintGrid();
    paintLists();
  }

  $('agPrev').addEventListener('click', () => { month.setMonth(month.getMonth() - 1); paint(); });
  $('agNext').addEventListener('click', () => { month.setMonth(month.getMonth() + 1); paint(); });
  $('agToday').addEventListener('click', () => { selected = today; month = fromIso(today); month.setDate(1); paint(); });

  initShell({ tab: 'calendar', stamp: () => `${copy().generated}: ${localTime(AGENDA.generatedAt)}`, onLang: paint });
  paint();
})();
