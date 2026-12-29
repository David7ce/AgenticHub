// agenda.js — day, week and month views, the selected day and the next dates.
// AGENDA is page data; eventsOn comes from expand.js.
(() => {
  const COPY = {
    es: {
      locale: 'es-ES', today: 'Hoy', upcoming: 'Próximas fechas', free: 'Nada pendiente.', routine: 'Horario habitual', holidayList: 'Festivos', allDay: 'Todo el día',
      prev: 'Anterior', next: 'Siguiente', generated: 'Generado', day: 'Día', week: 'Semana', month: 'Mes', year: 'Año', views: 'Vista',
      none: 'No hay working/horario.ics en este equipo.',
      sourceNote: 'Edita working/horario.ics y ejecuta refresh. El mismo fichero se importa en el calendario del móvil.',
      laboral: 'Laboral', empleo: 'Empleo', personal: 'Trabajo personal', organizacion: 'Organización', ocio: 'Ocio', festivo: 'Festivo', vacaciones: 'Vacaciones', otros: 'Festivo en otro sitio',
      places: 'Festivos de otros sitios', country: 'País', region: 'Región', national: 'Solo nacionales', add: 'Añadir', remove: 'Quitar',
      offline: 'No se pudo consultar date.nager.at.', sky: { spring: 'Equinoccio de primavera', summer: 'Solsticio de verano', autumn: 'Equinoccio de otoño', winter: 'Solsticio de invierno', forward: 'Cambio de hora: se adelanta 1 h', back: 'Cambio de hora: se atrasa 1 h', new: 'Luna nueva', first: 'Cuarto creciente', full: 'Luna llena', last: 'Cuarto menguante' },
    },
    en: {
      locale: 'en-GB', today: 'Today', upcoming: 'Upcoming dates', free: 'Nothing pending.', routine: 'Usual schedule', holidayList: 'Holidays', allDay: 'All day',
      prev: 'Previous', next: 'Next', generated: 'Generated', day: 'Day', week: 'Week', month: 'Month', year: 'Year', views: 'View',
      none: 'There is no working/horario.ics on this machine.',
      sourceNote: 'Edit working/horario.ics and run refresh. A phone calendar imports the same file.',
      laboral: 'Work', empleo: 'Job search', personal: 'Personal projects', organizacion: 'Organisation', ocio: 'Leisure', festivo: 'Holiday', vacaciones: 'Time off', otros: 'Holiday elsewhere',
      places: 'Holidays elsewhere', country: 'Country', region: 'Region', national: 'National only', add: 'Add', remove: 'Remove',
      offline: 'Could not reach date.nager.at.', sky: { spring: 'Spring equinox', summer: 'Summer solstice', autumn: 'Autumn equinox', winter: 'Winter solstice', forward: 'Clocks go forward 1 h', back: 'Clocks go back 1 h', new: 'New moon', first: 'First quarter', full: 'Full moon', last: 'Last quarter' },
    },
    pt: {
      locale: 'pt-PT', today: 'Hoje', upcoming: 'Próximas datas', free: 'Nada pendente.', routine: 'Horário habitual', holidayList: 'Feriados', allDay: 'Todo o dia',
      prev: 'Anterior', next: 'Seguinte', generated: 'Gerado', day: 'Dia', week: 'Semana', month: 'Mês', year: 'Ano', views: 'Vista',
      none: 'Não há working/horario.ics neste computador.',
      sourceNote: 'Edita working/horario.ics e executa refresh. O mesmo ficheiro importa-se no calendário do telemóvel.',
      laboral: 'Trabalho', empleo: 'Emprego', personal: 'Projetos pessoais', organizacion: 'Organização', ocio: 'Lazer', festivo: 'Feriado', vacaciones: 'Férias', otros: 'Feriado noutro local',
      places: 'Feriados de outros locais', country: 'País', region: 'Região', national: 'Só nacionais', add: 'Adicionar', remove: 'Remover',
      offline: 'Não foi possível consultar date.nager.at.', sky: { spring: 'Equinócio da primavera', summer: 'Solstício de verão', autumn: 'Equinócio de outono', winter: 'Solstício de inverno', forward: 'Mudança da hora: adianta 1 h', back: 'Mudança da hora: atrasa 1 h', new: 'Lua nova', first: 'Quarto crescente', full: 'Lua cheia', last: 'Quarto minguante' },
    },
    fr: {
      locale: 'fr-FR', today: 'Aujourd’hui', upcoming: 'Prochaines dates', free: 'Rien en attente.', routine: 'Horaire habituel', holidayList: 'Jours fériés', allDay: 'Toute la journée',
      prev: 'Précédent', next: 'Suivant', generated: 'Généré', day: 'Jour', week: 'Semaine', month: 'Mois', year: 'Année', views: 'Vue',
      none: 'Il n’y a pas de working/horario.ics sur cet ordinateur.',
      sourceNote: 'Modifiez working/horario.ics et lancez refresh. Le même fichier s’importe dans l’agenda du téléphone.',
      laboral: 'Travail', empleo: 'Emploi', personal: 'Projets personnels', organizacion: 'Organisation', ocio: 'Loisirs', festivo: 'Jour férié', vacaciones: 'Congés', otros: 'Férié ailleurs',
      places: 'Jours fériés d’ailleurs', country: 'Pays', region: 'Région', national: 'Nationaux seulement', add: 'Ajouter', remove: 'Retirer',
      offline: 'Impossible de consulter date.nager.at.', sky: { spring: 'Équinoxe de printemps', summer: 'Solstice d’été', autumn: 'Équinoxe d’automne', winter: 'Solstice d’hiver', forward: 'Changement d’heure : on avance d’1 h', back: 'Changement d’heure : on recule d’1 h', new: 'Nouvelle lune', first: 'Premier quartier', full: 'Pleine lune', last: 'Dernier quartier' },
    },
  };
  const CATEGORIES = ['empleo', 'laboral', 'personal', 'organizacion', 'ocio', 'festivo', 'vacaciones', 'otros'];
  const VIEWS = ['day', 'week', 'month', 'year'];
  // A day holds what is pending on it. What repeats is the routine, listed aside, and
  // holidays and time off only mark the day: neither is something to do.
  const HOLIDAYS = ['festivo', 'vacaciones', 'otros'];
  const isHoliday = (e) => HOLIDAYS.includes(e.category);
  const isTask = (e) => !e.freq && !isHoliday(e);
  const $ = (id) => document.getElementById(id);
  const copy = () => COPY[shellLang()];
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromIso = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const addDays = (date, n) => { const d = fromIso(date); d.setDate(d.getDate() + n); return iso(d); };
  const today = iso(new Date());
  let selected = today; // every view is drawn around this day

  // ?view= wins (bookmarks), then the last one used; a narrow screen starts on the day.
  const asked = new URLSearchParams(globalThis.location?.search ?? '').get('view')
    ?? readStored('calendarView') ?? (matchMedia('(max-width: 599px)').matches ? 'day' : 'month');
  let view = VIEWS.includes(asked) ? asked : 'month';
  let system = shellSystem();
  const other = () => system !== 'gregorian';

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  // `format` writes a date in the chosen calendar, `gregorian` always in the Gregorian one.
  const write = (ca, date, options) => new Intl.DateTimeFormat(`${copy().locale}-u-ca-${ca}`, options).format(fromIso(date));
  const format = (date, options) => write(SYSTEMS[system].ca, date, options);
  const gregorian = (date, options) => write('gregory', date, options);
  const timeRange = (e) => (e.start ? `${e.start}–${e.end}` : copy().allDay);
  // Marks of the sky and the clock. The lit part of a Moon is as seen from the north.
  const MOON_LIT = { new: '', first: 'M8 2a6 6 0 0 1 0 12z', full: 'M8 2a6 6 0 0 1 0 12a6 6 0 0 1 0-12z', last: 'M8 2a6 6 0 0 0 0 12z' };
  const SOLSTICE = 'M8 5a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5 13 13M13 3l-1.5 1.5M4.5 11.5 3 13';
  const EQUINOX = 'M8 3a5 5 0 1 0 0 10a5 5 0 1 0 0-10zM1 8h14';
  const CLOCK = 'M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM8 5v3l2 2';
  const LINES = { spring: EQUINOX, autumn: EQUINOX, summer: SOLSTICE, winter: SOLSTICE, forward: CLOCK, back: CLOCK };

  /** What the sky and the clock do on a day, as keys of `copy().sky`. */
  function marksOn(date) {
    const start = fromIso(date);
    const end = fromIso(addDays(date, 1));
    // The browser's own time zone: a day that ends on another offset changed the clocks.
    const shift = end.getTimezoneOffset() - start.getTimezoneOffset();
    return [moonPhase(start.getTime(), end.getTime()), seasonStart(start.getTime(), end.getTime()),
      shift ? (shift < 0 ? 'forward' : 'back') : null].filter(Boolean);
  }

  function markIcon(key) {
    const part = (tag, attributes) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      return node;
    };
    const svg = part('svg', { viewBox: '0 0 16 16', class: 'ag-sky', role: 'img', 'aria-label': copy().sky[key] });
    const title = part('title', {});
    title.textContent = copy().sky[key];
    svg.append(title);
    if (key in LINES) svg.append(part('path', { d: LINES[key] }));
    else svg.append(part('circle', { cx: 8, cy: 8, r: 6 }), part('path', { class: 'lit', d: MOON_LIT[key] }));
    return svg;
  }
  /** Icon and name of each mark, for where there is room to read them. */
  const named = (date) => marksOn(date).flatMap((key, i) => [i ? ' · ' : '', markIcon(key), ` ${copy().sky[key]}`]);
  // Tints a day: holiday over time off over weekend. Another place's holiday leaves it as it is.
  function tint(node, date, events) {
    const has = (category) => events.some((e) => e.category === category);
    const kind = has('festivo') ? 'holiday' : has('vacaciones') ? 'vacation' : [0, 6].includes(fromIso(date).getDay()) ? 'weekend' : null;
    if (kind) node.classList.add(kind);
  }

  // An event is done when its title in the .ics starts with "Hecho:".
  const name = (tag, event, className = "") => el(tag, `${className}${/^Hecho:/.test(event.title) ? " ag-done" : ""}`.trim(), event.title);

  function row(event, when) {
    const item = el('li');
    const mark = isHoliday(event) ? holidayIcon(event) : el('span', `ag-dot cat-${event.category}`);
    item.append(mark, el('span', 'ag-time', when), name('span', event));
    mark.setAttribute('title', copy()[event.category] ?? '');
    return item;
  }

  const badge = (event, className = '') => {
    const node = el('span', `${className}ag-badge cat-${event.category}`);
    node.append(holidayIcon(event), event.title);
    return node;
  };

  function fill(list, events, when) {
    list.replaceChildren(...events.map((e) => row(e, when(e))));
    if (!events.length) list.append(el('li', '', copy().free));
  }

  // The .ics events plus the holidays of the chosen places, rebuilt on each paint.
  let all = AGENDA.events;
  const failed = () => { $('agPlaceError').hidden = false; };
  function gather() {
    const year = Number(selected.slice(0, 4));
    all = holidays.merge(AGENDA.events, holidays.events([year - 1, year, year + 1], paint, failed, AGENDA.home), holidayIcon.kind);
  }

  const countryName = (code) => new Intl.DisplayNames([copy().locale], { type: 'region' }).of(code) ?? code;
  const option = (value, text) => { const node = el('option', '', text); node.value = value; return node; };

  function paintPlaces() {
    $('agPlaces').replaceChildren(...holidays.places().map((p, i) => {
      const item = el('li');
      const remove = el('button', 'shell-tool', copy().remove);
      remove.type = 'button';
      remove.addEventListener('click', () => { holidays.remove(i); paint(); });
      const mark = holidayIcon({ category: 'otros', title: '', places: [p] });
      item.append(mark, el('span', 'ag-place', [countryName(p.country), p.region && holidays.regionName(p.region)].filter(Boolean).join(' · ')), remove);
      return item;
    }));
  }

  async function loadRegions() {
    const country = $('agCountry').value;
    const codes = await holidays.regions(country, Number(selected.slice(0, 4))).catch(() => (failed(), []));
    if ($('agCountry').value !== country) return; // another country was picked meanwhile
    const sorted = codes.map((c) => [c, holidays.regionName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
    $('agRegion').replaceChildren(option('', copy().national), ...sorted.map(([c, n]) => option(c, n)));
  }

  async function loadCountries() {
    if (!$('agPicker').open || $('agCountry').length) return;
    const codes = await holidays.countries().catch(() => (failed(), []));
    const sorted = codes.map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
    $('agCountry').replaceChildren(...sorted.map(([c, n]) => option(c, n)));
    if (codes.includes('ES')) $('agCountry').value = 'ES';
    if (codes.length) loadRegions();
  }

  function paintMonth() {
    const grid = $('agGrid');
    grid.replaceChildren();
    const start = monthStart(selected, system);
    const end = shiftMonth(selected, system, 1);
    const first = startOfWeek(start, system);
    for (let i = 0; i < 7; i++) grid.append(el('span', 'ag-weekday', format(addDays(first, i), { weekday: 'short' })));
    for (let i = 0; i < 42; i++) {
      const date = addDays(first, i);
      const events = eventsOn(all, date);
      const cell = el('button', 'ag-cell');
      cell.type = 'button';
      cell.classList.toggle('other', date < start || date >= end);
      tint(cell, date, events);
      cell.classList.toggle('is-today', date === today);
      cell.setAttribute('aria-pressed', String(date === selected));
      // Phones hide the names, so the cell says them to a screen reader.
      const marks = marksOn(date);
      cell.setAttribute('aria-label', [format(date, { day: 'numeric', month: 'long' }), ...marks.map((key) => copy().sky[key]), ...(other() ? [gregorian(date, { day: 'numeric', month: 'long' })] : []), ...events.filter((e) => !e.freq).map((e) => e.title)].join(', '));
      const number = el('span', 'ag-number');
      number.append(el('b', '', String(systemDay(date, system))));
      if (marks.length) {
        const box = el('span', 'ag-marks');
        box.append(...marks.map(markIcon));
        number.append(box);
      }
      if (other()) {
        // Phones show the Gregorian date only where its month changes.
        const turns = i === 0 || date.endsWith('-01');
        number.append(el('small', turns ? 'ag-greg turns' : 'ag-greg', gregorian(date, turns ? { day: 'numeric', month: 'short' } : { day: 'numeric' })));
      }
      cell.append(number);
      for (const e of events.filter(isHoliday)) cell.append(badge(e, 'ag-name '));
      for (const e of events.filter(isTask)) cell.append(name('span', e, 'ag-name'));
      const dots = el('span', 'ag-dots');
      for (const c of CATEGORIES) if (events.some((e) => !e.freq && e.category === c)) dots.append(el('span', `ag-dot cat-${c}`));
      cell.append(dots);
      cell.addEventListener('click', () => { selected = date; paint(); });
      grid.append(cell);
    }
  }

  // Small months to find dates at a glance: a holiday tints its day, a pending task rings it.
  function paintYear() {
    const [first, last] = yearRange(selected, system);
    const months = [];
    for (let start = first; start <= last; start = shiftMonth(start, system, 1)) {
      const month = el('section', 'ag-mini');
      const head = el('button', 'ag-mini-head', format(start, { month: 'long' }));
      head.type = 'button';
      const opens = start;
      head.addEventListener('click', () => { selected = opens; setView('month'); });
      const grid = el('div', 'ag-mini-grid');
      const lead = startOfWeek(start, system);
      for (let i = 0; i < 7; i++) grid.append(el('span', 'ag-weekday', format(addDays(lead, i), { weekday: 'narrow' })));
      for (let d = lead; d < start; d = addDays(d, 1)) grid.append(el('span'));
      for (let d = start; d < shiftMonth(start, system, 1); d = addDays(d, 1)) {
        const date = d;
        const events = eventsOn(all, date);
        const named = events.filter((e) => !e.freq);
        const day = el('button', 'ag-mini-day', String(systemDay(date, system)));
        day.type = 'button';
        tint(day, date, events);
        day.classList.toggle('task', events.some(isTask));
        day.classList.toggle('is-today', date === today);
        day.setAttribute('aria-pressed', String(date === selected));
        day.title = named.map((e) => e.title).join(', ');
        day.setAttribute('aria-label', [format(date, { day: 'numeric', month: 'long' }), ...named.map((e) => e.title)].join(', '));
        day.addEventListener('click', () => { selected = date; paint(); });
        grid.append(day);
      }
      month.append(head, grid);
      months.push(month);
    }
    $('agYear').replaceChildren(...months);
  }

  function paintWeek() {
    const first = startOfWeek(selected, system);
    $('agWeek').replaceChildren(...[0, 1, 2, 3, 4, 5, 6].map((i) => {
      const date = addDays(first, i);
      const events = eventsOn(all, date);
      const column = el('section', 'ag-column');
      tint(column, date, events);
      column.classList.toggle('is-today', date === today);
      const head = el('button', 'ag-column-head', format(date, { weekday: 'short', day: 'numeric' }));
      if (other()) head.append(el('small', 'ag-greg turns', gregorian(date, { day: 'numeric', month: 'short' })));
      head.type = 'button';
      for (const key of marksOn(date)) head.append(' ', markIcon(key));
      head.addEventListener('click', () => { selected = date; setView('day'); });
      column.append(head, ...events.filter(isHoliday).map((e) => badge(e)));
      for (const e of events.filter(isTask)) {
        const block = el('div', `ag-block cat-${e.category}`);
        block.append(el('span', 'ag-time', timeRange(e)), name('span', e));
        column.append(block);
      }
      return column;
    }));
  }

  function paintLists() {
    $('agDayTitle').textContent = format(selected, { weekday: 'long', day: 'numeric', month: 'long' });
    $('agDaySub').textContent = other() ? gregorian(selected, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    if (marksOn(selected).length) $('agDaySub').append(other() ? ' · ' : '', ...named(selected));
    $('agViewSky').replaceChildren(...named(selected));
    const events = eventsOn(all, selected);
    for (const id of ['agDayOff', 'agViewOff']) $(id).replaceChildren(...events.filter(isHoliday).map((e) => badge(e)));
    fill($('agDay'), events.filter(isTask), timeRange);
    $('agRoutine').replaceChildren(...events.filter((e) => e.freq).map((e) => row(e, timeRange(e))));
    $('agRoutineBox').hidden = !$('agRoutine').children.length;
    const coming = (test, count) => all.filter((e) => !e.freq && e.date >= today && test(e))
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, count);
    const when = (e) => (other()
      ? `${format(e.date, { day: 'numeric', month: 'short' })}\n${gregorian(e.date, { day: 'numeric', month: 'short' })}`
      : format(e.date, { weekday: 'short', day: 'numeric', month: 'short' }));
    fill($('agNext8'), coming((e) => isTask(e) && !/^Hecho:/.test(e.title), 8), when);
    fill($('agHolidays'), coming(isHoliday, 4), when);
  }

  function title() {
    if (view === 'day') return format(selected, { weekday: 'long', day: 'numeric', month: 'long' });
    if (view === 'month') return format(selected, { month: 'long', year: 'numeric' });
    if (view === 'year') return format(selected, { year: 'numeric' });
    const first = startOfWeek(selected, system);
    return `${format(first, { day: 'numeric', month: 'short' })} – ${format(addDays(first, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }

  /** The Gregorian span of what another calendar's title names. */
  function subtitle() {
    if (!other()) return '';
    const day = { day: 'numeric', month: 'short', year: 'numeric' };
    if (view === 'day') return gregorian(selected, day);
    const [first, last] = view === 'year' ? yearRange(selected, system)
      : view === 'week' ? [startOfWeek(selected, system), addDays(startOfWeek(selected, system), 6)]
        : [monthStart(selected, system), addDays(shiftMonth(selected, system, 1), -1)];
    return `${gregorian(first, day)} – ${gregorian(last, day)}`;
  }

  function paint() {
    system = shellSystem();
    gather();
    paintPlaces();
    document.querySelectorAll('[data-k]').forEach((node) => { node.textContent = copy()[node.dataset.k]; });
    $('agPrev').setAttribute('aria-label', copy().prev);
    $('agNext').setAttribute('aria-label', copy().next);
    $('agViews').setAttribute('aria-label', copy().views);
    for (const button of $('agViews').children) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    $('agTitle').textContent = title();
    $('agSub').textContent = subtitle();
    $('agNone').hidden = AGENDA.events.length > 0;
    const marked = CATEGORIES.filter((c) => all.some((e) => !e.freq && e.category === c));
    $('agLegend').replaceChildren(...marked.map((c) => {
      const item = el('span');
      item.append(el('span', `ag-dot cat-${c}`), el('span', '', copy()[c]));
      return item;
    }));
    $('agGrid').hidden = view !== 'month';
    $('agYear').hidden = view !== 'year';
    $('agWeek').hidden = view !== 'week';
    $('agDayView').hidden = view !== 'day';
    $('agSelected').hidden = view === 'day'; // the day view already is the selected day
    $('agViewOff').hidden = view !== 'day';
    $('agViewSky').hidden = view !== 'day';
    if (view === 'month') paintMonth();
    if (view === 'year') paintYear();
    if (view === 'week') paintWeek();
    if (view === 'day') fill($('agDayView'), eventsOn(all, selected).filter(isTask), timeRange);
    paintLists();
  }

  function setView(next) {
    view = next;
    writeStored('calendarView', view);
    paint();
  }

  function step(direction) {
    if (view === 'month') selected = shiftMonth(selected, system, direction);
    else if (view === 'year') {
      const [first, last] = yearRange(selected, system);
      selected = addDays(direction > 0 ? last : first, direction);
    }
    else selected = addDays(selected, direction * (view === 'week' ? 7 : 1));
    paint();
  }

  $('agPrev').addEventListener('click', () => step(-1));
  $('agNext').addEventListener('click', () => step(1));
  $('agToday').addEventListener('click', () => { selected = today; paint(); });
  for (const button of $('agViews').children) button.addEventListener('click', () => setView(button.dataset.view));

  $('agPicker').addEventListener('toggle', loadCountries);
  $('agCountry').addEventListener('change', loadRegions);
  $('agAdd').addEventListener('click', () => {
    if (!$('agCountry').value) return;
    $('agPlaceError').hidden = true;
    holidays.add($('agCountry').value, $('agRegion').value);
    paint();
  });

  initShell({ tab: 'calendar', stamp: () => `${copy().generated}: ${localTime(AGENDA.generatedAt)}`, onLang: paint });
  paint();
})();
