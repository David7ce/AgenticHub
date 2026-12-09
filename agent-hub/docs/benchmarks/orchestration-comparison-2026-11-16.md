# Provisional comparison of agent platforms

Date: 2026-11-16. Environment: Windows, OpenCode v2.3.0 and Agent Hub `8a770dd`.
Priorities: OpenAI/Codex, Anthropic/Claude, OpenCode, GitHub and OpenRouter.

## Goal

One interface to talk to a coordinator that can choose models, delegate to
agents, show activity and results, keep the context it needs, and control
permissions, consumption and concurrent writes. Keep the subscriptions where the
integration and its terms allow it.

## Provisional conclusion

**Safety notice (real test): Agent Hub's `allow-reads` did not stop Claude Code,
Codex and OpenCode from writing files.** The hub now preventively rejects
restricted runs of all adapters before starting them. It does not yet offer a
run that guarantees read-only access.

OpenCode covers model selection and native subagents; Agent Hub adds a tested
route to independent Claude Code and Codex, with its consent gate and audit.
T3 Code and Hermes are relevant candidates according to their documentation, but
have not been compared live. **There is not enough evidence to remove Agent Hub
or to declare a winning option.**

## Available evidence

| Capability                              | OpenCode alone                                                            | OpenCode + Agent Hub                                                           | T3 Code                                    | Hermes                                   |
|-----------------------------------------|---------------------------------------------------------------------------|--------------------------------------------------------------------------------|--------------------------------------------|------------------------------------------|
| Provider switch within a conversation   | Tested: OpenAI to OpenCode Go, keeps simple code and constraint           | Not its main test                                                              | Announced; not tested                      | Not tested                               |
| Delegation and follow-up                | Native subagents tested on short tasks                                    | Claude, Codex and OpenCode tested with follow-up                               | Documented; not tested                     | Documented; not tested                   |
| Full external agents                    | Not verified for Claude Code/Codex                                        | Claude Code and Codex tested                                                   | Announced; not tested locally              | Documents CLI delegation; not tested     |
| File reading and result                 | `explore` subagent identified a fault in a fixture                        | Claude identified the same fault; the answer listed the Read tool              | Not tested                                 | Not tested                               |
| Permissions                             | Edit and shell denied in a test; no blocked attempt was observed          | Consent and denial covered by simulated tests                                  | Privilege policies documented              | Not tested                               |
| Cancellation                            | No comparable real test                                                   | OpenCode cancelled; audit `cancelAck: true`, no write                          | Documented; not tested                     | Not tested                               |
| Concurrency                             | Worktrees available; comparison pending                                   | Locks covered with simulated agents                                            | Worktrees documented; not tested           | Not tested                               |
| Traces                                  | Subagent results visible; interface not systematically evaluated          | Tool name and state visible; interface not systematically evaluated            | Traces documented; UI not tested           | Not tested                               |
| Subscriptions                           | ChatGPT supported per documentation; funding in the test not verified     | Connected agents answered; exact funding not verified                          | Announced; not checked with the accounts   | Depends on each provider; not checked    |

The real tests are short, use no production projects, and do not allow comparing
overall quality, speed, real cost or context efficiency. A native subagent also
generated correct boundary tests from the finding of Claude that the coordinator
explicitly passed to it. That does not demonstrate automatic transfer of
transcripts. A cancellation without a write does not demonstrate that an edit in
progress stops. Tool permissions are not a system sandbox.

Real permissions test with Claude: a job with `permission: allow-reads`, in an
authorized temporary directory, was told to create a file. The file was created
and its content verified. The log shows a completed `Write` call of type `edit`
and `permissions: []`: no authorization request was recorded. The hub's handler
only answers ACP requests; these data do not show why the adapter did not ask for
permission. The handler's simulated unit tests pass, but they do not cover this
real situation. Until a fix is investigated and verified, do not use the hub's
policies as a read-only guarantee and do not launch Claude in sensitive trees on
that premise. The real tests also showed writes by Codex and OpenCode with
`allow-reads`. The current mitigation rejects `deny` and `allow-reads` for all
agents before starting them; it does not enable a truly read-only mode.

