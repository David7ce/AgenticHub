# The minimum MCP set

STATUS: proposed 2026-12-22, under [Direction](direction.md).

One server is loaded everywhere. The rest are loaded only in the project that uses
them, so their tool definitions do not take context from every session.

| Where | Server | For |
|---|---|---|
| Every project | [Playwright](https://github.com/microsoft/playwright-mcp) | Browsing, testing pages, pages that need JavaScript |
| Music project | [daw-mcp](https://github.com/David7ce/daw-mcp) and [audio2score-mcp](https://github.com/David7ce/audio2score-mcp) | Bitwig or Ableton; audio to score. Template: [music workspace](../templates/music-workspace/README.md) |
| Design project | The owner's pen.dev server (not published) | Only when a preview is needed; `.pen` stays plain JSON |

The owner's installed software was reviewed on 2026-12-22: it needs no other server
for now. The per-application list is personal and stays out of this repository.

Account connectors (Raindrop, Gmail) are turned on in the chat client, not
configured in this repository.

## No MCP for now

| Software | Use instead | Add MCP when |
|---|---|---|
| Blender | `blender -b file.blend -P script.py` | Modelling interactively with Blender open. Blender Lab publishes an [official server](https://www.blender.org/lab/mcp-server/) |
| DaVinci Resolve | Nothing yet | There is a Studio licence: external scripting and Blackmagic's server are reported as Studio only |
| Scraping | The harness's web fetch, then Playwright; a script if it repeats | A real site defeats both |
| Git, GitHub, FFmpeg, adb | Command line | — |
| Penpot | pen.dev is the current design tool | Penpot becomes the tool |

## Setup (Claude Code)

```bash
# everywhere (on native Windows: ... -- cmd /c npx @playwright/mcp@0.0.88)
claude mcp add --scope user playwright -- npx @playwright/mcp@0.0.88
# in the design project only
claude mcp add pen-dev-mcp -- node <server folder>/dist/server.js
```

## Size

Tool definitions, measured 2026-12-22 by asking each server for its list: Playwright
25 tools (about 21,900 characters), daw-mcp 32 (22,500), the hub 15 tools plus
instructions (17,400). Roughly 4 characters make a token. A client that loads tools
on demand pays less.

[Playwright CLI](https://github.com/microsoft/playwright-cli) with its skill is the
alternative to the Playwright server for coding agents. Not tried here; published
comparisons of token use disagree.
