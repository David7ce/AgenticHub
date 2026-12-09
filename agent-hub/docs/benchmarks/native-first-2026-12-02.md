# Native-first review: baseline and outstanding work

Date: 2026-12-02. Windows, Node 24.23.0, Herdr 0.9.5. This is a partial
review, not a head-to-head performance benchmark. No live model call was made.

## Baseline and decisions

- `npm run check` from `agent-hub/` passed the documentation check, offline
  tests and benchmark dry run before changes. `npm run smoke` passed using a
  fake agent and a temporary clone. `hubctl status` reported no running jobs.
- The package declares no npm dependencies. ACP and MCP use local Node ESM;
  consent, audit, cancellation, routing, task queues and worktree ownership
  remain in the hub. OpenCode is the primary chat surface; native Claude Code
  and Codex remain available. Direct Herdr agents are outside the hub gate.
- The [previous SDK measurement](../decisions.md) found that adopting the
  then-current ACP and MCP SDKs would leave the hub's control logic in place,
  add dependencies and increase fixture startup time. It is not evidence about
  later versions. The [prior orchestration comparison](orchestration-comparison-2026-11-16.md)
  was small and did not establish a general winner.
- On 2026-12-03, a synthetic 7.32 MB transcript with 120,000 records was read
  on Windows: the previous whole-history read took 227.4 ms and increased the
  measured heap by about 40 MiB; reading the newest three turns took 1.0 ms and
  less than 0.5 MiB rounded heap increase. This was one sequential, warm-cache
  sample and is not a general benchmark. Existing and new readers were compared
  with synthetic Unicode, chunk boundaries and redaction cases.
- Native session continuation prefers resume when advertised, otherwise load
  when advertised. A resume failure is reported; it does not silently retry load.
  `results/sessions.json` records session metadata. The hub also stores redacted,
  per-record bounded prompt and response text and tool events in JSONL for
  `session_log` and cross-session handoff. This duplicates some native history;
  replacement by references requires proving adapter-to-native-session mapping,
  preserving handoff and legacy access, and testing recovery before removal.
