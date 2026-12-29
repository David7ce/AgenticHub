# Install and use AgenticHub

The same steps for a person and for an agent. Each one says what you should see.

## Requirements

Node.js 22.13 or newer and Git. No npm packages. GitHub CLI (`gh`) is optional: with it,
the panel also lists the repositories you have not cloned.

## 1. Clone inside your workspace

The panel scans the folder that **contains** `AgenticHub/`, so clone it next to your projects:

    cd <your-workspace>
    git clone https://github.com/David7ce/AgenticHub.git
    cd AgenticHub

To scan another folder, set `AGENTHUB_WORKSPACE_ROOT` or pass `--root DIR`.

## 2. Create your notes and settings

    node workspaces-dashboard/tool/cli.mjs init

Expected: one `created` line per file. It writes your notes in `workspaces-dashboard/working/`
(its own Git repository, ignored by this one) and `workspaces-dashboard/local/config.json`
with your Git email. Running it again keeps every file you already have.

## 3. Build and open

    node workspaces-dashboard/tool/cli.mjs refresh

Expected: `wrote …/dist/…` lines and a count of repositories. Then open
`workspaces-dashboard/index.html` in a browser. There is no server to start.

## Day to day

| To | Run |
|---|---|
| Update the panel | `node workspaces-dashboard/tool/cli.mjs refresh` |
| See what is not committed or pushed | `node workspaces-dashboard/tool/cli.mjs status` |
| Fetch and fast-forward clean repositories | `node workspaces-dashboard/tool/cli.mjs sync` |

Edit `working/ROADMAP.md` for tasks and `working/horario.ics` for dates, then `refresh`.
An [hourly schedule](workspaces-dashboard/tool/schedule/README.md) is optional.

## Another machine, or a team

`working/` is a normal Git repository. Push it to a **private** remote, and on each other
machine or for each teammate clone it in place before running `init`:

    git clone <your-private-notes-url> workspaces-dashboard/working
    node workspaces-dashboard/tool/cli.mjs init

- Every task in `ROADMAP.md` names who leads it (`Responsable:`), a person or an agent.
  Use `Dueño:` only for what waits for a person: the panel flags those.
- `sync` updates the notes like any other repository. With uncommitted changes it leaves
  them alone and says so: commit, then `sync`.
- Lines two people add to `JOURNAL.md` are both kept. Other files can conflict: edit
  `ROADMAP.md` in small commits and push soon.
- Never put passwords or tokens in the notes.

## For agents

Read [AGENTS.md](AGENTS.md) first. Read the notes in `workspaces-dashboard/working/`
(`ROADMAP.md`, `HANDOFF.md`, `JOURNAL.md`) before starting work. After changing them, run
`refresh`, and commit the notes in their own repository.
