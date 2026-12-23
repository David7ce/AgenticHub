# Which chat interface to use (decision 2026-11-11, revised 2026-11-15)

> **2026-12-23:** the MCP server, `fanout` and the router were removed
> ([removal plan](removal-plan.md)). What this page says about them is history.

STATUS: current implementation and historical evidence; the two-interface
preference is superseded by [Target workflow](target-workflow.md), updated on
2026-11-15. The goal is now a centralized CLI and, when viable, a shared harness.
No migration has been approved or run. The measurements below do not prove the
behavior of current versions of other tools.

## Decision

Centralize **governance and orchestration** (the hub: consent, audit, caps,
routing), not put every model behind a single interface. **Two interfaces** remain,
each for what the other cannot give:

| | Interface | What for | Why it is the only one that gives it |
|---|---|---|---|
| **A** | **OpenCode** (terminal and desktop) | The daily workplace: you talk to the model and it calls Claude and Codex through the hub's MCP tools (`ask_agent`, `fanout`, `route`) | It is the only one with the models of the flat `opencode-go` plan (DeepSeek V4.1, GPT-6 Luna with 1.05M context, MiMo, MiniMax), and from there everything else is reachable |
| **B** | **Claude Code** (CLI or extension) | Hard work, review, orchestration | It is the only place where Claude runs on your subscription with its full harness (skills, hooks, plugins, subagents). It has the same hub tools |

Claude Code, Codex, OpenCode and Hermes remain **engines** reachable by the hub;
Codex and Hermes do not need an interface of their own to maintain.

**How it is used: by talking, not by launching commands.** In OpenCode you ask the
model in natural language ("let's start with the roadmap; consult Claude and
Codex"). The hub's MCP server instructions tell it which tool to use in each case;
nobody has to type a command. The terminal (`hub status`, `hub live`, `hub doctor`)
is only for looking.

## Retired on 2026-11-15: the VS Code Agents window over AHP

It passed its test (6/6 on 2026-11-11) and worked, but it was the longest and most
fragile path in the repository: VS Code → WebSocket → a preview third-party
gateway with local patches → a proxy → the agent, and the only background process.
The owner works in OpenCode, which reaches the same agents through local pipes with
nothing to keep alive. `ahp/`, the gateway launchers and `tools/ui-automation/`
left the tree; they remain in git history (last commit that has them: `04d3bf6`).
Details in [`decisions.md`](decisions.md).

## What was measured (2026-11-11)

| Datum | Value |
|---|---|
| Context window | Claude 1M, OpenCode 1M, GPT-6 Luna 1.05M, Codex 828K effective (own ceiling of 872K); measured by the agent itself (`usage_update`) |
| Startup per turn | Claude 13.7K-45K tokens depending on what it loads; OpenCode 13-16K; Codex 18-20K |
| Cost of a trivial Claude turn | $0.01-0.17, almost all from startup |

## Usage rules

1. **Start in A.** If the task is mechanical, fits in one tree and has tests, the
   cheap model does it. If it fails twice or needs judgment, escalate to Claude or
   Codex (`ask_agent`, or `route` to let the hub choose).
2. **Use B** for design, review, work touching several repos, and whenever you
   want Claude's harness. From B, delegate the cheap work with `ask_agent` in a
   worktree, in the background if it takes more than a few minutes.
3. **One writer per tree.** The hub already enforces it; do not open A and B
   writing in the same tree.
4. **No keys through the back door.** Do not route Claude Code through a gateway
   with a credential: it would stop using the subscription and be billed per token.

## Access and execution: what was measured (2026-11-11)

Agents run with **your Windows rights, without a container**: access is already
total. What is fine-grained is *controlled execution*:

| Agent | How it acts today | Control in place |
|---|---|---|
| Claude Code (native) | Default mode: **asks** before editing and running | 3 global deny rules (Raindrop) and 7 project rules (`.env`) |
| Claude via the ACP adapter (hub) | Starts in `auto` mode, more open than native | `writeTrees` |
| Codex | `approval_policy = "never"` (your decision of 2026-11-09) and the Windows `unelevated` sandbox | `writeTrees` and hub caps; **no** `.env` rule |
| OpenCode | `build` mode: edits and runs without asking | Global `.env` rules and the hub's `writeTrees` |
| Hub (unattended runs) | `writeTrees`, budget, time, audit, worktrees | The `consent.json` gate |

Network: egress allowed by accepted policy (`tools/egress-posture.mjs`: no warnings).

**The distinction that rules:** in *unattended* execution (the hub) nobody can be
asked, so the control is confinement (tree, worktree, budget, audit); in
*attended* execution (OpenCode, Claude Code) risky things can be asked about.
Changing Codex's `approval_policy` or adding global `ask` rules to OpenCode would
make hub runs wait for an answer: that is why attended policy goes in each
interface's configuration, not in the agents' global one.

## Risks and review

- `writeTrees` is a rule the hub applies by protocol; the operating system does not
  enforce it. An agent with write permission runs with your rights.
- If Anthropic changed its support for non-Claude models in Claude Code, rule 4 is
  re-evaluated.
- Review of this decision: February 2027.
