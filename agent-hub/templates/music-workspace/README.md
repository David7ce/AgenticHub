# Music workspace (template)

A workspace folder for agent-driven music production in Bitwig, using the music MCP servers that live in their
own repositories. Copy this folder next to your projects and replace the placeholders:

| Placeholder | Meaning |
|---|---|
| `__HUB_DIR__` | this AgenticHub clone |
| `__DAW_MCP_DIR__` | clone of daw-mcp, built with `npm run build` in `mcp-server/`, extension installed in Bitwig |
| `__AUDIO2SCORE_DIR__` | clone of audio2score-mcp with its Python 3.11 `venv` |

Files: [`.mcp.json`](.mcp.json) (the two servers), [`.claude/settings.json`](.claude/settings.json) (what runs
freely and what asks the owner), [`AGENTS.md`](AGENTS.md) (the compose, render, analyze, revise loop).

Dispatch from the hub with the folder as `cwd`:

```
ask_agent { agent: "claude", cwd: "<this folder>", permission: "ask", background: true, prompt: "..." }
```

The hub holds each permission request for the owner; answer it with `job_status` then `permission_answer`.
Verified end to end on 2026-12-11 (Claude, Bitwig 6.1.10): create a clip, write notes, read them back, delete the clip, six held requests, about $0.06. Under the hub every tool call is held, including reads; the `allow` list in `.claude/settings.json` only applies to a session opened directly in this folder.
This template adds no orchestration code: it only wires existing pieces. Keep personal paths out of tracked files.
