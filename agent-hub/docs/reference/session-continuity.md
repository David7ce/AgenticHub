# Session continuity

STATUS: active

This folder documents the **convention**, not the content. AgentHub's own
working notes are personal and live under `workspaces-panel/working/`, a nested private repo —
so a fork clones this explainer but none of the owner's state.

## The notes (in `workspaces-panel/working/`, private, never published)

- `workspaces-panel/working/ROADMAP.md` — the only roadmap: open work, its state and its
  priority (P0 blocks revenue or has a date; P1 is the main product; P2 planned; P3
  parked). One P0 at a time; finished items are deleted.
- `workspaces-panel/working/HANDOFF.md` — how to start: pending items, ports, environment and
  rules. Short; it is not a log.
- `workspaces-panel/working/JOURNAL.md` — newest first, one line per day, trimmed weekly.

Chat history is **not** shared between harnesses (Claude Code, OpenCode, Codex, …);
a session that dies mid-task leaves its context in a transcript the next harness
cannot read. These three files are how it picks up where the last one stopped.

## Reading them without spending context

All readers share `agent-hub/notes.mjs`; the Markdown files stay the only source.

- `hubctl brief` lists the open projects of the roadmap, the most urgent first.
- `hubctl brief --project NAME` (MCP: `brief` with `project`) prints only that project's
  roadmap block, how to start it and its last journal lines. Part of the name is
  enough; an ambiguous one lists the options.
- `hubctl search` covers the three notes; `hubctl doctor` warns about more than one P0
  and about deadlines that have passed, written as `antes del 2026-12-01`, `hasta`,
  `vence` or `cierre` plus an ISO date.

## For a project repo

A project repo keeps its `AGENTS.md` (entry point) and its own `README`/`docs`. It has
no HANDOFF or JOURNAL of its own: open work goes to the central `ROADMAP.md` and one
line to the `JOURNAL.md`.
