import test from "node:test";
import assert from "node:assert/strict";
import { parseRoadmap, projectNotes, renderProjectNotes } from "../../notes.mjs";

const ROADMAP = [
  "# ROADMAP",
  "",
  "## Mejoras",
  "",
  "### Alfa Uno (`code\\alfa`)",
  "",
  "- **Prioridad:** P2 — visor local. Segunda frase.",
  "- **Siguiente:** una cosa",
  "  que sigue en otra línea.",
  "",
  "## Prioritario",
  "",
  "### Beta (`code\\beta`)",
  "",
  "- **Prioridad:** P0 — entregar **antes del 2026-12-01**; sin falta.",
  "- **Dueño:** probarlo.",
  "",
  "### Alfa Dos",
  "",
  "- **Prioridad:** P2.",
].join("\n");
const HANDOFF = "# Handoff\n\n- **Ahora:** P0 Beta: `npm run dev`.\n- **Alfa Uno:** puerto 5201.\n- **Otros:** nada.\n";
const JOURNAL = "# Journal\n\n## 2026-11-30\n\n- **Beta:** hoy.\n- **Alfa Uno:** otra.\n\n## 2026-11-29\n\n- **Beta, perfiles:** ayer.\n";

test("parseRoadmap reads every project, most urgent first, whatever the line endings", () => {
  const projects = parseRoadmap(ROADMAP);
  assert.deepEqual(projects.map((p) => [p.name, p.priority]), [["Beta", "P0"], ["Alfa Uno", "P2"], ["Alfa Dos", "P2"]]);
  const [beta, uno, dos] = projects;
  assert.equal(beta.path, "code\\beta");
  assert.equal(beta.summary, "entregar antes del 2026-12-01; sin falta.");
  assert.equal(beta.due, "2026-12-01");
  assert.equal(beta.ownerSteps, 1);
  assert.equal(uno.summary, "visor local.");
  assert.equal(uno.ownerSteps, 0);
  assert.match(uno.body, /que sigue en otra línea/);
  assert.doesNotMatch(uno.body, /Beta/);
  assert.equal(dos.summary, "");
  assert.equal(dos.path, null);
  assert.deepEqual(parseRoadmap(ROADMAP.replaceAll("\n", "\r\n")), projects);
  assert.deepEqual(parseRoadmap(""), []);
  assert.deepEqual(parseRoadmap(null), []);
});

test("projectNotes returns only what belongs to that project", () => {
  const notes = { roadmap: ROADMAP, handoff: HANDOFF, journal: JOURNAL };
  const { match } = projectNotes(notes, "beta");
  assert.equal(match.project.name, "Beta");
  assert.deepEqual(match.handoff, ["- **Ahora:** P0 Beta: `npm run dev`."]);
  assert.deepEqual(match.journal, ["2026-11-30 **Beta:** hoy.", "2026-11-29 **Beta, perfiles:** ayer."]);
  const text = renderProjectNotes({ match });
  assert.match(text, /### Beta/);
  assert.doesNotMatch(text, /Alfa|5201/);
});

test("an ambiguous or unknown name lists the options instead of guessing", () => {
  const notes = { roadmap: ROADMAP, handoff: HANDOFF, journal: JOURNAL };
  assert.deepEqual(projectNotes(notes, "ALFA").options, ["Alfa Uno", "Alfa Dos"]);
  assert.deepEqual(projectNotes(notes, "nada").options, ["Beta", "Alfa Uno", "Alfa Dos"]);
  assert.equal(projectNotes(notes, "alfa únó").match.project.name, "Alfa Uno");
  assert.match(renderProjectNotes(projectNotes(notes, "ALFA")), /Alfa Uno/);
  assert.deepEqual(projectNotes({}, "x"), { options: [] });
  assert.match(renderProjectNotes({ options: [] }), /ROADMAP/);
});

test("parseRoadmap leaves out what is under Archivado", () => {
  const projects = parseRoadmap("## Activo\n\n### Uno\n\n- algo\n\n## Archivado\n\n### Viejo\n\n- nada\n");
  assert.deepEqual(projects.map((p) => p.name), ["Uno"]);
});
