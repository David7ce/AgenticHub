// usage.js — offline daily and hourly usage charts for the local token ledger.

(() => {
  const COLORS = { claude: 'var(--claude)', opencode: 'var(--opencode)', codex: 'var(--codex)', zen: 'var(--zen)', other: 'var(--muted)' };
  // Alphabetical by the name shown: ChatGPT / Codex, Claude, OpenCode.
  const SUBSCRIPTIONS = ['codex', 'claude', 'opencode'];
  // Groups with no plan or allowance: shown only when they have rows.
  const HIDDEN = new Set(VIEW.hiddenAgents ?? []);
  const UNPLANNED = ['zen', 'other'].filter((agent) => !HIDDEN.has(agent));
  const AGENTS = [...SUBSCRIPTIONS, ...UNPLANNED];
  const planChoice = Object.fromEntries(SUBSCRIPTIONS.map((agent) => [agent, readStored(`usage.plan.${agent}`)]));
  const detectedPlan = (agent) => VIEW.detectedPlans?.[agent];
  const configuredPlan = (agent) => VIEW.configuredPlans?.[agent];
  const selectedPlan = (agent) => PLANS[agent]?.[planChoice[agent]] ? planChoice[agent] : null;
  const planLabel = (agent, plan) => (agent === 'opencode' && plan === 'zen' ? t('zen_plan') : PLANS[agent]?.[plan] ?? plan);
  const planName = (agent, plan) => (plan ? planLabel(agent, plan) : plan);
  const currentPlan = (agent) => selectedPlan(agent) || configuredPlan(agent) || detectedPlan(agent) || null;
  const removed = (agent) => planChoice[agent] === 'off';
  // OpenCode is one subscription: 'zen' keeps only the free Zen group and drops Go.
  const zenOnly = () => !HIDDEN.has('zen') && planChoice.opencode === 'zen';
  // Current subscriptions come from the plan the panel can detect; without one, recent
  // usage is the evidence (last 7 days, the same window the plans report).
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
  const recentlyUsed = (agent) => rows.some((r) => r.agent === agent && r.date >= weekAgo);
  const hasSubscription = (agent) => !removed(agent)
    && Boolean(currentPlan(agent) || recentlyUsed(agent));
  const enabledAgents = () => AGENTS.filter((agent) => {
    if (agent === 'zen') return !removed('opencode') && (zenOnly() || recentlyUsed('zen'));
    if (agent === 'opencode') return !zenOnly() && hasSubscription(agent);
    return hasSubscription(agent);
  });
  // Zen is shown and hidden together with OpenCode: same client, its own billing.
  const scopeKey = (agent) => (agent === 'zen' ? 'opencode' : agent);
  const visibleAgents = () => enabledAgents().filter((agent) => !hiddenSubscriptions.has(scopeKey(agent)));
  const visibleRows = () => {
    const active = new Set(visibleAgents());
    return rows.filter((row) => active.has(row.agent) && filter.matches(row));
  };
  const METRICS = ['work_tokens', 'cache_read_tokens', 'cache_write_tokens', 'input_tokens', 'output_tokens', 'reasoning_tokens', 'unknown_tokens'];
  const state = { lang: shellLang(), metric: 'work_tokens', by: 'agent', range: null };
  const today = () => new Date().toISOString().slice(0, 10);
  const addDaysIso = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const weekStartIso = (iso) => addDaysIso(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
  /** The dates a preset covers: today, this calendar week or this calendar month. */
  function presetRange(period) {
    if (period === 'all') return null;
    const now = today();
    if (period === 'day') return [now, now];
    const system = shellSystem();
    if (period === 'week') {
      const start = startOfWeek(now, system);
      return [start, shiftDays(start, 6)];
    }
    return [monthStart(now, system), shiftDays(shiftMonth(now, system, 1), -1)];
  }
  /** The preset a range matches exactly; null for a hand-picked calendar block. */
  function presetOf(range) {
    if (!range) return 'all';
    return ['day', 'week', 'month'].find((period) => presetRange(period).join() === range.join()) ?? null;
  }
  // Priced first: billedRows drops the provider from the model name, which the price is keyed by.
  const rows = billedRows((LEDGER.rows ?? []).map((row) => ({ ...row, apiUsd: apiCost(row, VIEW.apiPrices?.models) })),
    VIEW.openAiViaChatGpt);
  const firstDate = rows.map((row) => row.date).filter(Boolean).sort()[0];
  // Colours follow the entity: the largest projects of all history and the users keep theirs
  // whatever the filter shows. Anything else is drawn together as the rest.
  const projectKeys = topProjects(rows);
  const userKeys = [...new Set(CATALOG.map((entry) => entry.user))];
  const seriesKey = (row) => {
    if (state.by === 'agent') return row.agent;
    const key = state.by === 'user' ? row.user : JSON.stringify([row.user, row.project]);
    return (state.by === 'user' ? userKeys : projectKeys).includes(key) ? key : 'rest';
  };
  const chartSeries = () => {
    if (state.by === 'agent') return visibleAgents().map((agent) => ({ key: agent, name: scopeName(agent), color: COLORS[agent] }));
    const named = state.by === 'user' ? userKeys.map((key) => [key, key]) : projectKeys.map((key) => [key, JSON.parse(key)[1]]);
    return [...named.map(([key, name], i) => ({ key, name, color: `var(--series-${i + 1})` })), { key: 'rest', name: t('rest'), color: 'var(--muted)' }];
  };
  const goPrices = new Map((VIEW.goModels ?? []).map((m) => [m.id, m]));
  const storedSet = (key) => {
    try { const items = JSON.parse(readStored(key)); return new Set(Array.isArray(items) ? items : []); }
    catch { return new Set(); }
  };
  const hiddenSubscriptions = storedSet('usage.hiddenSubscriptions');
  const $ = (id) => document.getElementById(id);
  const t = (key) => USAGE_COPY[state.lang][key];
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '');
  const format = (n) => formatNumber(n, state.lang);
  const usd = (n) => new Intl.NumberFormat(state.lang, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(n);
  const money = (n) => new Intl.NumberFormat(state.lang, { style: 'currency', currency: 'USD', maximumFractionDigits: n < 100 ? 2 : 0 }).format(n);
  const goCost = (row) => {
    const rate = row.agent === 'opencode' && goPrices.get(row.model);
    return rate ? ((row.input_tokens ?? 0) * rate.input + (row.output_tokens ?? 0) * rate.output
      + (row.cache_read_tokens ?? 0) * (rate.cacheRead ?? 0) + (row.cache_write_tokens ?? 0) * (rate.cacheWrite ?? 0)) / 1e6 : 0;
  };
  const work = workTokens;
  const valueOf = (row, metric) => (metric === 'work_tokens' ? work(row) : Number(row[metric]) || 0);
  const short = (n) => shortTokens(n);
  const pctText = (p) => !Number.isFinite(p) ? '—' : new Intl.NumberFormat(state.lang, {
    style: 'percent', maximumFractionDigits: 1,
  }).format(p < 1 ? Math.min(.999, p) : p);
  const stamp = (iso) => (iso ? new Intl.DateTimeFormat({ es: 'es-ES', en: 'en-US', pt: 'pt-PT', fr: 'fr-FR' }[state.lang], {
    weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso)) : '—');
  const num = (n) => make('span', { title: format(n) }, short(n));
  const dateLabel = (value) => {
    if (!value) return '—';
    const [year, month, day] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(`${{ es: 'es-ES', en: 'en-US', pt: 'pt-PT', fr: 'fr-FR' }[state.lang]}-u-ca-${SYSTEMS[shellSystem()].ca}`, {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  };
  const make = (tag, attrs = {}, text = null) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== null) node.textContent = text;
    return node;
  };

  state.range = presetRange('week');
  const filter = createFilter({ root: $('filters'), catalog: CATALOG, onChange: applyScope });

  /** Amounts per series for each key, with the models behind every one for its tooltip. */
  function group(items, keyOf) {
    const out = new Map();
    for (const row of items) {
      const value = valueOf(row, state.metric);
      if (!value) continue;
      const key = keyOf(row);
      if (!out.has(key)) out.set(key, { models: new Map() });
      const entry = out.get(key);
      const series = seriesKey(row);
      entry[series] = (entry[series] ?? 0) + value;
      if (!entry.models.has(series)) entry.models.set(series, new Map());
      const models = entry.models.get(series);
      const id = modelScopeKey(row);
      const model = models.get(id) ?? { agent: row.agent, name: row.model, value: 0, cost: 0, inferred: 0 };
      model.value += value;
      model.cost += goCost(row);
      if (row.inferred) model.inferred += value;
      models.set(id, model);
    }
    return out;
  }

  function drawColumns(svg, keys, byKey, { title, keyLabel, when }) {
    const values = keys.map((key) => byKey.get(key) ?? {});
    const series = chartSeries().filter(({ key }) => values.some((entry) => entry[key] > 0));
    drawUsageChart(svg, {
      keys, values, series, keyLabel, label: `${title} · ${t(state.metric)}`, emptyText: t('no_data'),
      tip: (entry, key, item, value) => [
        `${when(key)} · ${item.name} · ${t(state.metric)}: ${format(value)}`,
        ...[...entry.models.get(item.key).values()].sort((a, b) => b.value - a.value).slice(0, 8).map((m) => [
          `${state.by === 'agent' ? '' : `${agentName(m.agent)} · `}${m.name}: ${format(m.value)}`,
          m.cost > 0 && fill(t('go_usd'), { amount: usd(m.cost) }),
          m.inferred && fill(t('inferred_use'), { amount: format(m.inferred) }),
        ].filter(Boolean).join(' · ')),
      ].join('\n'),
    });
    return series;
  }

  function totalsByAgent(items) {
    const out = Object.fromEntries(AGENTS.map((agent) => [agent, {
      input_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0, reasoning_tokens: 0, unknown_tokens: 0,
    }]));
    for (const row of items) {
      if (!out[row.agent]) continue;
      for (const metric of METRICS) out[row.agent][metric] += Number(row[metric]) || 0;
    }
    return out;
  }

  function agentName(agent) { return USAGE_COPY[state.lang].agents[agent] || agent; }
  function paintLegend(target, series) {
    target.replaceChildren(...(series.length < 2 ? [] : series).map(({ name, color }) => {
      const item = make('span', { class: 'legend-item' });
      item.append(make('i', { class: 'swatch', style: `--swatch:${color}` }), document.createTextNode(name));
      return item;
    }));
  }

  function paintCards(selected) {
    const totals = totalsByAgent(selected);
    const visible = visibleAgents();
    // The range, its total and the change live with the chart, not in a summary of their own.
    const total = short(selected.reduce((sum, row) => sum + work(row), 0));
    const change = periodChange(visibleRows(), state.range, firstDate);
    const single = !state.range || state.range[0] === state.range[1];
    const parts = [state.range
      ? fill(t('period_range'), { start: dateLabel(state.range[0]), end: dateLabel(state.range[1]) })
      : t('period_all'), fill(t('period_total'), { amount: total })];
    if (!single) parts.push(change === null ? t('no_change')
      : fill(t('change'), { pct: new Intl.NumberFormat(state.lang, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(change) }));
    const priced = selected.filter((row) => row.apiUsd !== null);
    if (priced.length) parts.push(fill(t('api_total'), { amount: money(priced.reduce((sum, row) => sum + row.apiUsd, 0)) }));
    const unpriced = selected.reduce((sum, row) => sum + (row.apiUsd === null ? work(row) : 0), 0);
    if (priced.length && unpriced) parts.push(fill(t('api_unpriced'), { amount: short(unpriced) }));
    $('dailySummary').textContent = parts.join(' · ');
    for (const button of $('periods').children) button.setAttribute('aria-pressed', String(button.value === presetOf(state.range)));
    const days = (n) => new Intl.NumberFormat(state.lang, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(n);
    // OpenCode's card holds Go and Zen; the charts keep them apart because only Go spends the allowance.
    const cards = visible.filter((agent) => agent !== 'zen' || !visible.includes('opencode'));
    $('agents').replaceChildren(...cards.map((agent) => {
      const members = agent === 'opencode' ? ['opencode', 'zen'].filter((a) => visible.includes(a)) : [agent];
      const card = make('article', { class: 'agent-card', style: `--agent-color:${COLORS[agent]}` });
      card.append(make('div', { class: 'agent-name' }, agent === 'opencode' ? agentName('opencode') : scopeName(agent)));
      const value = make('div', { class: 'agent-value' });
      value.append(num(members.reduce((sum, a) => sum + work(totals[a]), 0)));
      card.append(value);
      card.append(make('div', { class: 'agent-metric', title: t('work_hint') }, t('work_tokens')));
      if (members.length > 1) {
        const split = make('div', { class: 'agent-split' });
        for (const member of members) {
          const part = make('span', { class: 'legend-item' });
          const label = member === 'zen' ? 'Zen' : planName('opencode', currentPlan('opencode')) || 'Go';
          part.append(make('i', { class: 'swatch', style: `--swatch:${COLORS[member]}` }),
            document.createTextNode(`${label} `), num(work(totals[member])));
          split.append(part);
        }
        card.append(split);
      }
      const history = activityStats(visibleRows().filter((r) => members.includes(r.agent)), today());
      if (history) {
        card.append(make('p', { class: 'agent-stat' }, fill(t('peak_day'), { day: dateLabel(history.peakDay), amount: short(history.peakWork) })));
        card.append(make('p', { class: 'agent-stat' }, fill(t('streak'), { current: days(history.currentStreak), longest: days(history.longestStreak) })));
      }
      const account = agent === 'codex' ? VIEW.codexAccount : null;
      if (account && (Number.isFinite(account.lifetimeTokens) || Number.isFinite(account.peakTokens))) {
        card.append(make('p', { class: 'agent-stat' }, fill(t('account_line'), {
          date: dateLabel(account.measuredOn), lifetime: short(account.lifetimeTokens ?? 0), peak: short(account.peakTokens ?? 0),
        })));
      }
      const inferred = selected.filter((r) => members.includes(r.agent) && r.inferred).reduce((sum, r) => sum + work(r), 0);
      if (inferred) card.append(make('p', { class: 'note' }, fill(t('inferred_use'), { amount: short(inferred) })));
      return card;
    }));
  }

  // Judged when the page is opened, not when it was built: a day-old build must look stale.
  function isStale() {
    const age = Date.now() - Date.parse(VIEW.dataAt || '');
    return !Number.isFinite(age) || age > 6 * 3600 * 1000;
  }
  function stampText() {
    return fill(t('data_at'), { date: stamp(VIEW.dataAt) }) + (isStale() ? ` · ${t('stale')}` : '');
  }
  function paintStamp() { $('shellStamp').classList.toggle('stale', isStale()); }

  function scopeName(agent) {
    const plan = selectedPlan(agent) || detectedPlan(agent) || configuredPlan(agent);
    return [agentName(agent), planName(agent, plan)].filter(Boolean).join(' · ');
  }

  // One menu at a time, closed by Escape or a click outside; it replaces native selects,
  // which keep their light popup under a dark page.
  let openMenu = null;
  function closeMenus() {
    if (!openMenu) return;
    openMenu.menu.hidden = true;
    openMenu.button.setAttribute('aria-expanded', 'false');
    openMenu = null;
  }
  function bindMenu(button, menu) {
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = [...menu.querySelectorAll('.chip-menu-item')];
      if (!items.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
    });
    button.onclick = (event) => {
      event.preventDefault();
      const reopening = openMenu?.menu === menu;
      closeMenus();
      if (reopening) return;
      menu.hidden = false;
      menu.style.left = '';
      menu.style.right = '';
      // Near the right edge, open towards the left instead of running off the page.
      if (menu.getBoundingClientRect().right > document.documentElement.clientWidth - 8) {
        menu.style.left = 'auto';
        menu.style.right = '0';
      }
      button.setAttribute('aria-expanded', 'true');
      openMenu = { button, menu };
      menu.querySelector('.chip-menu-item')?.focus();
    };
  }
  function menuItem(label, { checked = false, danger = false, onSelect }) {
    const item = make('button', {
      type: 'button', class: `chip-menu-item${danger ? ' danger' : ''}`, role: danger ? 'menuitem' : 'menuitemradio',
    });
    if (danger) item.setAttribute('role', 'menuitem');
    else {
      item.setAttribute('aria-checked', String(checked));
      item.append(make('span', { class: 'chip-menu-check', 'aria-hidden': 'true' }, checked ? '✓' : ''));
    }
    item.append(document.createTextNode(label));
    item.onclick = (event) => { event.preventDefault(); onSelect(); };
    return item;
  }
  function choosePlan(agent, plan) {
    planChoice[agent] = plan;
    writeStored(`usage.plan.${agent}`, plan);
    hiddenSubscriptions.delete(agent);
    writeStored('usage.hiddenSubscriptions', JSON.stringify([...hiddenSubscriptions]));
    closeMenus();
    paintScope();
    applyScope();
    document.querySelector(`.sub-chip[data-agent="${agent}"] .chip-toggle`)?.focus();
  }
  function removeAgent(agent) {
    planChoice[agent] = 'off';
    writeStored(`usage.plan.${agent}`, 'off');
    hiddenSubscriptions.delete(agent);
    writeStored('usage.hiddenSubscriptions', JSON.stringify([...hiddenSubscriptions]));
    closeMenus();
    paintScope();
    applyScope();
    document.querySelector('#scope .add-subscription')?.focus();
  }
  function planMenu(agent) {
    const name = agentName(agent);
    const menu = make('div', { class: 'chip-menu', role: 'menu', 'aria-label': fill(t('plan_of'), { name }), hidden: '' });
    menu.append(make('div', { class: 'chip-menu-head' }, t('plan_menu')));
    const detected = detectedPlan(agent) || configuredPlan(agent);
    if (detected) {
      menu.append(menuItem(`${t('automatic')} · ${planLabel(agent, detected)}`, {
        checked: !selectedPlan(agent), onSelect: () => choosePlan(agent, ''),
      }));
    }
    const chosen = selectedPlan(agent);
    for (const id of Object.keys(PLANS[agent])) {
      if (HIDDEN.has(id)) continue;
      const suffix = !chosen && id === detectedPlan(agent) ? ` · ${t('detected')}`
        : !chosen && id === configuredPlan(agent) ? ` · ${t('configured')}` : '';
      menu.append(menuItem(`${planLabel(agent, id)}${suffix}`, {
        checked: id === chosen, onSelect: () => choosePlan(agent, id),
      }));
    }
    menu.append(make('div', { class: 'chip-menu-sep', role: 'separator' }));
    menu.append(menuItem(fill(t('remove_subscription'), { name }), { danger: true, onSelect: () => removeAgent(agent) }));
    return menu;
  }
  function addMenu(missing) {
    const menu = make('div', { class: 'chip-menu chip-menu-add', role: 'menu', 'aria-label': t('add_subscription'), hidden: '' });
    menu.append(make('div', { class: 'chip-menu-head' }, t('add_subscription')));
    for (const agent of missing) {
      menu.append(make('div', { class: 'chip-menu-group', role: 'presentation' }, agentName(agent)));
      for (const id of Object.keys(PLANS[agent])) {
        if (HIDDEN.has(id)) continue;
        menu.append(menuItem(planLabel(agent, id), { onSelect: () => choosePlan(agent, id) }));
      }
    }
    return menu;
  }

  function paintScope() {
    $('scopeLabel').textContent = t('scope');
    closeMenus();
    const present = SUBSCRIPTIONS.filter((agent) => hasSubscription(agent));
    const chips = present.map((agent) => {
      const name = agentName(agent);
      const off = hiddenSubscriptions.has(agent);
      const chip = make('div', {
        class: `sub-chip${off ? ' is-off' : ''}`, 'data-agent': agent, style: `--agent-color:${COLORS[agent]}`,
      });
      const pill = make('button', {
        type: 'button', class: 'chip-toggle', 'aria-pressed': String(!off),
        title: fill(t('show_subscription'), { name }),
      });
      pill.append(make('span', { class: 'chip-name' }, name));
      const plan = currentPlan(agent);
      pill.append(make('span', { class: 'chip-plan-name' }, plan ? planLabel(agent, plan) : t('unknown_plan')));
      pill.onclick = () => {
        closeMenus();
        if (hiddenSubscriptions.has(agent)) hiddenSubscriptions.delete(agent);
        else hiddenSubscriptions.add(agent);
        writeStored('usage.hiddenSubscriptions', JSON.stringify([...hiddenSubscriptions]));
        paintScope();
        applyScope();
        document.querySelector(`.sub-chip[data-agent="${agent}"] .chip-toggle`)?.focus();
      };
      const more = make('button', {
        type: 'button', class: 'chip-menu-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
        'aria-label': fill(t('plan_of'), { name }),
      }, '▾');
      const menu = planMenu(agent);
      bindMenu(more, menu);
      chip.append(pill, more, menu);
      return chip;
    });
    const missing = SUBSCRIPTIONS.filter((agent) => !hasSubscription(agent));
    if (missing.length) {
      const slot = make('div', { class: 'sub-add' });
      const add = make('button', {
        type: 'button', class: 'add-subscription', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      }, t('add_subscription'));
      const menu = addMenu(missing);
      bindMenu(add, menu);
      slot.append(add, menu);
      chips.push(slot);
    }
    $('scope').replaceChildren(...chips);
  }

  function applyScope() {
    paintRoom();
    calendar.setDays(dailyWork(visibleRows()));
    paintRange();
  }

  function paintRoom() {
    const list = $('roomList');
    const note = $('roomNote');
    const notes = [];
    const visible = visibleAgents();
    const agents = visible.filter((agent) => !UNPLANNED.includes(agent));
    const now = Date.now();
    if (VIEW.noLimits) notes.push(t('no_limits'));
    note.textContent = notes.join(' ');
    note.hidden = !notes.length;
    const embedded = (VIEW.room || []).filter((r) => ['measured', 'manual'].includes(r.source));
    const account = publishedAccount
      ? [...embedded.filter((r) => r.agent === 'claude'), ...publishedAccount.rows]
      : embedded;
    const windowOf = (agent, period) => {
      const saved = account.find((r) => r.agent === agent && (r.label === period
        || (agent === 'claude' && r.label === '7d' && period === 'week')));
      const live = agent === 'claude' ? claudeLive.get(period) : null;
      return live && (!saved?.measuredAt || Date.parse(live.measuredAt) >= Date.parse(saved.measuredAt)) ? live : saved;
    };
    const hasCurrent = (agent) => Date.parse(windowOf(agent, quotaPeriod(agent))?.resetsAt) > now;
    if (!agents.length && !visible.includes('zen')) {
      list.replaceChildren(make('p', { class: 'note' }, t('no_subscriptions')));
      return;
    }
    const estimateOf = (agent, period) => quotaEstimate(VIEW, agent, period, currentPlan(agent));
    // One short hint under the row it belongs to, instead of a paragraph under the table.
    const hintOf = (agent, why) => {
      if (agent === 'claude' && !hasCurrent('claude')) return t('claude_setup');
      if (agent === 'opencode') {
        return [t('daily_cap_unmeasured'), (!hasCurrent('opencode') || why === 'old') && t('go_manual')]
          .filter(Boolean).join(' ');
      }
      if (agent === 'codex') {
        return [VIEW.limitsError && fill(t('limits_error'), { error: VIEW.limitsError }),
          VIEW.openAiViaChatGpt && t('billing_hint')].filter(Boolean).join(' ');
      }
      return '';
    };
    // One compact row per subscription: name, a bar against the whole allowance (100 %),
    // the percentage, and one short note. The tick on the bar is how much of the period has
    // gone: a fill past the tick is spending faster than the period runs. Long hints fold
    // into an (i) toggle instead of taking a row of their own.
    const meters = make('ul', { class: 'quota-meters', role: 'list' });
    const nameOf = (agent, text) => make('span', { class: 'quota-name', style: `--agent-color:${COLORS[agent]}` }, text);
    const infoOf = (hint) => {
      if (!hint) return null;
      const more = make('details', { class: 'quota-more' });
      more.append(make('summary', { 'aria-label': t('more_info'), title: t('more_info') }, 'i'), make('p', {}, hint));
      return more;
    };
    // Zen belongs to OpenCode but has no allowance: a row of its own, without a bar.
    const zenRow = () => {
      const li = make('li', { class: 'quota-meter quota-sub', 'data-agent': 'zen' });
      li.append(nameOf('zen', agentName('zen')), make('span', { class: 'quota-free' }, t('zen_quota')));
      return li;
    };
    for (const agent of agents) {
      const period = quotaPeriod(agent);
      const r = windowOf(agent, period);
      // Codex has no quota reader now: draw its meter only when a reading exists.
      if (agent === 'codex' && !r) continue;
      const { pct: shown, estimated, state, note: why, elapsed } = quotaStatus({ window: r, estimate: estimateOf(agent, period), period, now });
      const reset = r?.resetsAt && fill(t('resets'), { date: stamp(r.resetsAt) });
      const date = r?.measuredAt && fill(t('reading'), { date: stamp(r.measuredAt) });
      const detail = { expired: t('reset_done'), old: t('quota_old'), estimate_old: t('estimate_old'), measured: reset, record: t('est_record'),
        reference: t('est_reference'), go: t('est_go'), missing: t(agent === 'codex' ? 'quota_not_reported' : 'quota_missing') }[why];
      const pctLabel = Number.isFinite(shown) ? (estimated ? `≈ ${pctText(shown)}` : pctText(shown)) : '—';

      const li = make('li', { class: `quota-meter is-${state}`, 'data-agent': agent,
        title: [r && t(`src_${r.source}`), date, reset].filter(Boolean).join(' · ') });
      const bar = make('span', {
        class: 'quota-bar', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100',
        'aria-label': `${scopeName(agent)} · ${t(period)}`,
        style: `--agent-color:${COLORS[agent]}`,
      });
      if (Number.isFinite(shown)) {
        bar.setAttribute('aria-valuenow', String(Math.round(shown * 100)));
        bar.setAttribute('aria-valuetext', `${pctLabel} · ${detail}`);
        bar.append(make('span', { class: 'quota-fill', style: `width:${Math.min(100, shown * 100)}%` }));
      }
      if (elapsed != null) {
        const paceText = fill(t('pace'), { pct: pctText(elapsed) });
        bar.append(make('span', { class: 'quota-pace', style: `left:${elapsed * 100}%`, title: paceText }));
      }
      const note = [t(period), detail].filter(Boolean).join(' · ');
      const pace = elapsed != null && Number.isFinite(shown) && !estimated
        ? (shown > elapsed ? t('pace_over') : t('pace_under')) : '';
      li.append(
        nameOf(agent, scopeName(agent)),
        bar,
        make('strong', { class: 'quota-pct' }, pctLabel),
        make('span', { class: 'quota-note' }, [note, pace].filter(Boolean).join(' · ')),
      );
      const info = infoOf(hintOf(agent, why));
      if (info) li.append(info);
      meters.append(li);
      if (agent === 'opencode' && visible.includes('zen')) meters.append(zenRow());
    }
    // Zen without Go (the 'zen' plan): OpenCode's only row, no Go meter above it.
    if (!agents.includes('opencode') && visible.includes('zen')) meters.append(zenRow());
    list.replaceChildren(meters);
  }

  // Native readings are a second view of overlapping usage, never added to rows.
  const nativeTime = (value) => Number.isFinite(Date.parse(value)) ? stamp(value) : '—';
  function paintNative() {
    $('nativeTitle').textContent = t('native_title');
    $('nativeHint').textContent = t('native_hint');
    const readings = { ...(VIEW.native ?? {}), ...(publishedAccount?.native ?? {}) };
    const cards = [];
    const add = (title, lines) => {
      const card = make('div', { class: 'native-row' });
      card.append(make('strong', {}, title));
      for (const line of lines.filter(Boolean)) card.append(make('p', {}, line));
      cards.push(card);
    };
    const codex = readings.codex;
    const codexLines = [];
    if (codex) {
      const summary = codex.summary ?? {};
      if (Number.isSafeInteger(summary.lifetimeTokens)) codexLines.push(`${t('native_lifetime')}: ${format(summary.lifetimeTokens)}`);
      if (Number.isSafeInteger(summary.peakDailyTokens)) codexLines.push(`${t('native_peak')}: ${format(summary.peakDailyTokens)}`);
      const last = Array.isArray(codex.daily) ? codex.daily.at(-1) : null;
      if (last && Number.isSafeInteger(last.tokens)) codexLines.push(`${t('native_latest')}: ${last.date} · ${format(last.tokens)}`);
      codexLines.push(`${t('reading').replace('{date}', nativeTime(codex.measuredAt))}${codex.freshness === 'cached' ? ` · ${t('native_cached')}` : ''}`);
    } else codexLines.push(t('native_missing'));
    add(t('native_codex'), codexLines);
    const oc = readings.opencode;
    const ocLines = [];
    if (oc) {
      if (Number.isSafeInteger(oc.sessions)) ocLines.push(`${t('native_sessions')}: ${format(oc.sessions)}`);
      const nums = [['native_input', oc.tokens?.input], ['native_output', oc.tokens?.output], ['native_cache', oc.tokens?.cacheRead]]
        .filter(([, value]) => Number.isSafeInteger(value)).map(([label, value]) => `${t(label)}: ${format(value)}`);
      if (nums.length) ocLines.push(nums.join(' · '));
      if (Number.isFinite(oc.reportedCost)) ocLines.push(`${t('native_cost')}: ${usd(oc.reportedCost)} · ${t('native_cost_note')}`);
      ocLines.push(`${nativeTime(oc.from)} – ${nativeTime(oc.to)} · ${t('reading').replace('{date}', nativeTime(oc.measuredAt))}${oc.freshness === 'cached' ? ` · ${t('native_cached')}` : ''}`);
    } else ocLines.push(t('native_missing'));
    add(t('native_opencode'), ocLines);
    const claude = readings.claude;
    const claudeLines = [];
    const snapshot = new Map();
    for (const w of claude?.windows ?? []) {
      if (['5h', 'week'].includes(w?.label) && Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent <= 100)
        snapshot.set(w.label, { pct: w.usedPercent / 100, measuredAt: claude.measuredAt, resetsAt: w.resetsAt });
    }
    for (const [key, value] of claudeLive) {
      const previous = snapshot.get(key);
      if (!previous || Date.parse(value.measuredAt) >= Date.parse(previous.measuredAt)) snapshot.set(key, value);
    }
    for (const [key, w] of snapshot) {
      const expired = Number.isFinite(Date.parse(w.resetsAt)) && Date.parse(w.resetsAt) <= Date.now();
      const old = !expired && Date.now() - Date.parse(w.measuredAt) > 6 * 3600 * 1000;
      claudeLines.push(`${t(key)}: ${expired ? t('reset_done') : pctText(w.pct)} · ${t('reading').replace('{date}', nativeTime(w.measuredAt))}${old ? ` · ${t('reading_old')}` : ''}`);
    }
    if (!claudeLines.length) claudeLines.push(t('native_missing'));
    claudeLines.push(t('native_claude_hint'));
    add(t('native_claude'), claudeLines);
    $('nativeList').replaceChildren(...cards);
  }

  const claudeLive = new Map();
  let publishedAccount = null;
  window.acceptAccountUsage = (snapshot) => {
    const at = Date.parse(snapshot?.generatedAt);
    if (!Number.isFinite(at) || at < (Date.parse(publishedAccount?.generatedAt ?? VIEW.limitsAt) || 0)
        || !Array.isArray(snapshot.rows)) return;
    publishedAccount = snapshot;
  };
  window.acceptClaudeUsage = (snapshot) => {
    const stampMs = Date.parse(snapshot?.measuredAt ?? '');
    if (!Number.isFinite(stampMs) || !Array.isArray(snapshot?.windows)) return;
    for (const w of snapshot.windows) {
      if (!['week', '5h'].includes(w?.label) || !Number.isFinite(w.usedPercent)
          || w.usedPercent < 0 || w.usedPercent > 100 || !(Date.parse(w.resetsAt) > stampMs)) continue;
      if (stampMs < Date.parse(claudeLive.get(w.label)?.measuredAt)) continue;
      const pct = w.usedPercent / 100;
      claudeLive.set(w.label, {
        id: w.label === 'week' ? 'claude-7d' : 'claude-5h', agent: 'claude', label: w.label, pct,
        resetsAt: w.resetsAt, measuredAt: snapshot.measuredAt, source: 'measured', state: pct >= .8 ? 'high' : 'ok',
      });
    }
  };

  let pendingRead = false;
  function refreshVisibleLimits() {
    if (document.hidden || pendingRead) return;
    paintRoom(); // also expires account readings even when the local file hasn't changed
    const files = ['account-usage-live.js', 'claude-usage-live.js'];
    let remaining = files.length;
    pendingRead = true;
    for (const file of files) {
      const script = make('script', { src: `shared/${file}?t=${Date.now()}` });
      script.onload = script.onerror = () => {
        script.remove();
        if (--remaining === 0) {
          pendingRead = false;
          if (!document.hidden) { paintRoom(); paintNative(); }
        }
      };
      document.head.append(script);
    }
  }

  function rankTable(target, label, entries, { nameOf = (e) => e.key, colorOf = () => 'var(--muted)', onPick = null } = {}) {
    const table = make('table');
    const head = make('tr');
    head.append(make('th', {}, label));
    head.append(make('th', { title: t('work_hint') }, t('work_tokens')));
    head.append(make('th', {}, t('cache_read')));
    const priced = entries.some((e) => Number.isFinite(e.apiUsd));
    if (priced) head.append(make('th', { title: t('api_hint') }, t('api_cost')));
    const thead = make('thead');
    thead.append(head);
    const tbody = make('tbody');
    const max = Math.max(1, ...entries.map((e) => e.work));
    for (const e of entries) {
      const tr = make('tr');
      const name = make('td', { class: 'rank-name' });
      name.append(make('span', { class: 'rank-bar', style: `width:${(e.work / max) * 100}%;--agent-color:${colorOf(e)}` }));
      if (onPick && e.user) {
        const pick = make('button', { type: 'button', class: 'rank-pick', title: fill(t('pick'), { name: e.project }) }, nameOf(e));
        pick.onclick = () => onPick(e);
        name.append(pick);
      } else name.append(make('span', {}, nameOf(e)));
      tr.append(name);
      const w = make('td'); w.append(num(e.work));
      if (e.inferredWork) w.append(make('span', { title: fill(t('inferred_use'), { amount: format(e.inferredWork) }) }, ' ≈'));
      tr.append(w);
      const c = make('td'); c.append(num(e.cacheRead)); tr.append(c);
      if (priced) tr.append(make('td', {}, Number.isFinite(e.apiUsd) ? money(e.apiUsd) : '—'));
      tbody.append(tr);
    }
    table.append(thead, tbody);
    target.replaceChildren(table);
  }

  function paintSpenders() {
    const visible = visibleRows();
    const period = breakdown(visible, state.range);
    rankTable($('spendAgents'), t('agent'), period.agents, { nameOf: (e) => scopeName(e.key), colorOf: (e) => COLORS[e.key] || 'var(--muted)' });
    rankTable($('spendProjects'), t('projects'), period.projects, { nameOf: (e) => e.key || t('no_project'), onPick: (e) => filter.choose(e) });
    rankTable($('spendModels'), t('models'), period.models, { nameOf: (e) => {
      const [agent, ...model] = e.key.split(' · ');
      return `${scopeName(agent)} · ${model.join(' · ')}`;
    } });
    paintCards(inRange(visible, state.range));
  }

  /** Every date of a week/month selection (zeros included), or the dates with data. */
  function rangeDays(byDay) {
    if (!state.range) return [...byDay.keys()].sort();
    const days = [];
    for (let d = state.range[0]; d <= state.range[1]; d = new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)) days.push(d);
    return days;
  }

  /** The short day under each bar, in the chosen calendar. */
  function dayLabel(iso) {
    if (shellSystem() === 'gregorian') return iso.slice(5);
    return new Intl.DateTimeFormat(`${state.lang}-u-ca-${SYSTEMS[shellSystem()].ca}`, { day: 'numeric', month: 'numeric', timeZone: 'UTC' })
      .format(Date.parse(iso)).replace(/\s?\p{L}+$/u, '');
  }

  function paintDaily() {
    const byDay = group(inRange(visibleRows(), state.range), (row) => row.date);
    paintLegend($('dailyLegend'), drawColumns($('dailyChart'), rangeDays(byDay), byDay, {
      title: t('daily_title'), keyLabel: dayLabel, when: dateLabel,
    }));
  }

  function paintHourly() {
    const day = state.range ? state.range[0] : '';
    // Only rows timed per step; session totals at their start would pile a day into one hour.
    const dayRows = visibleRows().filter((row) => row.date === day);
    const selected = dayRows.filter(hasStepHour);
    const byHour = group(selected, (row) => row.hour);
    const hours = Array.from({ length: 24 }, (_, hour) => hour);
    const label = (hour) => `${String(hour).padStart(2, '0')}:00`;
    paintLegend($('hourlyLegend'), drawColumns($('hourlyChart'), hours, byHour, {
      title: t('hourly_title'), keyLabel: (hour) => label(hour).slice(0, 2), when: (hour) => `${label(hour)} UTC`,
    }));

    const unknownTotal = dayRows.filter((row) => row.source === 'claude-code' && !Number.isInteger(row.hour))
      .reduce((sum, row) => sum + valueOf(row, state.metric), 0);
    const hasUnknown = unknownTotal > 0;
    const unknownLine = $('unknownHour');
    unknownLine.hidden = !hasUnknown;
    unknownLine.textContent = hasUnknown
      ? `${t('unknown_hour')}: ${format(unknownTotal)}. ${t('unknown_note')}`
      : '';
  }

  function translate() {
    const copy = USAGE_COPY[state.lang];
    $('metricLabel').textContent = copy.metric;
    $('hourlyChart').setAttribute('aria-label', copy.hourly_title);
    $('roomTitle').textContent = copy.room_title;
    $('roomHint').textContent = copy.room_hint;
    paintNative();
    $('spendTitle').textContent = copy.spend_title;
    $('spendHint').textContent = copy.spend_hint;
    $('modelRecommendation').replaceChildren(document.createTextNode(`${copy.model_recommendation} `),
      make('a', { href: '../../agent-hub/docs/benchmarks/README.md#results-so-far-2026-10-30' }, copy.benchmark));
    paintStamp();
    filter.paint();
    paintScope();
    $('dailyChart').setAttribute('aria-label', copy.daily_title);
    $('hourlyChart').setAttribute('aria-label', copy.hourly_title);
    $('agentsTitle').textContent = copy.agents_title;
    $('byLabel').textContent = copy.by;
    $('by').replaceChildren(...['agent', 'project', 'user'].map((by) => make('option', { value: by }, copy[`by_${by}`])));
    $('by').value = state.by;
    $('periods').setAttribute('aria-label', copy.period);
    $('periods').replaceChildren(...['day', 'week', 'month', 'all'].map((period) => {
      const button = make('button', { type: 'button', value: period }, copy.periods[period]);
      button.onclick = () => choosePeriod(period);
      return button;
    }));
    const metricSelect = $('metric');
    const currentMetric = state.metric;
    metricSelect.replaceChildren(...METRICS.map((metric) => make('option', { value: metric }, copy[metric])));
    metricSelect.value = currentMetric;
    applyScope();
    $('footer').textContent = `${copy.generated.replace('{date}', localTime(LEDGER.generatedAt))} ${copy.source}`;
  }

  /** Cards, chart and tables follow the calendar: a day shows its hours, a week or month its days. */
  function paintRange() {
    const agents = visibleAgents();
    const empty = !agents.length;
    // A single day reads better by hour; every source with per-step times is drawn.
    const hourly = !empty && Boolean(state.range) && state.range[0] === state.range[1];
    $('usageCalendar').hidden = empty;
    $('dailyCard').hidden = empty;
    $('dailyWrap').hidden = hourly;
    $('dailyLegend').hidden = hourly;
    $('hourlyWrap').hidden = !hourly;
    $('hourlyLegend').hidden = !hourly;
    $('dailyTitle').textContent = hourly ? `${t('usage_day')} · ${dateLabel(state.range[0])}`
      : presetOf(state.range) === 'week' ? t('usage_week')
        : presetOf(state.range) === 'month' ? t('usage_month') : t('daily_title');
    $('spenders').hidden = empty;
    $('agentDetails').hidden = empty;
    if (hourly) paintHourly();
    else if (!empty) paintDaily();
    paintSpenders();
  }

  const calendar = createCalendar({
    root: $('usageCalendar'),
    days: dailyWork(visibleRows()),
    countText: (n) => `${short(n)} ${t('work_tokens').toLowerCase()}`,
    titleText: () => t('cal_title'),
    yearText: (total, year) => fill(t('cal_year'), { total: `<b>${short(total)}</b>`, year }),
    hintText: () => t('cal_hint'),
    onSelect: (range, from) => {
      // Re-renders report the block again (or nothing): only the user moves the range.
      if (from === 'render') return;
      state.range = range;
      paintRange();
    },
    storageKey: 'usageCalendar',
  });
  // Start with the block the presets show, so the grid and the chart agree on load.
  const startPreset = presetOf(state.range);
  if (startPreset && startPreset !== 'all') calendar.selectPeriod(startPreset);
  function choosePeriod(period) {
    if (period === 'all') {
      calendar.selectAll();
      state.range = null;
      paintRange();
      return;
    }
    state.range = presetRange(period);
    calendar.selectPeriod(period);
  }
  $('by').addEventListener('change', () => { state.by = $('by').value; paintRange(); });
  $('metric').addEventListener('change', () => { state.metric = $('metric').value; paintRange(); });
  document.addEventListener('click', (event) => {
    if (!openMenu || openMenu.menu.contains(event.target) || openMenu.button.contains(event.target)) return;
    closeMenus();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !openMenu) return;
    const button = openMenu.button;
    closeMenus();
    button.focus();
  });
  translate();
  let shownSystem = shellSystem();
  initShell({ tab: 'ia', stamp: stampText, onLang: (next) => {
    state.lang = next;
    const changed = shownSystem !== shellSystem();
    shownSystem = shellSystem();
    // Another calendar has other weeks: go back to the current one.
    if (changed) state.range = presetRange('week');
    translate();
    if (changed) choosePeriod('week');
  } });
  document.addEventListener('visibilitychange', refreshVisibleLimits);
  window.setInterval(refreshVisibleLimits, 60_000);
  refreshVisibleLimits();
})();
