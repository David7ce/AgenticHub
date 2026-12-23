import test from "node:test";
import assert from "node:assert/strict";

import { buildDraft, insertEntry, parseMarker } from "../commands/wrap.mjs";

test("parseMarker reads time and hash, and rejects garbage", () => {
  assert.deepEqual(parseMarker("2026-11-10T10:00:00.000Z\nabc1234\n"), { time: "2026-11-10T10:00:00.000Z", hash: "abc1234" });
  assert.equal(parseMarker("nope"), null);
  assert.equal(parseMarker(""), null);
});

test("buildDraft lists commits and dirty repos", () => {
  const draft = buildDraft({
    now: new Date("2026-11-10T20:30:00Z"),
    commits: [{ hash: "3b8b848", subject: "acp: split" }, { hash: "c0b1260", subject: "chatmgr: fix" }],
    dirty: [{ name: "AgentHub", changed: 2 }, { name: "Clean", changed: 0 }],
  });
  assert.match(draft, /^## 2026-11-10 \(20:30\) — TITLE/);
  assert.match(draft, /`3b8b848` acp: split/);
  assert.match(draft, /AgentHub \(2\)/);
  assert.doesNotMatch(draft, /Clean/);
  assert.match(buildDraft({ now: new Date(), commits: [], dirty: [] }), /none since the last wrap/);
});

test("insertEntry puts the entry under the title and keeps CRLF", () => {
  const out = insertEntry("# Journal\r\n\r\n## viejo\r\ntexto\r\n", "## nuevo\n- a");
  assert.equal(out, "# Journal\r\n\r\n## nuevo\r\n- a\r\n\r\n## viejo\r\ntexto\r\n");
});