- `npx-direct.mjs` avoids repeated npx resolution on an exact cached adapter
  version, but cache misses still invoke npx. The example registry uses pinned
  npx commands. A standalone or local pinned installation needs a verified
  upstream distribution and migration plan before changing existing config.
  The [Codex adapter](https://github.com/agentclientprotocol/codex-acp/blob/main/README.md)
  documents a standalone build, but that alone does not establish a matching
  official binary for the installed version or its behavior on this machine.
  The local pins are Claude ACP 0.101.0 and Codex ACP 2.6.0. The
  [Claude 0.101.0 release](https://github.com/agentclientprotocol/claude-agent-acp/releases/tag/v0.101.0)
  introduced standalone executables; the [upstream README](https://github.com/agentclientprotocol/claude-agent-acp)
  describes Windows archives. Its [Windows x64 release archive](https://github.com/agentclientprotocol/claude-agent-acp/releases/expanded_assets/v0.101.0)
  is listed at 207 MB and includes a Claude CLI; the published Codex 2.6.0
  [release assets](https://github.com/agentclientprotocol/codex-acp/releases/expanded_assets/v2.6.0)
  list source archives only. No binary was downloaded or tested; a change needs
  integrity checks and comparable startup, session and permission tests first.
- [OpenCode's ACP documentation](https://opencode.ai/docs/cli/acp/) describes
  its integrated ACP process. The [MCP SDK documentation](https://ts.sdk.modelcontextprotocol.io/server)
  supports stdio; this does not overturn the earlier measured tradeoff.
  [MCP SDK v2](https://github.com/modelcontextprotocol/typescript-sdk) is now
  split into client and server packages; the older dependency and timing numbers
  measured for v1 do not establish its present footprint. The [ACP SDK](https://github.com/agentclientprotocol/typescript-sdk)
  retains a stable v1 entrypoint and labels v2 preview. Neither SDK was installed
  or benchmarked during this review.
- `rg`, `fd` and `jq` were found on PATH; `rtk`, `ast-grep` and `ccusage` were
  not found by `Get-Command`. This is not a performance comparison.
- Installed CLI versions reported OpenCode 2.4.3, Claude Code 2.1.333 and
  Codex 0.172.0. The local registry uses native OpenCode and npx adapter
  entries for Claude and Codex. None of its agent entries currently opts in
  to automatic fallbacks. Only non-secret indicators were inspected.
- Five serial process launches on this Windows host, measured by a parent Node
  process with stdout and stderr discarded: `node --version` 26–30 ms,
  `node agent-hub/hub.mjs --help` 67–86 ms, and a no-health router `--explain`
  call 71–95 ms. Each exited 0. These are warm sequential samples, not agent
  startup, a CPU/RAM benchmark, or a before/after comparison.
- On 2026-12-03, three sequential warm `hub-acp --probe` calls per installed
  agent, with a new common temporary cwd and no prompt, measured the complete
  process including initialization, `session/new`, output and shutdown:
  Claude ACP 0.101.0 1,700–1,803 ms, Codex ACP 2.6.0 3,236–3,322 ms,
  OpenCode 2.4.3 2,978–3,107 ms. All nine succeeded. Claude and Codex used
  `ask` in the temporary tree permitted by existing consent; OpenCode used
  its restricted `deny` profile, so their policies and effective cwds differ.
  A separate initial download into an ignored, isolated npm cache took 15,970 ms
  for Claude and 12,486 ms for Codex (the latter used the project cwd). Both
  versions then matched the direct-cache shortcut. One earlier Claude probe
  against the project cwd was denied by its write-tree grant before startup.
  These few serial samples are not a benchmark of model latency, equivalent
  permissions, cold OS caches, resource use or a standalone binary. `--probe`
  created agent sessions and audit records but did not send model prompts.
- A separate five-run Windows sample of `git rev-parse --show-toplevel` took
  43.7–50.6 ms per process. Resolving a checkout root adds that cost to a write
  claim; it prevents separate new hub calls in a root and subdirectory from
  writing concurrently. The requested cwd and consent scope are unchanged.
  A five-run sample of full acquisition and release with a private temporary
  lock directory took 56.6–71.4 ms for a Git subdirectory and 11.0–12.8 ms for
  a non-Git scratch directory. These are local sequential samples, not a
  workload benchmark.

## Change

The Herdr layout now starts one OpenCode pane by default. `--all` retains the
previous three-agent layout and live view; `--no-agents` creates a plain shell.
The explicit full layout can still be combined with `--no-agents`. No agent is
started during `--dry-run`.

On 2026-12-03, the owner relayed a report from a controller running inside
Herdr: a synthetic echo process remained alive while an observer disconnected
and reconnected, and the visible exchange during the disconnect was recovered.
The report says direct attach was unavailable on Windows. The commands and raw
output were not provided here, so this is not independently reproduced evidence.
It does not establish recovery of a real agent, its native conversation, or a
server restart. The test tab was reportedly closed without touching existing tabs.

Quota retries to other models and agents require an explicit per-agent registry
opt-in, because a configured fallback does not prove a matching funding source.
Existing lists are preserved. The hub cannot verify billing equivalence; the
owner must review the list before enabling automatic retries.
Initial router selection is a separate policy and does not prove which account
or funding source an agent uses; it still needs an account-specific review.
The router explanation now shows the registry's requested default model instead
of a potentially different catalog recommendation; absent a configured default,
it reports an unknown model. The adapter's eventual selection can still differ.

On 2026-12-03, the installed `codex-cli 0.173.0` reported a ChatGPT login via
`codex login status`. The registry still pins Codex ACP 2.6.0, but its package
was not found by `directCommand` in this execution environment's npm cache;
the adapter's own bundled Codex was therefore not checked. The CLI status is
not proof of the adapter's account or of an individual request's billing.
No login, agent prompt or model call was made in this check.

Later the same day, after installing the pinned adapter into an ignored,
isolated npm cache for the startup measurement, its `cli login status` reported
ChatGPT. A separate `cli app-server` process from that exact cached adapter,
started in the same disposable cwd and queried with `account/read` and
`refreshToken: false`, returned account type `chatgpt` and plan `plus`. The
check retained neither identifiers nor credentials. The local Codex registry
entry supplied no environment overrides, and hub-acp passes the inherited
environment and session cwd to the adapter. This is stronger evidence about
the bundled CLI in that test environment, but the account query used a separate
process; it is not the adapter's own app-server, an individual model request,
or proof of its eventual billing. No authentication or model prompt was sent.

A subsequent consent-checked Codex ACP `--probe` in the same disposable cwd
observed the adapter's own experimental `_auth/status_update`: `kind=account`,
`plan=plus`. The observation used a temporary instrumented copy of hub-acp;
the callback retained only allowlisted kind and plan, discarding the account
object and its identifying fields. The copy was removed afterward, while the
normal probe audit and native session were retained. No prompt or login was
sent. This reports the adapter's agent-owned auth state for that probe; it does
not establish account identity or the funding of a later model request, and
provider routing or authentication may change between processes.

The [Codex app-server account interface](https://developers.openai.com/codex/app-server/)
documents `account/read` with `refreshToken: false` to inspect its auth mode;
this would have to be checked in the actual adapter's context, not a separate
CLI process. Upstream documents that the adapter normally uses a bundled Codex
unless `CODEX_PATH` is set in its [versioned development guide](https://github.com/agentclientprotocol/codex-acp/blob/v2.6.0/readme-dev.md).
An [upstream issue](https://github.com/openai/codex/issues/48465) reports that
API-key login can replace the shared ChatGPT login. This is a reported risk,
not a verified behavior of the installed adapter: do not test it against the
owner's credentials or change authentication to perform attribution.

## Remaining verification

Compare startup, process count, CPU, RAM, context and quality on the same task;
check installed versions, upstream ACP/MCP SDKs and adapter distributions;
evaluate Herdr recovery separately for terminal, process and native session;
and test cancellation, descendant processes and effective isolation on both
platforms. Validate transcript replacement before changing persistence. Review
the router's funding boundaries and panel attribution against actual config
without exposing credentials. Provider calls are authorized for this review
when they are necessary, within the existing grants and limits.

The OpenCode restricted profile removes tools and was tested only within the
scope in [read-only isolation](../read-only-isolation.md); it is not an OS
sandbox or a general confidentiality guarantee. Other adapters fail closed
for restricted dispatches. A worktree and a consent grant are not sandboxes.

On 2026-12-02, `acp/tests/process-tree.test.mjs` passed on Windows: `killTree`
terminated a synthetic Node wrapper and its child. This does not establish that
independent services, daemon-backed agents or escaped descendants stop. Existing
fake-agent tests separately cover acknowledged and unacknowledged
ACP cancellation and session resume/load; they do not prove real adapter behavior.

Ubuntu WSL2 revealed that the previous POSIX path stopped a wrapper and its
direct child while leaving a synthetic grandchild alive. ACP adapters now run
in their own process group; the cancellation/forced-close backstop signals that owned group and
forces remaining members after a short grace. Tests exercise ordinary children,
a wrapper exiting first, and a descendant ignoring SIGTERM, including a full
hub timeout with an acknowledged ACP cancellation. A service that
leaves the group, an abrupt hub crash, or a daemon-backed run is not covered.
When a wrapper exits normally after a successful turn, background descendants
are not signalled merely because the ACP client closes.

The current tree-lock filename flattens both path separators and underscores to
underscores. On Windows, synthetic paths ending in `a_b` and `a/b` produced the
same lock path, so independent trees can be refused as conflicting. This is a
false conflict, not evidence that simultaneous writes are safe. The stale-lock
check and removal were separate operations. A controlled interleaving replaced
the stale file with a live holder before removal; the old code deleted that new
lock and acquired it. The hub now keeps possibly stale locks and rejects the
request, including an override, pending inspection. This preserves the existing
lock filename and avoids automatic reclamation; it does not fix name collisions
or protect against an already-running older implementation that reaps locks.

On 2026-12-03, the inflight worktree-cleanup protections passed 30 focused
offline tests on Ubuntu WSL with temporary Node 24.11.1 (official archive,
SHA-256 checked against the published checksum). The fixture created distinct
case-sensitive Git worktrees and confirmed that a record for one does not block
the other. The tests also cover orphaned records, nested project paths, malformed
records and unknown other-platform records. This does not establish mutual
exclusion across Windows and WSL or cover unmanaged processes.

The complete `npm run check` pipeline also passed on Ubuntu WSL with the same
temporary Node 24.11.1: documentation links, all offline tests, and benchmark
dry-run. The archive checksum was verified against Node's published
`SHASUMS256.txt`; no runtime was installed into the WSL distribution.

## Operating recommendation (2026-12-03)

Use OpenCode as the daily interface. Keep Claude Code and Codex available as
native Windows harnesses for tasks that need their own tools, session behavior,
or permissions. Use AgenticHub from OpenCode when a task actually needs a
different native harness, cross-harness delegation, its audit/consent gate,
task queue, or retained worktree ownership. Do not send routine single-agent
tasks through the hub by default.

This matches the limited evidence so far: the native OpenCode test resumed a
simple conversation across providers; AgenticHub successfully delegated to
separate native harnesses and adds auditable consent, queue and tree claims.
Those are distinct capabilities, so using Claude or Codex models inside
OpenCode does not replace their full native harness. Conversely, opening three
separate chat surfaces for every task adds context switching and manual handoff
without a demonstrated quality advantage. Keeping the hub attached only when
its controls or cross-harness routing add value avoids paying its process,
transcript and startup overhead on ordinary turns. The available timings are
not directly comparable end-to-end, so this is a workflow choice, not a speed
claim.

OpenCode's current provider docs describe connecting ChatGPT OAuth and choosing
models from that provider; its subagents have configurable permissions, but a
child uses its own policy rather than inheriting a strict subset automatically
([providers](https://opencode.ai/docs/providers/),
[agents](https://opencode.ai/docs/agents/),
[permissions](https://opencode.ai/docs/permissions/)). OpenAI documents Codex as
an open harness with its own sandbox and approval model
([Codex harness](https://developers.openai.com/blog/codex-as-a-platform));
Claude Code likewise remains a distinct local harness with its own tools,
settings and permission modes ([overview](https://code.claude.com/docs/en/overview),
[how it works](https://code.claude.com/docs/en/how-claude-code-works)). The
integration boundary matters: a provider/model inside OpenCode is not the
same runtime as the native Claude Code or Codex harness.

AgenticHub remains justified by specific gaps, but its consent gate and Git
locks are coordination controls, not OS isolation. Full-harness permission
enforcement, per-request billing attribution, real-agent recovery and
cross-platform-independent crash recovery remain unproven. Keep the hub
fail-closed for restricted ACP adapters and do not claim those guarantees.

## Closure (2026-12-04)

The owner closed the native-first review as finished on 2026-12-04. On that
date `npm run check` passed on Windows (documentation links, all offline tests,
benchmark dry-run). The three remaining items were not verified. They are
**accepted known limits**, not open work, and must not be claimed as working:

- **Billing attribution.** Codex ACP reported ChatGPT Plus during an authorized
  probe; no real request was attributed, and Claude's funding was never checked.
  Panel and router figures are estimates.
- **Herdr recovery.** The echo process and visible output came back after a
  reconnect. A real agent conversation surviving a Herdr restart was never
  tested; it needs the controlling agent started inside a Herdr pane.
- **Windows descendant cancellation.** `killTree` stops a synthetic wrapper
  and its child; descendants that escape the launcher were not tested outside
  the test runner, which kills the child too.

Reopen any of these only when a concrete failure appears or a task depends on
the guarantee.
