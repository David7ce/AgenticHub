# Music workspace (template)

A workspace folder for agent-driven music production in Bitwig, using the music MCP servers that live in their
own repositories. Copy this folder next to your projects and replace the placeholders:

| Placeholder | Meaning |
|---|---|
| `__HUB_DIR__` | this AgenticHub clone |
| `__DAW_MCP_DIR__` | clone of daw-mcp, built with `npm run build` in `mcp-server/`, extension installed in Bitwig |
| `__AUDIO2SCORE_DIR__` | clone of audio2score-mcp with its Python 3.11 `venv` |

Files: [`.mcp.json`](.mcp.json) (the two local servers and Suno's; on Linux and macOS the Python path is `venv/bin/python`), [`.claude/settings.json`](.claude/settings.json) (what runs
freely and what asks the owner), [`AGENTS.md`](AGENTS.md) (the compose, render, analyze, revise loop).

Open the client directly in this folder: the `allow` and `ask` lists in
`.claude/settings.json` then decide what runs without asking.

This template adds no orchestration code: it only wires existing pieces. Keep personal paths out of tracked files.
