// notes.mjs — the one reader of the working notes (ROADMAP, HANDOFF, JOURNAL).
//
// The Markdown files are the source of truth; this only finds the part that matters,
// so an agent reads one project instead of everything. Pure: callers read the files.

const lines = (markdown) => String(markdown ?? "").split(/\r?\n/);
const plain = (text) => text
  .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
  .replace(/[`*]/g, "")
  .replace(/\s+/g, " ")
  .trim();
const fold = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

// Only a date said to be a deadline is one: "vivo desde 2026-11-28" is not.
const DEADLINE = /\b(?:antes del?|hasta(?: el)?|vence(?: el)?|cierre(?: el)?|fecha(?: límite)?)\s*:?\s+(\d{4}-\d{2}-\d{2})\b/i;

/** Up to the first full stop that ends a sentence. */
function firstSentence(text) {
  return /^(.*?[^\s.]\.)(?=\s+[\p{Lu}\d]|$)/u.exec(text)?.[1] ?? text;
}

/** Top-level bullets with their continuation lines joined, and the `##` heading above each. */
function bullets(markdown) {
  const out = [];
  let heading = "";
  let open = false;
  for (const line of lines(markdown)) {
    if (/^#/.test(line)) {
      heading = line.replace(/^#+\s*/, "");
      open = false;
    } else if (/^[-*]\s+/.test(line)) {
      out.push({ heading, text: line.trim() });
      open = true;
    } else if (!line.trim()) open = false;
    else if (open) out.at(-1).text += ` ${line.trim()}`;
  }
  return out;
}

/** Every open `### Project` of the roadmap (not those under `## Archivado`), most urgent first; the file's order breaks ties. */
export function parseRoadmap(markdown) {
  const projects = [];
  let current = null;
  let archived = false;
  for (const line of lines(markdown)) {
    const section = /^##\s+(.+)$/.exec(line);
    if (section) archived = /^archivad/i.test(section[1]);
    const title = /^###\s+(.+)$/.exec(line);
    if (title && archived) current = null;
    else if (title) {
      const [, name, path] = /^(.*?)\s*(?:\(`([^`]+)`\))?\s*$/.exec(title[1]);
      current = { name: plain(name), path: path ?? null, body: [] };
      projects.push(current);
    } else if (/^#{1,2}\s/.test(line)) current = null;
    else if (current) current.body.push(line);
  }
  return projects.map(({ name, path, body }) => {
    const text = body.join("\n").trim();
    const items = bullets(text);
    const raw = items.find((b) => /^[-*]\s+\*\*Prioridad:\*\*/.test(b.text))?.text.replace(/^[-*]\s+\*\*Prioridad:\*\*\s*/, "") ?? "";
    const priority = /^P\d/.exec(raw)?.[0] ?? null;
    const reason = plain(raw.replace(/^P\d\s*[—.:-]*\s*/, ""));
    return {
      name,
      path,
      priority,
      summary: firstSentence(reason),
      due: DEADLINE.exec(reason)?.[1] ?? null,
      ownerSteps: items.filter((b) => /^[-*]\s+\*\*Dueño:\*\*/.test(b.text)).length,
      body: text,
    };
  }).sort((a, b) => (a.priority ?? "P9").localeCompare(b.priority ?? "P9"));
}

/**
 * What the notes say about one project: `{ match }`, or `{ options }` when the name
 * fits none or several. HANDOFF and JOURNAL bullets belong to a project when their
 * bold lead names it; HANDOFF's "Ahora" names it in its text.
 */
export function projectNotes({ roadmap, handoff, journal } = {}, query) {
  const projects = parseRoadmap(roadmap);
  const wanted = fold(query);
  const exact = projects.filter((p) => fold(p.name) === wanted);
  const found = exact.length ? exact : projects.filter((p) => wanted && fold(p.name).includes(wanted));
  if (found.length !== 1) return { options: (found.length ? found : projects).map((p) => p.name) };
  const [project] = found;
  const name = fold(project.name);
  const lead = (text) => fold(/^[-*]\s+\*\*(.+?)\*\*/.exec(text)?.[1]);
  const mine = (b) => lead(b.text).includes(name);
  return {
    match: {
      project,
      handoff: bullets(handoff)
        .filter((b) => mine(b) || (lead(b.text) === "ahora:" && fold(b.text).includes(name)))
        .map((b) => b.text),
      journal: bullets(journal).filter(mine).slice(0, 5).map((b) => `${b.heading} ${b.text.replace(/^[-*]\s+/, "")}`),
    },
  };
}

export function renderProjectNotes({ match, options }) {
  if (!match) {
    return options.length
      ? `Ningún proyecto único con ese nombre. Opciones: ${options.join(" · ")}`
      : "No hay proyectos en working/ROADMAP.md.";
  }
  const { project, handoff, journal } = match;
  const out = [`### ${project.name}${project.path ? ` (${project.path})` : ""}`, "", project.body];
  if (handoff.length) out.push("", "HANDOFF:", ...handoff);
  if (journal.length) out.push("", "JOURNAL:", ...journal.map((line) => `- ${line}`));
  return out.join("\n");
}