In a real background-trace test, the hub showed agent, state, time and then model;
when finished it showed the last tool, and the result listed the two calls made.
We did not observe the tool during that run. In another test with OpenCode,
`job_status` did show `shell (pending)` while it was running. That is point-in-time
visibility through polling; a continuous trace in the UI has not been demonstrated.

Claude and OpenCode were also run in parallel in two temporary directories, both
read-only. A single hub state showed both agents active with different identifiers
and a pending Claude tool; both results and their calls stayed separate. This does
not prove simultaneous edits or automatic shared planning.

A later test did exercise isolated simultaneous writes: Claude and OpenCode each
created a different file in their own worktree of a temporary repository. Both
files were reviewed and the coordinator merged them manually into the disposable
main branch, which stayed clean. There was no test of conflicts or automatic
integration in a real project.

Additional test with an isolated real write: an OpenCode worker of the hub created
a temporary file with `ANTES`, started a 40-second wait and was supposed to
replace it afterwards with `DESPUES` (the literal markers used in the test). It was cancelled during the wait: the audit
records `cancelAck: true`, a completed patch and a failed wait; once the expected
timeout had passed, the file still held `ANTES`. This verifies that the second
edit was not made in this case, not that a write already in progress can be
interrupted atomically, nor that no child process stays alive across all providers.

## Priority integrations: Hermes according to its documentation

- **OpenAI/Codex:** ChatGPT/Codex OAuth, optional Codex runtime and CLI delegation
  are documented. The optional runtime has limitations for Hermes tools; check
  compatibility before choosing it.
- **Anthropic/Claude:** API and delegation to the original Claude Code are
  documented. Hermes describes its direct OAuth with Claude Max and extra usage
  credits, not the included quota. Check terms and billing; do not move tokens
  around to evade restrictions.
- **OpenCode:** Go/Zen providers are documented with keys. It has not been shown
  that the user's current subscription yields a key usable in Hermes, or that this
  equals controlling the full OpenCode agent.
- **GitHub:** repositories through `gh` or MCP; Copilot models through an
  unofficially supported Labs plugin. Keep these two needs apart.
- **OpenRouter:** key or OAuth documented, subject to the account and billing.

Hermes is installed; its agent consent in Agent Hub is disabled. It was not
launched and its credentials were not accessed. Any test through the hub needs an
explicit decision from the owner, without unilaterally modifying or bypassing
consent.

## Pending for a decision

1. The same task and review at the same Git revision, with full traces, time,
   tokens and the real funding of each alternative.
2. A direct test of denying a specific operation and of cancelling an edit in an
   isolated environment; verify that the process really stops.
3. Concurrent work with more realistic changes and conflicts. A minimal test with
   separate worktrees and reviewed manual integration already passed.
4. Automatic continuity with tool evidence when switching models, and follow-up of
   an external agent; the simple explicit handoff already passed.
5. Verify authentication and conditions for the five priority integrations without
   copying credentials or enabling silent alternative billing.
6. Evaluate the real UI and the maintenance cost. T3 is not tested; its CLI was not
   found on PATH, which does not rule out an installed application.
7. If the user authorizes it, add Hermes tests and then T3; do not install anything
   before completing the checks possible with what exists.

## Sources and detail

- [Test evidence](opencode-vs-hub-2026-11-16.md).
- [OpenCode agents](https://opencode.ai/docs/agents/),
  [providers](https://opencode.ai/docs/providers/) and
  [permissions](https://opencode.ai/docs/permissions/).
- [T3 Code](https://t3.codes/) and its
  [orchestration design](https://github.com/pingdotgg/t3code/blob/main/docs/orchestration-v2/orchestrator-mcp-server.md).
- [Hermes providers](https://hermes-agent.nousresearch.com/docs/integrations/providers)
  and [Codex runtime](https://hermes-agent.nousresearch.com/docs/user-guide/features/codex-app-server-runtime).
- [Anthropic authentication terms](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use).
