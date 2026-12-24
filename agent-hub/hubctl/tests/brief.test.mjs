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

test("brief reports commits that were not pushed, apart from uncommitted files", () => {
  const base = mkdtempSync(join(tmpdir(), "brief-ahead-"));
  const remote = join(base, "remote.git");
  const root = join(base, "work");
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", "-c", "core.hooksPath=", ...args], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  git("init", "-q", "--bare", remote);
  git("clone", "-q", remote, root);
  git("-C", root, "commit", "-q", "--allow-empty", "-m", "one");
  git("-C", root, "push", "-q", "-u", "origin", "HEAD");
  assert.doesNotMatch(renderBrief(gatherBrief({ root, stateDir: root })), /sin push/);
  git("-C", root, "commit", "-q", "--allow-empty", "-m", "two");
  const brief = gatherBrief({ root, stateDir: root });
  assert.equal(brief.repos[0].changed, 0);
  assert.equal(brief.repos[0].ahead, 1);
  assert.match(renderBrief(brief), /repos sin push: work \(1\)/);
});

test("brief warns while a folder listed in working/renames.txt still has its old name", () => {
  const base = mkdtempSync(join(tmpdir(), "brief-rename-"));
  const root = join(base, "hub");
  mkdirSync(join(root, "working"), { recursive: true });
  writeFileSync(join(root, "working", "renames.txt"), "# old => new\nuser/Old => user/New\nuser/Gone => user/Else\n");
  const text = () => renderBrief(gatherBrief({ root, stateDir: root }));
  assert.doesNotMatch(text(), /renombrar/);
  mkdirSync(join(base, "user", "Old"), { recursive: true });
  assert.match(text(), /por renombrar: user\/Old => user\/New/);
  assert.doesNotMatch(text(), /user\/Gone/);
});
