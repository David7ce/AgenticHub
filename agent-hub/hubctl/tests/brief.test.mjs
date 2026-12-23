import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { gatherBrief, briefProject, parseWatchList, renderBrief, MAX_LINES } from "../commands/brief.mjs";

test("parseWatchList skips comments and resolves relative paths", () => {
  const rows = parseWatchList("# c\n\nfoo\n", join(tmpdir(), "base"));
  assert.equal(rows.length, 1);
  assert.ok(rows[0].endsWith("foo"));
});

test("gatherBrief + renderBrief stay within the line budget and report dirty repos", () => {
  const root = mkdtempSync(join(tmpdir(), "brief-"));
  mkdirSync(join(root, "working"));
  const open = Array.from({ length: 80 }, (_, i) => `### Proyecto ${i}\n\n- **Prioridad:** P2 — algo.\n`).join("\n");
  writeFileSync(join(root, "working", "ROADMAP.md"),
    `# R\n\n${open}\n### Urgente\n\n- **Prioridad:** P0 — entregar hoy.\n- **Dueño:** subirlo.\n`);
  const brief = gatherBrief({
    root,
    stateDir: root,
    dirty: (dir) => ({ dir, name: "AgentHub", missing: false, changed: 3 }),
  });
  const text = renderBrief(brief);
  const lines = text.split("\n");
  assert.ok(lines.length <= MAX_LINES, `${lines.length} lines`);
  assert.match(text, /AgentHub \(3\)/);
  assert.match(text, /trabajo abierto.*\n {2}P0 Urgente \[dueño\]: entregar hoy\./);
  assert.match(text, /proyectos más en ROADMAP/);
});

test("brief on a real git repo counts uncommitted files", () => {
  const root = mkdtempSync(join(tmpdir(), "brief-git-"));
  spawnSync("git", ["-C", root, "init", "-q"]);
  writeFileSync(join(root, "a.txt"), "x");
  const brief = gatherBrief({ root, stateDir: root });
  assert.equal(brief.repos[0].changed, 1);
  assert.equal(brief.projects, null);
  assert.match(renderBrief(brief), /no hay working\/ROADMAP\.md/);
  assert.match(briefProject("x", { stateDir: root }), /No hay proyectos/);
  mkdirSync(join(root, "working"));
  writeFileSync(join(root, "working", "ROADMAP.md"), "");
  const empty = gatherBrief({ root, stateDir: root });
  assert.match(renderBrief(empty), /ninguno en working\/ROADMAP\.md/);
});
