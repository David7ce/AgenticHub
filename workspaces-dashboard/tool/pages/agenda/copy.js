// copy.js — every text of the Calendar tab, in each language.
const AGENDA_COPY = {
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
