// model.mjs — ROADMAP.md as columns (`##` sections) and cards, without losing a byte.
// A card is a `### Title` block or, in the sections written as lists, a top-level bullet.
// Every card keeps its raw text, so serialize(parse(x)) === x.

const SECTION = /^## /;
const HEADING = /^### /;
const BULLET = /^[-*] /;
const CONTINUATION = /^(\s+\S|\s*$)/;
// The sala de control reads these two as lists, and every other column as `###` projects.
const LISTED = /^## (ideas|algún día|hecho)/i;
const kindOf = (section) => (LISTED.test(section.heading) ? 'bullet' : 'heading');

export function parse(markdown) {
  const lines = markdown.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const doc = { eol: markdown.includes('\r\n') ? '\r\n' : '\n', head: '', sections: [] };
  let section = null;
  let card = null;
  for (const line of lines) {
    if (SECTION.test(line)) {
      section = { heading: line, intro: '', cards: [] };
      doc.sections.push(section);
      card = null;
    } else if (!section) doc.head += line;
    else if (HEADING.test(line)) section.cards.push((card = { kind: 'heading', raw: line }));
    else if (BULLET.test(line) && card?.kind !== 'heading') section.cards.push((card = { kind: 'bullet', raw: line }));
    else if (card && (card.kind === 'heading' || CONTINUATION.test(line))) card.raw += line;
    else {
      card = null;
      section.intro += line;
    }
  }
  return doc;
}

export const serialize = (doc) => doc.head + doc.sections.map((s) => s.heading + s.intro + s.cards.map((c) => c.raw).join('')).join('');

/** What the page shows and edits: the title line and the rest of the card. */
export function fields({ kind, raw }) {
  const text = raw.replace(/\r\n/g, '\n').replace(/\s+$/, '');
  if (kind === 'heading') {
    const [first, ...rest] = text.split('\n');
    return { title: first.replace(HEADING, ''), body: rest.join('\n').replace(/^\n+/, '') };
  }
  const flat = text.replace(BULLET, '');
  const bold = /^\*\*(.+?):?\*\*:?\s*([\s\S]*)$/.exec(flat);
  return bold ? { title: bold[1], body: bold[2].replace(/\n\s+/g, '\n') } : { title: flat.replace(/\n\s+/g, ' '), body: '' };
}

function build(kind, title, body, eol) {
  const name = String(title ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (!name) throw new Error('El título está vacío.');
  const text = String(body ?? '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
  // A `##` or `###` line in a body would open another column or card.
  if (/^#{1,3} /m.test(text)) throw new Error('El texto no puede tener líneas que empiecen por #, ## o ###.');
  const lines =
    kind === 'heading'
      ? [`### ${name}`, ...(text ? ['', text] : []), '']
      : [`- **${name}${text ? ':' : ''}**${text ? `${/^[-*] /.test(text) ? '\n' : ' '}${text}`.replace(/\n/g, '\n  ') : ''}`];
  return `${lines.join('\n')}\n`.replace(/\n/g, eol);
}

const trim = (text) => text.replace(/\s+$/, '');

/** Lays out one touched column again; the columns nobody touched keep their bytes. */
function layout(section, { eol, sections }) {
  const of = (kind) => section.cards.filter((c) => c.kind === kind);
  const bullets = of('bullet');
  const blocks = [
    trim(section.intro).replace(/^(\s*\r?\n)+/, ''),
    bullets.map((c) => trim(c.raw)).join(section.loose ? eol + eol : eol),
    ...of('heading').map((c) => trim(c.raw))
  ].filter(Boolean);
  const last = section === sections.at(-1);
  section.heading = trim(section.heading) + eol;
  section.intro = blocks.length ? eol : '';
  section.cards = [{ kind: 'block', raw: blocks.join(eol + eol) + (blocks.length ? eol : '') + (last ? '' : eol) }];
}

const at = (doc, section, card) => {
  const found = doc.sections[section]?.cards[card];
  if (!found) throw new Error('Esa tarjeta ya no existe.');
  return found;
};

/** Bullets go before headings: a bullet after a `###` would become part of it. */
function insert(section, card, index) {
  const bullets = section.cards.filter((c) => c.kind === 'bullet').length;
  const [low, high] = card.kind === 'bullet' ? [0, bullets] : [bullets, section.cards.length];
  section.cards.splice(Math.min(Math.max(index ?? high, low), high), 0, card);
}

/** One change to the Markdown; returns the new Markdown. */
export function apply(markdown, op) {
  const doc = parse(markdown);
  const target = doc.sections[op.to ?? op.section];
  if (!target) throw new Error('Esa columna no existe.');
  // A list written with blank lines between bullets stays that way.
  for (const s of doc.sections)
    s.loose = s.cards.filter((c) => c.kind === 'bullet').slice(0, -1).some((c) => /\n[ \t]*\r?\n$/.test(c.raw));
  if (op.type === 'add') {
    const kind = kindOf(target);
    insert(target, { kind, raw: build(kind, op.title, op.body, doc.eol) });
  } else if (op.type === 'edit') {
    const card = at(doc, op.section, op.card);
    card.raw = build(card.kind, op.title, op.body, doc.eol);
  } else if (op.type === 'move') {
    const card = at(doc, op.section, op.card);
    doc.sections[op.section].cards.splice(op.card, 1);
    const kind = op.to === op.section ? card.kind : kindOf(target);
    if (kind !== card.kind) {
      const { title, body } = fields(card);
      card.raw = build(kind, title, body, doc.eol);
      card.kind = kind;
    }
    insert(target, card, op.index);
  } else if (op.type === 'delete') {
    at(doc, op.section, op.card);
    target.cards.splice(op.card, 1);
  } else throw new Error('Operación desconocida.');
  for (const index of new Set([op.section, op.to].filter((i) => i !== undefined))) layout(doc.sections[index], doc);
  return serialize(doc);
}

export const view = (markdown) =>
  parse(markdown).sections.map((s) => ({ title: s.heading.replace(SECTION, '').trim(), cards: s.cards.map(fields) }));
