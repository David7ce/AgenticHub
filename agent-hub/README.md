# agent-hub

Session helpers around the current coding harness. It used to be a hub that let agents
delegate to each other; that part was removed ([record](docs/removal-plan.md)). Node.js
22.13+ and Git; no npm dependencies.

```bash
node agent-hub/hubctl/hubctl.mjs brief                     # uncommitted work and open projects
node agent-hub/hubctl/hubctl.mjs brief --project NAME      # one project's notes
node agent-hub/hubctl/hubctl.mjs wrap                      # draft the journal entry
node agent-hub/hubctl/hubctl.mjs handoff --note "next step"  # prompt for whoever takes over
node agent-hub/hubctl/hubctl.mjs search "text"             # notes, git and old run log
node agent-hub/hubctl/hubctl.mjs device install --repo DIR # Android build onto a phone
```

`brief` also warns while a folder listed in the private `working/renames.txt`
(`old => new`, relative to the workspace root) still has its old name.

`npm link` (from `agent-hub/`) installs the short `hubctl` command. Delegation is done
with the [`deepseek`](../.claude/skills/deepseek/SKILL.md) and
[`deepseek-sbx`](../.claude/skills/deepseek-sbx/SKILL.md) skills.

| Folder | Purpose |
|---|---|
| `hubctl/` | The commands above |
| `tools/` | Checks, secret scan and [`sbx` notes](tools/sbx/README.md) |
| `templates/music-workspace/` | Music project with its MCP servers |
| `docs/` | [Documentation](docs/README.md) |

`npm run check` runs the offline tests and the documentation links.
