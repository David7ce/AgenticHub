// chart.js — the stacked columns of the IA page: one per day or hour, one fill per series.

/**
 * `series` is `[{ key, name, color }]` in drawing order; `values[i][key]` is the amount of
 * a series in `keys[i]`. `tip(entry, key, item, value)` is the text of one fill.
 */
function drawUsageChart(svg, { keys, values, series, label, emptyText, tip, keyLabel }) {
  const [width, height, left, right, top, bottom] = [960, 286, 66, 18, 18, 42];
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const add = (tag, attrs, text) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
    if (text !== undefined) node.textContent = text;
    svg.append(node);
    return node;
  };
  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'chart');
  svg.setAttribute('aria-label', label);
  const totals = values.map((entry) => series.reduce((sum, { key }) => sum + (entry[key] || 0), 0));
  const maximum = Math.max(1, ...totals);
  const axis = (value) => top + plotHeight - (value / maximum) * plotHeight;
  for (let step = 0; step <= 4; step += 1) {
    const value = maximum * step / 4;
    add('line', { x1: left, x2: width - right, y1: axis(value), y2: axis(value), class: 'grid-line' });
    add('text', { x: left - 9, y: axis(value) + 3, class: 'axis-label', 'text-anchor': 'end' }, shortTokens(value));
  }
  if (!totals.some((total) => total > 0)) {
    add('text', { x: width / 2, y: height / 2, class: 'axis-label', 'text-anchor': 'middle' }, emptyText);
    return;
  }
  const slot = plotWidth / keys.length;
  const barWidth = Math.min(36, slot * .58);
  const every = Math.ceil(keys.length / 12);
  keys.forEach((key, index) => {
    const center = left + slot * index + slot / 2;
    let stacked = 0;
    for (const item of series) {
      const value = values[index][item.key] || 0;
      if (!value) continue;
      const y = axis(stacked + value);
      // A 2px gap keeps two neighbouring fills apart whatever their colours.
      const size = Math.max(1, axis(stacked) - y - (stacked ? 2 : 0));
      const text = tip(values[index], key, item, value);
      const rect = add('rect', { x: center - barWidth / 2, y, width: barWidth, height: size, rx: Math.min(3, size / 2),
        fill: item.color, class: 'bar', tabindex: 0, role: 'img', 'aria-label': text });
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = text;
      rect.append(title);
      stacked += value;
    }
    if (index % every === 0) add('text', { x: center, y: height - 17, class: 'bar-label' }, keyLabel(key));
  });
}
