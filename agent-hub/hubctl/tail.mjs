/**
 * Pure pieces of `hubctl tail`: turn transcript records into readable lines and
 * decide which session a target names. No I/O here, so the tests need no files
 * beyond what they pass in.
 *
 * Transcripts are written by acp/transcript.mjs and are already redacted at
 * write time; this only formats them.
 */

/** Titles an ACP adapter sends before it knows the real command or path. */
const GENERIC_TITLES = new Set(["", "shell", "bash", "read", "edit", "write", "glob", "grep", "list", "task", "fetch", "webfetch", "todowrite", "todoread"]);

const KIND_ICON = { read: "·", edit: "✎", delete: "✎", move: "✎", execute: "$", search: "?", fetch: "↓", think: "…", other: "•" };

const isGeneric = (title) => GENERIC_TITLES.has(String(title).toLowerCase());

/**
 * A path shown relative to the run's folder (`base`) or to its agent worktree;
 * other paths as they are.
 */
export function shortPath(path, base = "") {
  const text = String(path ?? "");
  const norm = (p) => String(p).replace(/[\\/]+/g, "/").replace(/\/$/, "");
  if (base) {
    const b = norm(base);
    const p = norm(text);
    if (p.toLowerCase() === b.toLowerCase()) return ".";
    if (p.toLowerCase().startsWith(`${b.toLowerCase()}/`)) return p.slice(b.length + 1);
    // A run in an agent worktree that touches the main checkout of the same
    // repo has left its isolation: say so, so it stands out on the desk.
    const at = b.toLowerCase().indexOf("/.git/agent-worktrees/");
    if (at > 0) {
      const root = b.slice(0, at);
      if (p.toLowerCase().startsWith(`${root.toLowerCase()}/`)) return `[main] ${p.slice(root.length + 1)}`;
    }
  }
  const parts = text.split(/[\\/]+/);
  const at = parts.indexOf("agent-worktrees");
  return at >= 0 && parts.length > at + 2 ? parts.slice(at + 2).join("/") : text;
}

const describe = (call, base) => {
  const path = call.path ? shortPath(call.path, base) : "";
  if (call.title && !isGeneric(call.title)) return path && !call.title.includes(path) ? `${call.title} · ${path}` : call.title;
  return [call.title || call.kind || "tool", path].filter(Boolean).join(" ");
};

