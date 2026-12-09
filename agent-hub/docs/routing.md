# Routing — which agent, which model, which topology

STATUS: current (2026-11-08)

Principle: **less is more**. The hub does not spread work across every available
agent; it picks the smallest set that solves the task. By default, one.

## Workers

| Worker                | State                                       | Role                                          | Evidence                                                                                                  |
|-----------------------|---------------------------------------------|-----------------------------------------------|-----------------------------------------------------------------------------------------------------------|
| **OpenCode**          | active, consented                           | default: code, tools, cheap review            | 2/2 fixes, 1/1 construct, review in 8 s, $0                                                               |
| **Claude** (`sonnet`) | active, consented                           | escalation: multi-module, high risk, review   | 2/2 fixes, 1/1 construct in 68 s, $0.25                                                                   |
| **Codex**             | registered, consented; tested 2026-11-09    | Terra default, Sol escalation, Luna batch     | `@agentclientprotocol/codex-acp@2.6.0`; the old `@zed-industries/codex-acp@0.16.0` failed with `-32603`   |

Measured detail in [`benchmarks/workflow.md`](benchmarks/workflow.md).

## Catalogue

[`../models.json`](../models.json) is the source of truth for providers and
models. Fields the router cares about:

- `tier`: `default`, `strong`, `review`, `light`, `fallback`, `capacity`,
  `free-text` and `frontier`. **`frontier` is never chosen automatically** (the
  router filters it out even when `enabled`); only with an explicit `--model`.
- `capabilities`: `code`, `review`, `text`, `tools` (1–5).
- `context` and `costPerMillion`.
- `retention`: `zero`, `unknown` or `may-train`.
- `enabled`: a model that is documented but not usable is not routed.

Online benchmark rankings are not imported: they change, they do not measure
tools and they do not know this hub. Tiers are a local decision; latency,
failures and cost come from `hubctl report`.

## Codex: models and adapter

Capability: **Astra > Sol > Terra > Luna**. Policy (2026-11-08):

| Model                     | Version | Use                                                  | Automatic                      |
|---------------------------|---------|------------------------------------------------------|--------------------------------|
| **Terra** `gpt-6.1-terra` | 6.1     | Codex default: day to day, review, text, vision     | yes                            |
| **Sol** `gpt-6.1-sol`     | 6.1     | hard coding, terminal, long tasks                    | yes, as escalation             |
| **Luna** `gpt-6-luna`     | 6.0     | volume, extraction, summaries                        | yes, as a last resort          |
| **Astra** `gpt-6-astra`   | 6.0     | exceptional work                                     | **explicit only** (`frontier`) |
| **Opus 5.5** (Claude)     | —       | exceptional work                                     | **explicit only** (`frontier`) |

"Latest version" comes from `~/.codex/models_cache.json`: the highest in each
family. `hubctl models --codex` shows it and `doctor` warns when `models.json`
falls behind; neither rewrites the file.

Adapter: `@agentclientprotocol/codex-acp@2.6.0`, with the version pinned. It is
maintained, speaks ACP v1 and v2 and starts the Codex App Server with
`@openai/codex ^0.166.0`. The previous one, `@zed-industries/codex-acp@0.16.0`, is
frozen, embeds Codex 0.137 and fails with `-32603` on 6.x models. `doctor` fails
if it reappears. **There is no home-made shim**: a homegrown bridge would be
another adapter to maintain and audit, which is exactly what the maintained
package already does. If 2.6.0 does not negotiate ACP v1, stop and report.

Consent: `allow-all` only under `D:/Workspaces/AgenticHub` or the bench temp
directory, at $0.50 per call. Retention: `unknown`.

## Router input and output

```
route({ task, risk, budget, sensitivity })
  -> { agent, model, topology, reason, fallbacks }
```

Rules, in order:

1. **Filter** by capability, context, retention and `enabled`.
2. **Risk**: scope or consequence → `strong`.
3. **Cost**: if the strong model exceeds the daily limit, do not escalate.
4. **Health**: an agent with recent failures or timeouts loses priority.
5. **Tie**: the cheapest and fastest wins.
6. **Fallbacks**: the agent's model chain, then the other agent if the quota is
   exhausted.

The first version is **advisory**: `route --explain` explains the choice; it
launches no fan-out and spends nothing. `run` stays explicit.

## Topologies

| Level  | Topology                                        | When                                              |
|--------|-------------------------------------------------|---------------------------------------------------|
| **L0** | OpenCode alone                                  | default; most of the work                         |
| **L1** | Claude `sonnet` alone                           | multi-module, high risk, or L0 failed             |
| **L2** | OpenCode implements + Claude reviews            | failure is expensive; read-only review            |
| **L3** | OpenCode + Hermes (text) + Claude synthesizes   | ambiguous ideas or summaries; never code in Hermes |

L2 review is not used by default: in the seeded test OpenCode already found the
bug in 8 s. It is worth paying for when the change touches permissions, money,
secrets or several modules.

## Reasoning effort (`effort`)

`hub-acp --effort`, and the `effort` parameter of `ask_agent`/`fanout` in MCP, are
translated to each agent's own option: `effort` in OpenCode and `reasoning_effort`
in Codex (see `"effort"` in `acp/agents.json`). Claude declares no option, so the
hub warns and ignores the parameter.

| Task | `effort` |
|---|---|
| Text, documentation, summaries, review of a small diff, mechanical edits | `low` |
| Normal code | not set (the agent's default) |
| Debugging something hard, or a change across several modules | `high` |

Measured on 2026-11-08 in OpenCode (DeepSeek V4.1 Flash): rewriting the ROADMAP
with the default effort took 314 s, of which 296 s was reasoning (21,000 reasoning
tokens for 4,300 of text). With the same short task, `low` cut reasoning from 319
to 16 tokens. For text-only work, `low` is the sensible default.

## Limits

- Enforced by `consent.json` `limits`: Claude and OpenCode at $2 per call and
  $5/day per agent; Codex at $0.50 per call and $5/day. They clamp the budget the
  caller asks for, including the MCP default of $3.
- The router's `--daily-ceiling` ($3) is advisory only: it stops escalating but
  blocks nothing.
- OpenRouter: provider and model `openrouter/auto` documented, `enabled:false`.
  The key goes in `OPENROUTER_API_KEY`; no calls are made without a balance.
- `:free` models receive no secrets or `.env`.

## Decision examples

| Question                                      | Decision                            |
|-----------------------------------------------|-------------------------------------|
| "Fix this failing test in one module"         | L0 OpenCode                         |
| "Rename this API across 6 packages"           | L1 Claude                           |
| "Review this diff before publishing"          | L2 OpenCode + Claude                |
| "Summarize these notes and suggest names"     | L0 OpenCode or manual Hermes (text) |
| "I need another provider because there is no quota" | OpenRouter, only with a balance |

## What it does not do

- It does not pick four agents because they exist.
- It does not send automatic fan-out.
- It does not override an explicit `--model`.
- It does not use a model with `enabled:false`.
