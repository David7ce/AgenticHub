# Operating instructions for AI agents working in this directory

For you, the agent — Claude Code, Codex, OpenCode or any other. If you are a
human, read [`README.md`](README.md) and [`agent-hub/README.md`](agent-hub/README.md).

## What this directory is

AgenticHub is the **control room** for this machine's agent workspace. This folder
is one **public** repository (`David7ce/AgenticHub`) with two parts, plus the
launcher files agents and editors read from here (`AGENTS.md`, `CLAUDE.md`,
`.claude/`, `.vscode/`). The only private part,
`workspaces-dashboard/working/`, is a separate nested repository that the public one ignores.

- [`agent-hub/`](agent-hub/) — session commands (`hubctl brief`, `wrap`, `handoff`, `search`, `device`)
  and the `sbx` setup.
- [`workspaces-dashboard/`](workspaces-dashboard/) — the inventory of repositories under the workspace root
  (generated pages: commit calendar + repo table, AI usage and a glance) and the
  owner's working notes, which stay Markdown.

It is not a general documentation workspace. General notes and research live in the
external vault (`D:\Vaults\Markdown-vault\AI-vault\`); project state lives
in each project repo; scripts and installers live in the toolbox repo.

## Direction

The centre is the panel (repositories, roadmap, handoff) and what the current harness
needs around it. Do not add orchestration; read
[`agent-hub/docs/direction.md`](agent-hub/docs/direction.md) before changing the design.
To pass work to DeepSeek, use the `deepseek` skill in `.claude/skills/`.
Follow [`STANDARDS.md`](STANDARDS.md), the default for all the owner's projects (owner, 2026-12-22).
One exception: this repo has no formatter or linter, because it keeps no npm dependencies;
follow the style of the file you edit (owner, 2026-12-23).

## Before you start

First, on any machine, get the latest state: `git pull --ff-only` here and in
`workspaces-dashboard/working/`. If it cannot fast-forward, say so; do not force it.

0. Run `node agent-hub/hubctl/hubctl.mjs brief` first: uncommitted work and the roadmap's open
   projects in ≤40 lines.
1. Working on one project? `brief --project NAME` prints only its notes; do not read the three
   files whole. They are the source: [`ROADMAP.md`](workspaces-dashboard/working/ROADMAP.md) and its siblings.
2. Touching `agent-hub/`: read [`agent-hub/AGENTS.md`](agent-hub/AGENTS.md). Touching
   `workspaces-dashboard/`: read [`workspaces-dashboard/README.md`](workspaces-dashboard/README.md).
3. Touching a project repo: read **its** `AGENTS.md` first. Open work goes to
   [`workspaces-dashboard/working/ROADMAP.md`](workspaces-dashboard/working/ROADMAP.md),
   with its area, and one line to `JOURNAL.md`; a repo's `docs/agent/` files
   were retired and live in its git history.
4. Do not recreate `categories/` here. The shared engineering standard is
   `STANDARDS.md`; other general docs go to the vault; project docs
   stay with the project.

There is one roadmap (owner, 2026-12-30): `workspaces-dashboard/working/ROADMAP.md`, for this repo
and every other. Do not create a `ROADMAP.md` anywhere else; long detail goes to `working/projects/`.
The private files below hold everything personal and the other projects.

## `workspaces-dashboard/working/` — personal, private

Everything that is the owner's and not the hub itself lives in
[`workspaces-dashboard/working/`](workspaces-dashboard/working/): `ROADMAP.md`, the notes (`HANDOFF.md`,
`JOURNAL.md`) and `git-backup.md`. It is **ignored by the public repo** and is its own
nested git repository with a **private** remote (`David7ce/AgenticHub-private`), so the
notes keep their history and nothing is published. Commit notes from inside
`workspaces-dashboard/working/`, never from the root. The generated `workspaces-dashboard/dist/` is ignored too.
Local **config** that code reads stays next to the code and is ignored, each with a
tracked README to copy from: `workspaces-dashboard/local/` (accounts, roots, config). The root
`opencode.json` is ignored too. Keep personal or machine-specific data out of tracked files: it goes in
`workspaces-dashboard/working/` or in one of those local files.

Keep `workspaces-dashboard/working/ROADMAP.md` current: add what the user mentions and you cannot do now,
keep a blocked item with its blocker spelled out, and delete finished items instead
of leaving them checked off. Closed or parked-for-good work the owner wants to keep in sight goes
under `## Archivado`, in two lines at most; the panel folds it and `hubctl` does not count it.

## Session continuity

Chat history is **not** shared between harnesses; a session that dies mid-task
leaves a transcript the next harness cannot read. So the state goes in three central
files, and nowhere else:

- `workspaces-dashboard/working/ROADMAP.md` — the personal roadmap: open work and its state.
  The column says when (`## Ahora`, 3 at most; `## Pronto`, about 5; `## Algún día`, ideas;
  `## Hecho`, closed work kept in view; job hunting has its own `## Empleo` section) and the title suffix says the area (`### Name — Empleo`,
  `Productos` or `Aficiones`). Order in the column is priority; `**Fecha:** YYYY-MM-DD` only for a
  real date. Finished items are deleted, and so are items with no next action.
- `workspaces-dashboard/working/HANDOFF.md` — how to start: pending items, ports, environment and
  rules. Keep it short; it is not a log.
- `workspaces-dashboard/working/JOURNAL.md` — newest first, one line per day, trimmed weekly. The
  detail lives in git history.

A **project repo** keeps `AGENTS.md` (entry point) and its own `README`/`docs`; it has
no HANDOFF/JOURNAL of its own. If a repo has no `AGENTS.md`, add one.

**One writer per working tree.** Read-only sessions may overlap. Give simultaneous writers
separate git worktrees; nothing enforces it. Never absorb another session's pending work into
a commit without naming it.

## While working

- **`.pen` files (pen.dev) are written as plain JSON, without MCP** and without signing in: use
  `Toolbox/design-art/pen-cli/` (read its README). If the `.pen` extension is a problem (the editor
  overwrites the change or will not open the file), rename it to `.pen.json`; the CLI accepts both.
- `workspaces-dashboard/dist/` is generated: edit `workspaces-dashboard/tool/`, rebuild with
  `node workspaces-dashboard/tool/cli.mjs build`, never hand-edit `dist/`.
- **"¿Qué queda por subir o bajar?":** run `node workspaces-dashboard/tool/cli.mjs status`.
  It lists only the repositories that need something and fetches only those pushed
  since their last fetch; do not walk the tree with `git fetch`, `pull` or `push`.
- **"Actualiza el panel" / refresh the Workspaces panel (Repos + IA + Roadmap):** run
  `node workspaces-dashboard/tool/cli.mjs refresh` from here (costs --write + build), on demand.
  An hourly schedule is optional (`workspaces-dashboard/tool/schedule/`). The panel
  opens from [`workspaces-dashboard/index.html`](workspaces-dashboard/index.html) (Inicio: glance page, generated by `build`; tabs
  Projects, AI Usage, Roadmap); `dist/index.html`, `dist/ai-usage.html`,
  and `dist/roadmap.html` link the shared palette and scripts under `dist/shared/`.
  The Roadmap tab is generated from `working/ROADMAP.md`: the Markdown stays the
  only editable copy that agents read, and the page is rebuilt by `refresh`.
- **"sync-all":** run `pwsh workspaces-dashboard/tool/sync-all.ps1` (`-DryRun` shows the plan): pulls every clone, refreshes stars, regenerates the panel (Repos, AI usage, Roadmap) and prints the brief. It ends by listing the age of the hand-written quota readings (`local/claude-usage.json`, `local/go-usage.json`); the owner supplies those figures (Claude `/usage`, OpenCode Go console) when they see fit or when the panel drifts, so do not ask for them on a timer: only mention a reading whose window has already reset. Nothing runs in the background: readings change when the owner gives a number or at sync time (Claude's also whenever an interactive terminal session renders the status line). Then the agent checks `ROADMAP.md`, `HANDOFF.md` and `JOURNAL.md` against it (hashes, dates, finished items, stale paths), fixes them and commits and pushes the private notes repo. Not the same as `update-all`, which updates system packages.
- `workspaces-dashboard/logs/` is local and never versioned (except its README). `workspaces-dashboard/logs/runs.jsonl` is the
  old hub's run log, which only `hubctl search` still reads; run evidence goes in that
  folder named by task and date, and the
  final evidence goes to the project repo.
- Every subdirectory gets a README saying what it is and which platform or tool it
  assumes, when that matters.
- **Verify before documenting.** Run the command, read the file, open the page. If an
  earlier claim turns out wrong, correct it.
- Keep machine-affecting changes and their rollback in the owning project or
  toolbox task, not here.

## Hard constraints for this control room

- **Delegate only through the skills** in `.claude/skills/`, with their permissions as they
  are. Never widen them to make something work — ask.
- **One writer per tree.** Do not edit a tree while a delegated run is working in it.
- **Do not merge or reset a worker repository** to make a delegation succeed. Report
  the state and ask.
- **Stay in scope.** Work only in the workspaces folder (the parent of this clone) and the vault
  paths named in this file.
  Anything else on the disk is out of scope unless the owner names its path in the
  request; do not browse it to look for context.
- Constraints for other domains (hardware, RGB, OMR, animation, desktop setup) live
  with their docs in the vault and the toolbox; do not relearn them here.

## Permissions

Act autonomously on routine work. Stop and ask before anything destructive or hard to
reverse, and before any action outside this tree that affects the wider system, a
remote service, or another person.

**Secrets never enter a transcript.** Credentials, tokens and `.env*` values never go
into a document, commit, log or prompt. Both `.claude/settings.json` and the global
OpenCode config deny reading `.env*`, because a token that reaches a model's context has left
the machine. `.env.example` is readable by the delegate, not by Claude Code, whose deny
rules take no exceptions. If a task needs a credential, read it
inside a process and pass it on — never print it.

**Model choice follows what the session touches.** Public repos and anything without
credentials may use any model, including ones that train on request data. A session
that could read `.env`, tokens or another tool's memory store stays on
zero-retention models.