const clock = (iso) => (typeof iso === "string" && iso.length >= 19 ? iso.slice(11, 19) : "--:--:--");
const oneLine = (text, max) => {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/**
 * A stateful formatter: tool calls arrive as several updates (pending, the real
 * title, completed), and text arrives in chunks in older transcripts. It keeps
 * just enough state to print each call once, with its best title, and to mark
 * failures. `push(record)` returns zero or more line objects.
 */
export function createFormatter({ width = 120, liveText = false, base = "" } = {}) {
  const calls = new Map(); // id -> { title, kind, printed, failed }
  let text = "";
  let textAt = null;

  const flushText = () => {
    if (!text.trim()) { text = ""; return []; }
    const out = [{ t: textAt, type: "text", text: oneLine(text, width) }];
    text = "";
    return out;
  };

  function push(record) {
    if (!record || typeof record !== "object") return [];
    const t = record.t ?? null;
    switch (record.kind) {
      case "text":
        // A followed live run already showed its text as it streamed (inflight
        // recentText); the copy written at the stop is not repeated.
        if (liveText) return [];
        if (!text) textAt = t;
        text += record.text ?? "";
        return [];
      case "prompt":
        return [...flushText(), { t, type: "prompt", text: oneLine(record.text, width) }];
      case "stop":
        return [...flushText(), { t, type: "stop", text: oneLine(record.reason ?? record.stopReason ?? record.text ?? "end", 60) }];
      case "permission":
        return [...flushText(), {
          t, type: "permission",
          text: oneLine(`${record.title || "permission requested"}${record.decision ? ` → ${record.decision}` : ""}`, width),
        }];
      case "usage":
        return record.cost == null ? [] : [{ t, type: "usage", text: `cost $${Number(record.cost).toFixed(4)}` }];
      case "tool": {
        const id = record.id || `anon-${t}`;
        const call = calls.get(id) ?? { title: "", kind: "", path: "", printed: false, failed: false };
        calls.set(id, call);
        const title = String(record.title ?? "");
        if (title && (!call.title || isGeneric(call.title))) call.title = title;
        if (record.toolKind) call.kind = record.toolKind;
        if (record.path) call.path = String(record.path);
        const status = record.status;
        // A command's real title (the command line) arrives after a generic
        // "shell"; its path is only a working directory, so wait for the title.
        const specific = (call.title && !isGeneric(call.title)) || (call.path && call.kind !== "execute");
        const out = [];
        // Print once the call has a real title or a path, or when it finishes without either.
        if (!call.printed && (specific || status === "completed" || status === "failed")) {
          call.printed = true;
          out.push(...flushText(), { t, type: "tool", kind: call.kind || "other", text: oneLine(describe(call, base), width) });
        }
        if (status === "failed" && !call.failed) {
          call.failed = true;
          out.push({ t, type: "failed", text: oneLine(describe(call, base), width) });
        }
        if (status === "completed" || status === "failed") calls.delete(id);
        return out;
      }
      default:
        return [];
    }
  }

  return { push, flush: flushText };
}

const COLORS = { prompt: "36", text: "0", tool: "2", failed: "31", stop: "32", permission: "33", usage: "35" };
const LABEL_COLORS = ["36", "35", "33", "34", "32", "96"];

/** One printable line. `label` prefixes it when several sessions share a pane. */
export function renderLine(line, { color = true, label = null, labelIndex = 0 } = {}) {
  const paint = (code, s) => (color && code !== "0" ? `\x1b[${code}m${s}\x1b[0m` : s);
  const icon = line.type === "tool" ? (KIND_ICON[line.kind] ?? "•")
    : { prompt: "▶", text: "»", failed: "✗", stop: "■", permission: "!", usage: "∑" }[line.type] ?? " ";
  const head = paint("2", clock(line.t));
  const tag = label ? ` ${paint(LABEL_COLORS[labelIndex % LABEL_COLORS.length], `[${label}]`)}` : "";
  return `${head}${tag} ${paint(COLORS[line.type] ?? "0", `${icon} ${line.text}`)}`;
}

/** Short label for a session: agent plus the repo folder (worktree parents skipped). */
export function sessionLabel({ agent, cwd, projectCwd }) {
  // Read-only runs work in a temporary copy; projectCwd names the real tree.
  const parts = String(projectCwd || cwd || "").split(/[\\/]+/).filter(Boolean);
  const wt = parts.indexOf(".git");
  const repo = wt > 0 ? parts[wt - 1] : parts[parts.length - 1];
  return [agent, repo].filter(Boolean).join(":") || "session";
}

const samePath = (a, b) => String(a ?? "").replace(/[\\/]+/g, "/").toLowerCase() === String(b ?? "").replace(/[\\/]+/g, "/").toLowerCase();

/**
 * Which sessions to follow.
 *   target undefined   -> the newest active run (or, with none, the newest transcript)
 *   "t-..."            -> that task: its active run, else its last logged run
 *   digits             -> the active run with that pid
 *   anything else      -> a session id
 * `inflight` are the hub's inflight records, `runs` parsed runs.jsonl rows,
 * `tasks` task rows (id, worktree), `newest` the newest transcript session id.
 */
export function resolveTargets({ target, all = false, inflight = [], runs = [], tasks = [], newest = null }) {
  // A run whose pid is known dead left its inflight file behind; it is not live.
  const live = inflight.filter((row) => row.sessionId && row.alive !== false);
  const fromRow = (row) => ({ sessionId: row.sessionId, label: sessionLabel(row), live: true, cwd: row.cwd ?? "" });
  if (all) return live.map(fromRow);
  if (!target) {
    const latest = [...live].sort((a, b) => String(b.started).localeCompare(String(a.started)))[0];
    if (latest) return [fromRow(latest)];
    return newest ? [{ sessionId: newest, label: "latest", live: false }] : [];
  }
  if (/^t-/.test(target)) {
    const task = tasks.find((row) => row.id === target);
    const running = task && live.find((row) => samePath(row.cwd, task.worktree));
    if (running) return [fromRow(running)];
    const logged = [...runs].reverse().find((row) => row.taskId === target && row.sessionId);
    if (logged) return [{ sessionId: logged.sessionId, label: sessionLabel(logged), live: false, cwd: logged.cwd ?? "" }];
    throw new Error(`no run found for task ${target}`);
  }
  if (/^\d+$/.test(target)) {
    const row = live.find((r) => String(r.pid) === target);
    if (!row) throw new Error(`no active run with pid ${target}`);
    return [fromRow(row)];
  }
  const row = live.find((r) => r.sessionId === target);
  return [row ? fromRow(row) : { sessionId: target, label: target.slice(0, 12), live: false }];
}

/**
 * Split appended bytes into complete JSONL records, keeping a trailing partial
 * line for the next read. Returns { records, rest }.
 */
export function splitRecords(pending, chunk) {
  const lines = (pending + chunk).split("\n");
  const rest = lines.pop() ?? "";
  const records = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try { records.push(JSON.parse(line)); } catch { /* a torn line from an old writer */ }
  }
  return { records, rest };
}

/**
 * New text between two snapshots of a run's redacted text tail (inflight
 * `recentText`, the last ~600 characters). Returns what was appended, or the
 * whole current tail after a gap when the two windows no longer overlap.
 */
export function textDelta(previous, current) {
  const prev = String(previous ?? "");
  const cur = String(current ?? "");
  if (!cur || cur === prev) return "";
  if (!prev) return cur;
  if (cur.startsWith(prev)) return cur.slice(prev.length);
  for (const size of [120, 60, 30]) {
    if (prev.length < size) continue;
    const anchor = prev.slice(-size);
    const at = cur.lastIndexOf(anchor);
    if (at >= 0) return cur.slice(at + anchor.length);
  }
  return `… ${cur}`;
}
