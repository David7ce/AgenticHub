// team.js — copy for the generated Equipo page. The body is rendered at build
// time in Spanish; this script only switches the labels and wires the header.

const TEAM_COPY = {
  es: {
    kicker: 'Organización de agentes', title: 'Equipo',
    intro: 'La cola reparte tareas a ejecutores en microVM; el jefe, opcional y hoy aparcado, planifica y revisa; el dueño acepta. Datos de roles/lead, de la cola de hubctl, de logs/runs.jsonl y de las sesiones del jefe.',
    commandHint: 'abre al jefe en una pestaña de Herdr.',
    howTitle: 'Cómo funciona', howTask: 'El recorrido de una tarea',
    howTaskText: 'Se la pides al hub desde el chat o con hubctl; pasa el permiso de consent.json, un agente la hace en su propio worktree y solo tú la aceptas. La microVM es opcional en el hub; la escalera de ejecutores del organigrama sí la usa (tasks run --sandbox).',
    howTaskAlt: 'Recorrido de una tarea en AgenticHub', howPanel: 'De dónde saca los datos este panel',
    howPanelText: 'Las páginas son estáticas: muestran lo que había en la última actualización (node workspaces-panel/tool/cli.mjs refresh).',
    howPanelAlt: 'Fuentes de datos de cada pestaña del panel', howEnvironment: 'Herramientas: cuáles son obligatorias y cuáles opcionales',
    howEnvironmentAlt: 'Herramientas que rodean a AgenticHub', noDiagram: 'Falta el diagrama',
    statActive: 'En cola o en marcha', statOwner: 'Esperan al dueño', statEscalated: 'Escaladas', statRuns: 'Ejecuciones ({days} d)',
    orgTitle: 'Organigrama', periodLabel: 'Métricas de los últimos', days: 'días',
    owner: 'Dueño', ownerUse: 'Decide, amplía permisos y acepta con tasks accept --commit',
    lead: 'Jefe de proyecto', leadUse: 'Decide qué y cuándo está hecho; no edita ni acepta.', fallback: 'Plan B',
    parked: 'aparcado', leadParked: 'Aparcado desde el 7 dic: la cola funciona sin jefe. Se retoma con hubctl lead --herdr.',
    helpersTitle: 'Subagentes del jefe', workersTitle: 'Ejecutores · microVM sbx',
    ladderNote: 'Cada peldaño tiene 2 intentos; luego la tarea sube al siguiente. Tras Sonnet queda para el dueño. Un bloqueo de consentimiento no se reintenta.',
    reader: 'Resume informes y diffs', reviewer: 'Revisa tareas de riesgo', noHelpers: 'Sin subagentes definidos.',
    default: 'Por defecto · tarifa plana', mechanical: 'Trabajo mecánico', escalation: 'Escalada y riesgo',
    runs: 'Ejecuciones', outcome: 'OK · fallo · bloqueo', median: 'Mediana', tokens: 'Tokens', cost: 'Coste', listCost: 'Precio de lista',
    sessions: 'Sesiones', messages: 'Mensajes', workTokens: 'Tokens sin caché', cacheRead: 'Lectura de caché',
    noUsage: 'Sin uso en el periodo.', planNote: 'Plan Pro: tokens de sus sesiones, no dinero; cada subagente, en su tarjeta.',
    noRuns: 'Sin ejecuciones en el periodo.', otherRoles: 'Otras ejecuciones de la cola',
    queueTitle: 'Cola de tareas', tasksTotal: 'tareas', tasksError: 'No se pudo leer la cola', noTasks: 'La cola está vacía.',
    closedHidden: 'cerradas hace más de un día; el historial sigue en hub.db, en las evidencias y en el JOURNAL.',
    colTask: 'Tarea', colRepo: 'Repo', colWorker: 'Ejecutor', colState: 'Estado', colAttempts: 'Intentos', colCreated: 'Creada',
    queued: 'En cola', running: 'En marcha', review: 'En revisión', done: 'Hecha', blocked: 'Bloqueada', cancelled: 'Anulada',
    escalated: 'escalada', needsOwner: 'dueño', generated: 'Generado',
    mcpTitle: 'Servidores MCP', mcpServers: 'servidores', mcpClients: 'clientes', mcpShow: 'Ver quién tiene cada uno',
    mcpColServer: 'Servidor', mcpColType: 'Tipo', mcpLocal: 'local', mcpRemote: 'remoto', mcpOff: 'apagado', mcpNone: 'No hay servidores MCP configurados.',
    scopeUser: 'usuario', scopeProject: 'proyecto', scopePlugin: 'plugin',
    mcpNote: 'Lo que hay configurado, no si responde ahora: /mcp en Claude Code y hubctl doctor lo comprueban. Solo nombres, tipo y ámbito; nunca comandos, URL ni claves. Los conectores de claude.ai no están en ningún fichero y no salen aquí.',
  },
  en: {
    kicker: 'Agent organisation', title: 'Team',
    intro: 'The queue hands tasks to workers in microVMs; the lead, optional and parked today, plans and reviews; the owner accepts. Data from roles/lead, the hubctl queue, logs/runs.jsonl and the lead sessions.',
    commandHint: 'opens the lead in a Herdr tab.',
    howTitle: 'How it works', howTask: 'The path of a task',
    howTaskText: 'You ask the hub from the chat or with hubctl; consent.json must allow it, an agent works in its own worktree and only you accept it. The microVM is optional in the hub; the worker ladder of the org chart does use it (tasks run --sandbox).',
    howTaskAlt: 'Path of a task through AgenticHub', howPanel: 'Where this panel gets its data',
    howPanelText: 'The pages are static: they show what was there at the last update (node workspaces-panel/tool/cli.mjs refresh).',
    howPanelAlt: 'Data sources of each panel tab', howEnvironment: 'Tools: which are required and which optional',
    howEnvironmentAlt: 'Tools around AgenticHub', noDiagram: 'Missing diagram',
    statActive: 'Queued or running', statOwner: 'Waiting on the owner', statEscalated: 'Escalated', statRuns: 'Runs ({days} d)',
    orgTitle: 'Org chart', periodLabel: 'Metrics for the last', days: 'days',
    owner: 'Owner', ownerUse: 'Decides, widens permissions and accepts with tasks accept --commit',
    lead: 'Project lead', leadUse: 'Decides what and when it is done; never edits or accepts.', fallback: 'Plan B',
    parked: 'parked', leadParked: 'Parked since 7 Dec: the queue runs without a lead. Resume with hubctl lead --herdr.',
    helpersTitle: 'Lead subagents', workersTitle: 'Workers · sbx microVM',
    ladderNote: 'Each rung gets 2 attempts, then the task moves up. After Sonnet it goes to the owner. A consent block is never retried.',
    reader: 'Summarises reports and diffs', reviewer: 'Reviews risky tasks', noHelpers: 'No subagents defined.',
    default: 'Default · flat rate', mechanical: 'Mechanical work', escalation: 'Escalation and risk',
    runs: 'Runs', outcome: 'OK · failed · blocked', median: 'Median', tokens: 'Tokens', cost: 'Cost', listCost: 'List price',
    sessions: 'Sessions', messages: 'Messages', workTokens: 'Tokens without cache', cacheRead: 'Cache reads',
    noUsage: 'No use in the period.', planNote: 'Pro plan: tokens of its sessions, not money; each subagent on its own card.',
    noRuns: 'No runs in the period.', otherRoles: 'Other queue runs',
    queueTitle: 'Task queue', tasksTotal: 'tasks', tasksError: 'Could not read the queue', noTasks: 'The queue is empty.',
    closedHidden: 'closed more than a day ago; the history stays in hub.db, the evidence files and the JOURNAL.',
    colTask: 'Task', colRepo: 'Repo', colWorker: 'Worker', colState: 'State', colAttempts: 'Attempts', colCreated: 'Created',
    queued: 'Queued', running: 'Running', review: 'In review', done: 'Done', blocked: 'Blocked', cancelled: 'Cancelled',
    escalated: 'escalated', needsOwner: 'owner', generated: 'Generated',
    mcpTitle: 'MCP servers', mcpServers: 'servers', mcpClients: 'clients', mcpShow: 'See who has each one',
    mcpColServer: 'Server', mcpColType: 'Type', mcpLocal: 'local', mcpRemote: 'remote', mcpOff: 'off', mcpNone: 'No MCP servers configured.',
    scopeUser: 'user', scopeProject: 'project', scopePlugin: 'plugin',
    mcpNote: 'What is configured, not whether it answers right now: /mcp in Claude Code and hubctl doctor check that. Only names, type and scope; never commands, URLs or keys. claude.ai connectors live in no file and are not listed here.',
  },
};

(() => {
  const copy = () => TEAM_COPY[shellLang()];
  function paintCopy() {
    const c = copy();
    document.querySelectorAll('[data-k]').forEach((el) => {
      const text = c[el.dataset.k];
      if (text != null) el.textContent = text.replace('{days}', TEAM_META.days);
    });
    document.querySelectorAll('[data-alt]').forEach((el) => { el.alt = c[el.dataset.alt]; });
  }
  initShell({
    tab: 'team',
    stamp: () => `${copy().generated}: ${TEAM_META.generatedAt || '—'}`,
    onLang: paintCopy,
  });
  paintCopy();
})();
