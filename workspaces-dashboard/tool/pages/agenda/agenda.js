// agenda.js — day, week and month views, the selected day and the next dates.
// AGENDA is page data; eventsOn comes from expand.js.
(() => {
  const COPY = {
    es: {
      locale: 'es-ES', today: 'Hoy', upcoming: 'Próximas fechas', free: 'Nada apuntado.', allDay: 'Todo el día',
      prev: 'Anterior', next: 'Siguiente', generated: 'Generado', day: 'Día', week: 'Semana', month: 'Mes', views: 'Vista',
      none: 'No hay working/horario.ics en este equipo.',
      sourceNote: 'Edita working/horario.ics y ejecuta refresh. El mismo fichero se importa en el calendario del móvil.',
      laboral: 'Laboral', personal: 'Trabajo personal', organizacion: 'Organización', ocio: 'Ocio', festivo: 'Festivo', vacaciones: 'Vacaciones',
    },
    en: {
      locale: 'en-GB', today: 'Today', upcoming: 'Upcoming dates', free: 'Nothing planned.', allDay: 'All day',
      prev: 'Previous', next: 'Next', generated: 'Generated', day: 'Day', week: 'Week', month: 'Month', views: 'View',
      none: 'There is no working/horario.ics on this machine.',
      sourceNote: 'Edit working/horario.ics and run refresh. A phone calendar imports the same file.',
      laboral: 'Work', personal: 'Personal projects', organizacion: 'Organisation', ocio: 'Leisure', festivo: 'Holiday', vacaciones: 'Time off',
    },
  };
  const CATEGORIES = ['laboral', 'personal', 'organizacion', 'ocio', 'festivo', 'vacaciones'];
  const VIEWS = ['day', 'week', 'month'];
  const $ = (id) => document.getElementById(id);
  const copy = () => COPY[shellLang()];
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromIso = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const addDays = (date, n) => { const d = fromIso(date); d.setDate(d.getDate() + n); return iso(d); };
  const monday = (date) => addDays(date, -((fromIso(date).getDay() + 6) % 7));
  const today = iso(new Date());
  let selected = today; // every view is drawn around this day

  // ?view= wins (bookmarks), then the last one used; a narrow screen starts on the day.
  const asked = new URLSearchParams(globalThis.location?.search ?? '').get('view')
    ?? readStored('calendarView') ?? (matchMedia('(max-width: 599px)').matches ? 'day' : 'month');
  let view = VIEWS.includes(asked) ? asked : 'month';

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const format = (date, options) => new Intl.DateTimeFormat(copy().locale, options).format(fromIso(date));
  const timeRange = (e) => (e.start ? `${e.start}–${e.end}` : copy().allDay);
  const isOff = (events) => events.some((e) => e.category === 'festivo' || e.category === 'vacaciones');

  // An event is done when its title in the .ics starts with "Hecho:".
  const name = (tag, event, className = "") => el(tag, `${className}${/^Hecho:/.test(event.title) ? " ag-done" : ""}`.trim(), event.title);

  function row(event, when) {
    const item = el('li');
    item.append(el('span', `ag-dot cat-${event.category}`), el('span', 'ag-time', when), name('span', event));
    item.firstChild.title = copy()[event.category] ?? '';
    return item;
  }

  function fill(list, events, when) {
    list.replaceChildren(...events.map((e) => row(e, when(e))));
    if (!events.length) list.append(el('li', '', copy().free));
  }

  function paintMonth() {
    const grid = $('agGrid');
    grid.replaceChildren();
    // 2024-01-01 was a Monday.
    for (let i = 0; i < 7; i++) grid.append(el('span', 'ag-weekday', format(addDays('2024-01-01', i), { weekday: 'short' })));
    const month = selected.slice(0, 7);
    const first = monday(`${month}-01`);
    for (let i = 0; i < 42; i++) {
      const date = addDays(first, i);
      const events = eventsOn(AGENDA.events, date);
      const cell = el('button', 'ag-cell');
      cell.type = 'button';
      cell.classList.toggle('other', !date.startsWith(month));
      cell.classList.toggle('holiday', isOff(events));
      cell.classList.toggle('is-today', date === today);
      cell.setAttribute('aria-pressed', String(date === selected));
      // Phones hide the names, so the cell says them to a screen reader.
      cell.setAttribute('aria-label', [format(date, { day: 'numeric', month: 'long' }), ...events.filter((e) => !e.start).map((e) => e.title)].join(', '));
      cell.append(el('b', '', String(Number(date.slice(8)))));
      for (const e of events.filter((x) => !x.start)) cell.append(name('span', e, 'ag-name'));
      const dots = el('span', 'ag-dots');
      for (const c of CATEGORIES) if (events.some((e) => e.category === c)) dots.append(el('span', `ag-dot cat-${c}`));
      cell.append(dots);
      cell.addEventListener('click', () => { selected = date; paint(); });
      grid.append(cell);
    }
  }

  function paintWeek() {
    const first = monday(selected);
    $('agWeek').replaceChildren(...[0, 1, 2, 3, 4, 5, 6].map((i) => {
      const date = addDays(first, i);
      const events = eventsOn(AGENDA.events, date);
      const column = el('section', 'ag-column');
      column.classList.toggle('holiday', isOff(events));
      column.classList.toggle('is-today', date === today);
      const head = el('button', 'ag-column-head', format(date, { weekday: 'short', day: 'numeric' }));
      head.type = 'button';
      head.addEventListener('click', () => { selected = date; setView('day'); });
      column.append(head);
      for (const e of events) {
        const block = el('div', `ag-block cat-${e.category}`);
        block.append(el('span', 'ag-time', timeRange(e)), name('span', e));
        column.append(block);
      }
      return column;
    }));
  }

  function paintLists() {
    $('agDayTitle').textContent = format(selected, { weekday: 'long', day: 'numeric', month: 'long' });
    fill($('agDay'), eventsOn(AGENDA.events, selected), timeRange);
    const next = AGENDA.events.filter((e) => !e.start && !e.freq && e.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
    fill($('agNext8'), next, (e) => format(e.date, { weekday: 'short', day: 'numeric', month: 'short' }));
  }

  function title() {
    if (view === 'day') return format(selected, { weekday: 'long', day: 'numeric', month: 'long' });
    if (view === 'month') return format(selected, { month: 'long', year: 'numeric' });
    const first = monday(selected);
    return `${format(first, { day: 'numeric', month: 'short' })} – ${format(addDays(first, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }

  function paint() {
    document.querySelectorAll('[data-k]').forEach((node) => { node.textContent = copy()[node.dataset.k]; });
    $('agPrev').setAttribute('aria-label', copy().prev);
    $('agNext').setAttribute('aria-label', copy().next);
    $('agViews').setAttribute('aria-label', copy().views);
    for (const button of $('agViews').children) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    $('agTitle').textContent = title();
    $('agNone').hidden = AGENDA.events.length > 0;
    $('agLegend').replaceChildren(...CATEGORIES.map((c) => {
      const item = el('span');
      item.append(el('span', `ag-dot cat-${c}`), el('span', '', copy()[c]));
      return item;
    }));
    $('agGrid').hidden = view !== 'month';
    $('agWeek').hidden = view !== 'week';
    $('agDayView').hidden = view !== 'day';
    $('agSelected').hidden = view === 'day'; // the day view already is the selected day
    if (view === 'month') paintMonth();
    if (view === 'week') paintWeek();
    if (view === 'day') fill($('agDayView'), eventsOn(AGENDA.events, selected), timeRange);
    paintLists();
  }

  function setView(next) {
    view = next;
    writeStored('calendarView', view);
    paint();
  }

  function step(direction) {
    if (view === 'month') {
      const d = fromIso(`${selected.slice(0, 7)}-01`); // from the 31st, adding a month would skip one
      d.setMonth(d.getMonth() + direction);
      selected = iso(d);
    } else selected = addDays(selected, direction * (view === 'week' ? 7 : 1));
    paint();
  }

  $('agPrev').addEventListener('click', () => step(-1));
  $('agNext').addEventListener('click', () => step(1));
  $('agToday').addEventListener('click', () => { selected = today; paint(); });
  for (const button of $('agViews').children) button.addEventListener('click', () => setView(button.dataset.view));

  initShell({ tab: 'calendar', stamp: () => `${copy().generated}: ${localTime(AGENDA.generatedAt)}`, onLang: paint });
  paint();
})();
