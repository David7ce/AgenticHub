// home.js — the Inicio page: copy in both languages and the numbers from HOME, recounted
// for the filters. The quota rules come from usage/rules.js, the same the IA page uses.

const HOME_COPY = {
  es: {
    repos: 'Repositorios', dirty: 'con cambios sin commit', ahead: 'con commits por subir', noRemote: 'sin remoto',
    clean: 'Nada pendiente', ia: 'Uso de IA', roadmap: 'Roadmap', handoff: 'Handoff', journal: 'Journal', markdown: 'Markdown', owner: 'espera al dueño', blocked: 'bloqueado(s)', noRoadmap: 'Sin proyectos abiertos',
    refresh: 'Actualizar:', copy: 'Copiar', copied: 'Copiado', copyFailed: 'No se pudo copiar',
    refreshNote: 'desde AgenticHub; la tarea Workspaces-Refresh lo hace cada hora.',
    iaNote: 'Barra: cuota de toda la cuenta, sin filtrar. Marca vertical: parte del periodo ya pasada. Rayado: estimación. Los tokens siguen los filtros.',
    noData: 'Sin datos de IA', week: 'Semanal', month: 'Mensual', tokens: '{week} en 7 días · {total} en total',
    resets: 'se reinicia {date}', expired: 'ya se reinició', old: 'lectura antigua', missing: 'sin lectura',
    estimate_old: 'estimado: la lectura de cuenta es antigua',
    record: 'estimado con tu récord', reference: 'estimado con tu referencia', go: 'estimado, últimos 30 días a precio base',
    free: 'Sin cuota', stale: 'más de 6 h de antigüedad: actualiza', built: 'Generado',
    agents: { claude: 'Claude', opencode: 'OpenCode', codex: 'ChatGPT / Codex', zen: 'OpenCode Zen' },
  },
  en: {
    repos: 'Repositories', dirty: 'with uncommitted changes', ahead: 'with commits to push', noRemote: 'without a remote',
    clean: 'Nothing pending', ia: 'AI Usage', roadmap: 'Roadmap', handoff: 'Handoff', journal: 'Journal', markdown: 'Markdown', owner: 'waits on the owner', blocked: 'blocked', noRoadmap: 'No open projects',
    refresh: 'Update:', copy: 'Copy', copied: 'Copied', copyFailed: 'Could not copy',
    refreshNote: 'from AgenticHub; the Workspaces-Refresh task does it every hour.',
    iaNote: 'Bar: quota of the whole account, unfiltered. Vertical mark: share of the period already gone. Striped: an estimate. Tokens follow the filters.',
    noData: 'No AI data', week: 'Weekly', month: 'Monthly', tokens: '{week} in 7 days · {total} in total',
    resets: 'resets {date}', expired: 'already reset', old: 'old reading', missing: 'no reading',
    estimate_old: 'estimated: the account reading is old',
    record: 'estimated from your record', reference: 'estimated from your reference', go: 'estimated, last 30 days at base price',
    free: 'No quota', stale: 'over 6 h old: update it', built: 'Built',
    agents: { claude: 'Claude', opencode: 'OpenCode', codex: 'ChatGPT / Codex', zen: 'OpenCode Zen' },
  },
  pt: {
    repos: 'Repositórios', dirty: 'com alterações sem commit', ahead: 'com commits por enviar', noRemote: 'sem remoto',
    clean: 'Nada pendente', ia: 'Uso de IA', roadmap: 'Roadmap', handoff: 'Handoff', journal: 'Journal', markdown: 'Markdown', owner: 'à espera do dono', blocked: 'bloqueado(s)', noRoadmap: 'Sem projetos abertos',
    refresh: 'Atualizar:', copy: 'Copiar', copied: 'Copiado', copyFailed: 'Não foi possível copiar',
    refreshNote: 'a partir de AgenticHub; a tarefa Workspaces-Refresh fá-lo a cada hora.',
    iaNote: 'Barra: quota de toda a conta, sem filtrar. Marca vertical: parte do período já passada. Riscado: estimativa. Os tokens seguem os filtros.',
    noData: 'Sem dados de IA', week: 'Semanal', month: 'Mensal', tokens: '{week} em 7 dias · {total} no total',
    resets: 'reinicia {date}', expired: 'já reiniciou', old: 'leitura antiga', missing: 'sem leitura',
    estimate_old: 'estimado: a leitura da conta é antiga',
    record: 'estimado com o teu recorde', reference: 'estimado com a tua referência', go: 'estimado, últimos 30 dias a preço base',
    free: 'Sem quota', stale: 'com mais de 6 h: atualiza', built: 'Gerado',
    agents: { claude: 'Claude', opencode: 'OpenCode', codex: 'ChatGPT / Codex', zen: 'OpenCode Zen' },
  },
  fr: {
    repos: 'Dépôts', dirty: 'avec des changements non commités', ahead: 'avec des commits à pousser', noRemote: 'sans dépôt distant',
    clean: 'Rien en attente', ia: 'Usage de l’IA', roadmap: 'Roadmap', handoff: 'Handoff', journal: 'Journal', markdown: 'Markdown', owner: 'en attente du propriétaire', blocked: 'bloqué(s)', noRoadmap: 'Aucun projet ouvert',
    refresh: 'Actualiser :', copy: 'Copier', copied: 'Copié', copyFailed: 'Copie impossible',
    refreshNote: 'depuis AgenticHub ; la tâche Workspaces-Refresh le fait toutes les heures.',
    iaNote: 'Barre : quota de tout le compte, sans filtre. Repère vertical : part de la période déjà écoulée. Rayé : estimation. Les tokens suivent les filtres.',
    noData: 'Aucune donnée d’IA', week: 'Hebdomadaire', month: 'Mensuel', tokens: '{week} sur 7 jours · {total} au total',
    resets: 'réinitialisation {date}', expired: 'déjà réinitialisé', old: 'relevé ancien', missing: 'aucun relevé',
    estimate_old: 'estimé : le relevé du compte est ancien',
    record: 'estimé d’après votre record', reference: 'estimé d’après votre référence', go: 'estimé, 30 derniers jours au prix de base',
    free: 'Sans quota', stale: 'plus de 6 h : actualisez', built: 'Généré',
    agents: { claude: 'Claude', opencode: 'OpenCode', codex: 'ChatGPT / Codex', zen: 'OpenCode Zen' },
  },
};

