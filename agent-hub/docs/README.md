# Documentation

All commands in these pages run from the repository root unless stated otherwise.
Start with setup, then use the reference for the component you are changing.

| Page                                                       | Purpose                                                         |
|------------------------------------------------------------|-----------------------------------------------------------------|
| [Direction](direction.md)                                  | Current goal, the skill trial and its permission test            |
| [Roadmap](../../ROADMAP.md)                                 | Open work on AgenticHub and the rule for removing code           |
| [Removal plan](removal-plan.md) (draft)                       | What goes, in what order, and what must keep working             |
| [Minimum MCP set](mcp-minimum.md)                           | Which servers are loaded, where, and what uses the command line  |
| [Initial audit](audit-2026-12-22.md) (Spanish)             | What exists, component by component, and the open decisions      |
| [Target workflow and next-agent plan](target-workflow.md)  | Earlier requirements, superseded by Direction                    |
| [Getting started](getting-started.md)                      | Requirements, first call, first task, chat client               |
| [Capabilities and stack](capabilities.md)                  | What is implemented, requirements, agent client status          |
| [Security model](security-model.md)                        | Boundaries, privacy and credential handling                     |
| [Platform support](platform-support.md)                    | Windows, Linux, macOS: what is tested and what is not           |
| [Architecture](architecture.md)                            | Execution flow, component boundaries and runtime state          |
| [Operations](operations.md)                                | Monitoring, troubleshooting, cancellation and cleanup           |
| [Routing](routing.md)                                      | Agent/model selection and quota failover                        |
| [Chat surfaces](harness.md)                                | OpenCode and Claude Code integration choices                    |
| [Dispatch playbook](dispatch-playbook.md)                  | Delegate or recover a stalled turn                              |
| [Read-only isolation](read-only-isolation.md)              | Candidate boundaries and acceptance tests; current blocker      |
| [Docker Sandboxes probe](benchmarks/sbx-probe-2026-12-06.md) | `sbx` microVM checks on Windows: isolation, network, stop       |
| [Reference index](reference/README.md)                     | ACP, MCP, CLI, configuration and agent integration              |
| [Benchmarks](benchmarks/README.md)                         | Offline checks, measured workflow and collaboration reports     |
| [Decisions](decisions.md)                                  | Architectural choices and reasons                               |
| [Runtime audit requirements](tetragon-runtime-security.md) | Constraints on audit changes                                    |

## Maintenance

Each subject has one authoritative page. Setup belongs in Getting started;
command and tool details belong in the references; operations explains how to
use them together. The root README and AGENTS.md are short entry points.

The benchmark code was removed on 2026-12-23 (tag `antes-de-adelgazar` has it); its
written reports stay in `docs/benchmarks/`. Keep runtime output and personal notes outside tracked docs.
Older versions remain in Git history. Date measured results and distinguish them
from current behavior. Prefer upstream documentation for third-party CLI manuals.

`npm run docs:check` validates relative file links in README.md, AGENTS.md and
`docs/` without requiring a configured agent. Templates are checked after they
are rendered by the workspace setup tests. External sites and heading anchors
are not checked. Update links in the same change that moves a document.
