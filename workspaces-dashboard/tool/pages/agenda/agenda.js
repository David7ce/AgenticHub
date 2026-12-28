// agenda.js — day, week and month views, the selected day and the next dates.
// AGENDA is page data; eventsOn comes from expand.js.
(() => {
  const COPY = {
    es: {
      locale: 'es-ES', today: 'Hoy', upcoming: 'Próximas fechas', free: 'Nada apuntado.', allDay: 'Todo el día',
      prev: 'Anterior', next: 'Siguiente', generated: 'Generado', day: 'Día', week: 'Semana', month: 'Mes', views: 'Vista',
      none: 'No hay working/horario.ics en este equipo.',
      sourceNote: 'Edita working/horario.ics y ejecuta refresh. El mismo fichero se importa en el calendario del móvil.',
      laboral: 'Laboral', personal: 'Trabajo personal', organizacion: 'Organización', ocio: 'Ocio', festivo: 'Festivo', vacaciones: 'Vacaciones', otros: 'Festivo en otro sitio',
      places: 'Festivos de otros sitios', country: 'País', region: 'Región', national: 'Solo nacionales', add: 'Añadir', remove: 'Quitar',
      offline: 'No se pudo consultar date.nager.at.',
    },
    en: {
      locale: 'en-GB', today: 'Today', upcoming: 'Upcoming dates', free: 'Nothing planned.', allDay: 'All day',
      prev: 'Previous', next: 'Next', generated: 'Generated', day: 'Day', week: 'Week', month: 'Month', views: 'View',
      none: 'There is no working/horario.ics on this machine.',
      sourceNote: 'Edit working/horario.ics and run refresh. A phone calendar imports the same file.',
      laboral: 'Work', personal: 'Personal projects', organizacion: 'Organisation', ocio: 'Leisure', festivo: 'Holiday', vacaciones: 'Time off', otros: 'Holiday elsewhere',
      places: 'Holidays elsewhere', country: 'Country', region: 'Region', national: 'National only', add: 'Add', remove: 'Remove',
      offline: 'Could not reach date.nager.at.',
    },
    pt: {
      locale: 'pt-PT', today: 'Hoje', upcoming: 'Próximas datas', free: 'Nada marcado.', allDay: 'Todo o dia',
      prev: 'Anterior', next: 'Seguinte', generated: 'Gerado', day: 'Dia', week: 'Semana', month: 'Mês', views: 'Vista',
      none: 'Não há working/horario.ics neste computador.',
      sourceNote: 'Edita working/horario.ics e executa refresh. O mesmo ficheiro importa-se no calendário do telemóvel.',
      laboral: 'Trabalho', personal: 'Projetos pessoais', organizacion: 'Organização', ocio: 'Lazer', festivo: 'Feriado', vacaciones: 'Férias', otros: 'Feriado noutro local',
      places: 'Feriados de outros locais', country: 'País', region: 'Região', national: 'Só nacionais', add: 'Adicionar', remove: 'Remover',
      offline: 'Não foi possível consultar date.nager.at.',
    },
    fr: {
      locale: 'fr-FR', today: 'Aujourd’hui', upcoming: 'Prochaines dates', free: 'Rien de prévu.', allDay: 'Toute la journée',
      prev: 'Précédent', next: 'Suivant', generated: 'Généré', day: 'Jour', week: 'Semaine', month: 'Mois', views: 'Vue',
      none: 'Il n’y a pas de working/horario.ics sur cet ordinateur.',
      sourceNote: 'Modifiez working/horario.ics et lancez refresh. Le même fichier s’importe dans l’agenda du téléphone.',
      laboral: 'Travail', personal: 'Projets personnels', organizacion: 'Organisation', ocio: 'Loisirs', festivo: 'Jour férié', vacaciones: 'Congés', otros: 'Férié ailleurs',
      places: 'Jours fériés d’ailleurs', country: 'Pays', region: 'Région', national: 'Nationaux seulement', add: 'Ajouter', remove: 'Retirer',
      offline: 'Impossible de consulter date.nager.at.',
    },
  };
  const CATEGORIES = ['laboral', 'personal', 'organizacion', 'ocio', 'festivo', 'vacaciones', 'otros'];
  const VIEWS = ['day', 'week', 'month'];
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

  // The .ics events plus the holidays of the chosen places, rebuilt on each paint.
  let all = AGENDA.events;
  const failed = () => { $('agPlaceError').hidden = false; };
  function gather() {
    const year = Number(selected.slice(0, 4));
    all = AGENDA.events.concat(holidays.events([year - 1, year, year + 1], paint, failed));
  }

  const countryName = (code) => new Intl.DisplayNames([copy().locale], { type: 'region' }).of(code) ?? code;
  const option = (value, text) => { const node = el('option', '', text); node.value = value; return node; };

  function paintPlaces() {
    $('agPlaces').replaceChildren(...holidays.places().map((p, i) => {
      const item = el('li');
      const remove = el('button', 'shell-tool', copy().remove);
      remove.type = 'button';
      remove.addEventListener('click', () => { holidays.remove(i); paint(); });
      item.append(el('span', 'ag-dot cat-otros'), el('span', 'ag-place', [countryName(p.country), p.region && holidays.regionName(p.region)].filter(Boolean).join(' · ')), remove);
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
      cell.classList.toggle('holiday', isOff(events));
      cell.classList.toggle('is-today', date === today);
      cell.setAttribute('aria-pressed', String(date === selected));
      // Phones hide the names, so the cell says them to a screen reader.
      cell.setAttribute('aria-label', [format(date, { day: 'numeric', month: 'long' }), ...(other() ? [gregorian(date, { day: 'numeric', month: 'long' })] : []), ...events.filter((e) => !e.start).map((e) => e.title)].join(', '));
      const number = el('span', 'ag-number');
      number.append(el('b', '', String(systemDay(date, system))));
      if (other()) {
        // Phones show the Gregorian date only where its month changes.
        const turns = i === 0 || date.endsWith('-01');
        number.append(el('small', turns ? 'ag-greg turns' : 'ag-greg', gregorian(date, turns ? { day: 'numeric', month: 'short' } : { day: 'numeric' })));
      }
      cell.append(number);
      for (const e of events.filter((x) => !x.start)) cell.append(name('span', e, 'ag-name'));
      const dots = el('span', 'ag-dots');
      for (const c of CATEGORIES) if (events.some((e) => e.category === c)) dots.append(el('span', `ag-dot cat-${c}`));
      cell.append(dots);
      cell.addEventListener('click', () => { selected = date; paint(); });
      grid.append(cell);
    }
  }

  function paintWeek() {
    const first = startOfWeek(selected, system);
    $('agWeek').replaceChildren(...[0, 1, 2, 3, 4, 5, 6].map((i) => {
      const date = addDays(first, i);
      const events = eventsOn(all, date);
      const column = el('section', 'ag-column');
      column.classList.toggle('holiday', isOff(events));
      column.classList.toggle('is-today', date === today);
      const head = el('button', 'ag-column-head', format(date, { weekday: 'short', day: 'numeric' }));
      if (other()) head.append(el('small', 'ag-greg turns', gregorian(date, { day: 'numeric', month: 'short' })));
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
    $('agDaySub').textContent = other() ? gregorian(selected, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    fill($('agDay'), eventsOn(all, selected), timeRange);
    const next = AGENDA.events.filter((e) => !e.start && !e.freq && e.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
    fill($('agNext8'), next, (e) => (other()
      ? `${format(e.date, { day: 'numeric', month: 'short' })}\n${gregorian(e.date, { day: 'numeric', month: 'short' })}`
      : format(e.date, { weekday: 'short', day: 'numeric', month: 'short' })));
  }

  function title() {
    if (view === 'day') return format(selected, { weekday: 'long', day: 'numeric', month: 'long' });
    if (view === 'month') return format(selected, { month: 'long', year: 'numeric' });
    const first = startOfWeek(selected, system);
    return `${format(first, { day: 'numeric', month: 'short' })} – ${format(addDays(first, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }

  /** The Gregorian span of what another calendar's title names. */
  function subtitle() {
    if (!other()) return '';
    const day = { day: 'numeric', month: 'short', year: 'numeric' };
    if (view === 'day') return gregorian(selected, day);
    const first = view === 'week' ? startOfWeek(selected, system) : monthStart(selected, system);
    const last = view === 'week' ? addDays(first, 6) : addDays(shiftMonth(selected, system, 1), -1);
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
    if (view === 'day') fill($('agDayView'), eventsOn(all, selected), timeRange);
    paintLists();
  }

  function setView(next) {
    view = next;
    writeStored('calendarView', view);
    paint();
  }

  function step(direction) {
    if (view === 'month') selected = shiftMonth(selected, system, direction);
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