(() => {
  const $ = (id) => document.getElementById(id);
  const make = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
  const filter = createFilter({ root: $('filters'), catalog: CATALOG, onChange: () => paint() });
  const copy = () => HOME_COPY[shellLang()];
  const isStale = () => Date.now() - Date.parse(HOME.generatedAtIso || '') > 6 * 3600_000;

  function paintRepos(t) {
    const shown = HOME.repoRows.filter((item) => filter.matches(item));
    const facts = ['dirty', 'ahead', 'noRemote'].map((view) => [view, shown.filter((r) => r[view]).length]).filter(([, n]) => n);
    $('repoFacts').replaceChildren(...(facts.length ? facts.map(([view, n]) => {
      const li = make('li', '');
      const link = make('a', '');
      link.href = `dist/index.html#${filter.fragment()}&v=${view}`;
      link.append(make('b', '', formatNumber(n, shellLang())), ` ${t[view]}`);
      li.append(link);
      return li;
    }) : [make('li', '', t.clean)]));
    return shown.length;
  }

  function meter(item, t) {
    const locale = { es: 'es-ES', en: 'en-US', pt: 'pt-PT', fr: 'fr-FR' }[shellLang()];
    const by = item.by.filter((item) => filter.matches(item));
    const sum = (name) => shortTokens(by.reduce((total, group) => total + group[name], 0));
    const tokens = make('span', '', t.tokens.replace('{week}', sum('week')).replace('{total}', sum('total')));
    const name = [t.agents[item.agent] ?? item.agent, PLANS[item.agent]?.[item.plan] ?? item.plan].filter(Boolean).join(' · ');
    const li = make('li', 'meter');
    li.style.setProperty('--agent-color', `var(--${item.agent})`);
    const head = make('div', 'meter-head');
    const note = make('div', 'meter-note');
    head.append(make('span', '', name));
    if (item.agent === 'zen') {
      note.append(make('span', '', t.free), tokens);
      li.append(head, note);
      return li;
    }
    const q = quotaStatus({ ...item, now: Date.now() });
    li.classList.add(`is-${q.state}`);
    const pct = q.pct == null ? '—'
      : `${q.estimated ? '≈ ' : ''}${new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(q.pct)}`;
    head.append(make('span', 'meter-pct', pct));
    const date = item.window?.resetsAt && new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      .format(new Date(item.window.resetsAt));
    const detail = q.note === 'measured' ? (date ? t.resets.replace('{date}', date) : '') : t[q.note];
    const text = [t[item.period], detail].filter(Boolean).join(' · ');
    const bar = make('span', 'meter-bar');
    bar.setAttribute('role', 'meter');
    bar.setAttribute('aria-label', name);
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(Math.round(Math.min(1, q.pct ?? 0) * 100)));
    bar.setAttribute('aria-valuetext', `${pct} · ${text}`);
    if (q.pct != null) {
      const filled = make('span', 'meter-fill');
      filled.style.width = `${Math.min(100, q.pct * 100)}%`;
      bar.append(filled);
    }
    if (q.elapsed != null) {
      const pace = make('span', 'meter-pace');
      pace.style.left = `${q.elapsed * 100}%`;
      bar.append(pace);
    }
    note.append(make('span', '', text), tokens);
    li.append(head, bar, note);
    return li;
  }

  /** The subscriptions the IA page has not removed or hidden in this browser. */
  function selectedUsage(items) {
    let hidden = [];
    try {
      const stored = JSON.parse(readStored('usage.hiddenSubscriptions'));
      if (Array.isArray(stored)) hidden = stored;
    } catch { /* nothing hidden */ }
    return items.filter((item) => readStored(`usage.plan.${item.agent}`) !== 'off'
      && !hidden.includes(item.agent === 'zen' ? 'opencode' : item.agent));
  }

  function paint() {
    const t = copy();
    document.querySelectorAll('[data-k]').forEach((el) => { el.textContent = t[el.dataset.k]; });
    const values = { reposTotal: paintRepos(t), roadmapOpen: HOME.roadmap.open };
    document.querySelectorAll('[data-v]').forEach((el) => { el.textContent = formatNumber(values[el.dataset.v], shellLang()); });
    const usage = selectedUsage(HOME.usage);
    $('meters').replaceChildren(...(usage.length ? usage.map((item) => meter(item, t)) : [make('li', '', t.noData)]));
    const roadmapFacts = HOME.roadmap.projects.map((p) => {
      const li = make('li', '');
      const link = make('a', '');
      link.href = `dist/roadmap.html#${p.slug}`;
      if (p.priority) link.append(make('b', '', p.priority), ' ');
      link.append(`${p.name}${p.owner ? ` · ${t.owner}` : ''}`);
      li.append(link);
      return li;
    });
    if (HOME.roadmap.blocked) {
      const li = make('li', '');
      const link = make('a', '');
      link.href = 'dist/roadmap.html';
      link.append(make('b', '', String(HOME.roadmap.blocked)), ` ${t.blocked}`);
      li.append(link);
      roadmapFacts.push(li);
    }
    $('roadmapFacts').replaceChildren(...(roadmapFacts.length ? roadmapFacts : [make('li', '', t.noRoadmap)]));
  }

  initShell({
    tab: 'home',
    stamp: () => `${copy().built}: ${localTime(HOME.generatedAt)}${isStale() ? ` · ${copy().stale}` : ''}`,
    onLang: () => { filter.paint(); paint(); },
  });
  paint();
  $('shellStamp').classList.toggle('stale', isStale());

  $('copyBtn').addEventListener('click', async () => {
    $('copyStatus').textContent = await copyText($('cmd').textContent.trim()) ? copy().copied : copy().copyFailed;
    setTimeout(() => { $('copyStatus').textContent = ''; }, 1600);
  });
})();
