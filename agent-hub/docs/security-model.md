# Security model and privacy

> **2026-12-23:** the MCP server, `fanout` and the router were removed
> ([removal plan](removal-plan.md)). What this page says about them is history.

AgenticHub reduces and records what agents do. It is not a sandbox, and it does
not claim to contain a hostile or compromised agent. This page is a summary with
pointers to the evidence; the rules agents must follow are in the
[operating contract](reference/agent-contract.md).

## Public code, private data

The repository holds code and documentation only. These are git-ignored and stay
on the machine:

| Private | Where |
|---|---|
| Roadmap, handoff, journal | `workspaces-panel/working/`, a separate nested repo with a private remote |
| Audit log, task queue, token ledger, task evidence | `workspaces-panel/logs/` |
| Accounts, paths, overrides | `workspaces-panel/local/` |
| Consent grants and agent executables | `agent-hub/consent.json`, `agent-hub/acp/agents.json` |
| Machine-specific MCP servers | `opencode.json` |
| Generated panel | `workspaces-panel/dist/`, `workspaces-panel/index.html` |

A pre-commit hook and CI scan tracked files for credential shapes
(`agent-hub/tools/secret-scan.mjs`). That scan and runtime redaction cover known
token shapes, not every possible secret. Logs, task results and generated pages
can contain file paths and repository state: treat them as sensitive and do not
publish them.

## Consent and audit

The gate checks the exact request (agent, permission level, tree, budget) against
`consent.json` before an agent starts, and records denied attempts too. The grant
is a file the owner edits; an agent must never widen its own grant. A run needs
`enabled`, `overseerAck` and an unexpired `expires`, and stays within `limits`.

## Agent permissions

Live tests showed agents can write without sending an ACP permission request, even
in `allow-reads`. The hub therefore refuses restricted (`deny`, `allow-reads`)
dispatches for Claude and Codex, and `hubctl doctor` warns about it. Only OpenCode
has a verified read-only profile, which removes its mutating tools; that is not an
OS sandbox and does not protect confidentiality. `ask` and `allow-all` are
write-capable within the grant. Evidence and scope:
[Read-only isolation](read-only-isolation.md).

## What each boundary is and is not

- **Preventing writes is not preventing reads.** An agent that cannot write can
  still read credentials, other repositories and other tools' memory stores.
- **A Git worktree is not an OS security boundary.** It separates edits between
  agents; the agent runs with your user rights and can reach anything you can.
- **`writeTrees` and the tree lock are enforced by the hub**, not the OS, and do
  not apply to agents started outside the hub.
- **A Docker Sandboxes microVM** has its own guest kernel and sees only the mounted
  folders (probe, 2026-12-06: isolation, network and stop checks passed with a
  shell agent, Claude Code and OpenCode). It is optional and Windows-only, its
  sign-ins live in its templates, and it does not make the mounted data
  confidential from the agent inside. Hypervisor and integration vulnerabilities
  remain possible. See the [probe](benchmarks/sbx-probe-2026-12-06.md).
- **Network allowlists do not guarantee against exfiltration.** An allowed model
  provider or package host can carry data out. The author's policy accepts network
  egress for routine work (`hubctl doctor` reports the posture); untrusted work
  needs a container or VM with a deliberately narrow network.
- **Cancellation is a request.** With `cancelAck: false` the agent never confirmed;
  treat its tree as still changing. A held lock is retained for inspection.
- **Logs and outputs are data too.** Task results, agent stderr and the audit log
  can contain sensitive content despite redaction.

## Credentials

The hub stores no provider credentials; each agent uses its own sign-in, and the
registry only holds executable paths. Do not copy tokens into sandboxes, prompts or
test fixtures. `.env*` reads are denied in the author's Claude Code and OpenCode
configurations, because a token that reaches a model's context has left the
machine. Sessions that could read secrets should use zero-retention models
(the router was removed on 2026-12-23).

## Machine-specific configuration

Grants, executable paths, MCP servers and state locations differ per machine and
are never committed. See [Workspace configuration](reference/workspace-configuration.md).
Windows credentials are not available in WSL or Linux, so the hub's supported
deployment is Windows ([Platform support](platform-support.md)).
