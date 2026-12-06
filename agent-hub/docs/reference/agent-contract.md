# Operating contract

The hub is a backend for agent delegation over ACP and MCP. For the component
map, read [Architecture](../architecture.md); for commands, read the
[CLI reference](cli.md). OpenCode and Claude Code are the supported daily chat
surfaces; see [Chat surfaces](../harness.md).

## Tree ownership

One writing orchestrator per working tree. Parallel writers need separate
worktrees, even when their intended edits appear disjoint. Do not edit a worker's
tree while its run is active. Native UI verification shares the desktop even
across repositories: serialize mouse, keyboard and focus operations.

## Consent and audit — the contract

**Current safety limitation:** live tests showed agents can write without sending
an ACP permission request, even under `allow-reads`. Restricted dispatches fail
closed except for the native OpenCode adapter's separate read-only profile; its
tool removal is not an OS sandbox. See [Read-only isolation](../read-only-isolation.md)
for its scope and evidence. `ask` and `allow-all` are write-capable within the
existing grant; neither a grant nor a cwd is an OS sandbox. `hubctl doctor` warns
about the limitation. Do not widen a grant to clear the diagnostic.

- `consent.json` is the gate: `enabled`, `overseerAck`, unexpired `expires`, and
  `limits` (`maxPermission`, `writeTrees` — plain trees, or `ROOT/**/.git/agent-worktrees` for only the hub's task worktrees under ROOT —, `maxBudgetUsd`, `maxDailyUsd`, for flat subscriptions like Codex `maxDailyTokens`, and `maxContextTokens` to cut a turn whose context window crosses it) checked
  against the exact request. No grant, no run — including `--probe`. It is local and
  ignored: copy `consent.example.json` and edit it. Never widen a grant to make
  something work. Ask.
- Every attempt, denied or not, appends one JSON line to `workspaces-panel/logs/runs.jsonl`. Past
  10 MB it rotates to `runs-<timestamp>.jsonl`; nothing is deleted.
- An `allow-all` or `ask` run checks `acp/tree-lock.mjs` for another managed
  writer in the same Git checkout, including its subdirectories. Outside Git,
  the requested directory is the lock scope. Conflicts reject unless the caller passes `--allow-concurrent-write`;
  the conflict is audited. Agents started outside the hub do not take this lock.
- For a Git subdirectory the hub also holds its legacy path lock and checks for
  already-present legacy locks in the same checkout. An older caller starting
  later in a different subdirectory does not know the root lock. Stop or finish
  older hub runs before relying on checkout-wide exclusion; Windows and WSL
  paths remain separate lock namespaces.
- A possibly stale, unreadable or changing tree lock is retained and rejects
  even a concurrent-write override. Inspect the holder and unconfirmed agent
  work before removing it; a dead wrapper PID alone is not proof that a
  daemon-backed run stopped. An unreadable record can be transient while another
  process is writing it; retrying does not remove it.
- Legacy lock names can collide for distinct paths. Such a conflict is reported
  and rejected even with a concurrent-write override; releasing a lock also
  requires its recorded tree to match, not only its PID.
- A timed-out turn is cancelled, not abandoned: `session/cancel` is sent and the hub
  waits (`HUB_CANCEL_WAIT_MS`, default 8 s). `cancelAck: false` means the callee never
  confirmed: treat its tree as live, because a daemon-backed agent (OpenCode) can keep
  going after the client is killed. If the run held a write lock, the hub retains
  it for inspection and records `lockRetained: true` in its result and audit line.
- Stop means stop: when the chat cancels a tool call (or `job_cancel` is used) the run is asked to
  stop, cancels its agent and is audited as `cancelled`, with `cancelAck` as for a timeout.
- A run still going has no audit line yet; it is `results/inflight/<pid>.json` and
  shows in `hubctl status`. Never write to a tree that line names.
- `hubctl clean` retains inflight records after a wrapper dies: a dead PID alone
  does not establish that a daemon-backed run has stopped. Inspect the agent,
  tree and audit before deciding whether an orphaned record can be removed.
- Worktree cleanup also retains trees referenced by inflight records, including
  dead wrappers. Unreadable records, other-platform records and old restricted
  records without a project path block cleanup until inspected. The records are
  re-read under the tree lock; this cannot prevent unmanaged or cross-host races.
- The daily dollar cap counts the audit log's reported cost plus, for Codex (which
  reports none), the estimated cost of the sessions the hub started.


## Routing and models

Use [Routing](../routing.md) as the policy reference and the local registry as the
configured source of defaults and fallback chains. An explicit model is never
substituted by the model fallback chain. Frontier models (Astra, Opus) require
explicit selection; never route to them automatically. Do not use a model that
may train on data in a session able to read credentials or another tool's memory.
In particular, `muse-spark-*` is allowed only when that session cannot read `.env`
or another tool's memory store.

## Paths and verification

`acp/paths.mjs` owns Windows/WSL translation (`toWsl`, `toWindows`, `translate`,
`describe`). Do not add another drive-letter translator.

Run `npm run check` from `agent-hub/`. It checks documentation links,
offline tests and the benchmark dry-run. Windows CI repeats it; the pre-commit
hook runs the faster subset. The benchmark baseline is a regression reference,
not proof of performance on arbitrary projects. See [Benchmarks](../benchmarks/README.md).

Keep a session handoff when local working notes exist; see
[Session continuity](session-continuity.md). Never assume another harness can read
the current chat transcript.

## Rules

1. **No secrets in a transcript.** `.env*` reads are denied in both harnesses. Read a
   credential inside a process and pass it on; never print it. The pre-commit hook
   scans staged files for key shapes (`tools/secret-scan.mjs`) before the tests;
   `--history` audits what is already committed (the next commit cannot fix it).
   Runtime redaction covers known token shapes and `.env` paths, not every possible
   secret. Live output buffers incomplete tokens so a key split across chunks is
   not printed early; an oversized token is omitted in the live view and the full
   redacted answer is printed after the turn. Historic records are not rewritten.
2. **Escalate on scope or consequence**, not on perceived difficulty (the bench showed
   difficulty predicts nothing): a change spanning untested modules, or anything touching
   credentials, permissions, money or a public API.
3. **Verify before claiming.** Re-fetch, re-run, re-read. A tool saying "ok" is not
   evidence.
4. **Never delete a consent grant, a run line or a worktree with changes** without asking.
