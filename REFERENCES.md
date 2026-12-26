# References

Where to look things up, for people and agents. Read it when you need it, not at the
start of every session.

## When to look

Not for what a model handles well: Git, `gh`, the shell, `rg`, `jq`, common languages
and libraries. For a flag in doubt, `<command> --help` or `man` is enough. Look it up
when the tool is new or changes often, when something fails, or when a version matters.

## Order

Use the first way that answers, the cheapest one:

1. **What is already here:** the repository (`rg`), `--help`, `man`, the installed
   version of a dependency and, where there is one, the owner's notes vault.
2. **A command-line tool** that filters its output (`gh`, `curl` with `jq`).
3. **An MCP server**, when there is no good command.
4. **Fetching a page:** prefer `llms.txt`, raw Markdown or a JSON API over HTML.

## Tools that change often

| Tool | Index or entry point |
|---|---|
| Claude Code | `https://code.claude.com/docs/llms.txt` |
| Claude API and models | `https://platform.claude.com/llms.txt` |
| OpenCode | `https://opencode.ai/docs/llms.txt` |
| DeepSeek | <https://api-docs.deepseek.com> (no `llms.txt`) |
| OpenAI and ChatGPT | `https://developers.openai.com/llms.txt` |
| VS Code | `https://code.visualstudio.com/llms.txt` |
| Microsoft (Windows, PowerShell, Azure, .NET) | `mslearn search "…"` ([`@microsoft/learn-cli`](https://github.com/MicrosoftDocs/mcp), free, no account), or its MCP server `https://learn.microsoft.com/api/mcp` |
| Docker and Docker Sandboxes | `https://docs.docker.com/llms.txt` |
| Node.js | `https://nodejs.org/llms.txt` |

An `llms.txt` is an index, sometimes a very large one: never load it whole. Search it,
then fetch only the page you need:

```sh
curl -s https://code.claude.com/docs/llms.txt | grep -i hooks
```

## Other sources

| For | Source | How |
|---|---|---|
| Any other tool or library | Its official documentation, or [DevDocs](https://devdocs.io) | Fetch |
| Code, issues, releases | GitHub | `gh search code`, `gh search issues`, `gh release view`, `gh api` |
| Curated lists | `awesome-*` repositories | `gh search repos "awesome <topic>"` |
| Knowledge vaults (Markdown) | [awesome-obsidian-vault](https://github.com/obsidian-pkm-vault/awesome-obsidian-vault) | Clone the vault, then `rg` |
| Models and datasets | [Hugging Face](https://huggingface.co) | `https://huggingface.co/api/models?search=…` |
| Which local model fits a GPU, and when it beats paying | [Every Local AI](https://everylocalai.com) | Fetch. A third-party ranking: confirm on the model's own page before buying or downloading |
| What practitioners report | [Hacker News](https://news.ycombinator.com) | `https://hn.algolia.com/api/v1/search?query=…` |
| General background | Wikipedia and project wikis | `https://en.wikipedia.org/api/rest_v1/page/summary/…` |
| Talks and tutorials | YouTube, the last resort: slow and hard to check | Subtitles with `yt-dlp`, if installed |

## A command line for software that has none

Before writing an integration or adding an MCP server, look in
[CLI-Anything](https://github.com/HKUDS/CLI-Anything) (Apache-2.0): ready-made CLIs for
Blender, GIMP, LibreOffice, draw.io and more, listed at <https://clianything.cc>. Treat
each one as code from others: read what it installs (some entries run `curl | bash`) and
try it in a container. Its `cli-hub` installer sends usage analytics unless
`CLI_HUB_NO_ANALYTICS=1`. Generating a new CLI with it needs a frontier model.

## Looked at, not in use

So nobody evaluates them again from zero. None is a dependency or an endorsement; the rule for
adding anything is in [direction](agent-hub/docs/direction.md#rule-for-adding-anything).
Checked on 2026-12-26 against each project's own site and README; nothing was installed.

| Tool | What it is | Why not | Look again when |
|---|---|---|---|
| [Pi Roam](https://pi.dev/roam) ([code](https://github.com/earendil-works/pi/tree/main/apps/roam), MIT) | A coding agent and shared apps, served from your own machine to any browser, phone included | Alpha, and it needs a server that stays on. The panel and the harness cover it today | It leaves alpha, or working from the phone needs more than reading and editing the notes |
| [boat](https://boat.dev) | Cloud Linux virtual machines for agents, with SSH and Docker | Paid, from $20 a month, which the owner finds expensive. `sbx` already isolates untrusted work on this machine | An agent has to run for hours with every machine off |
| [BoxCraft](https://github.com/storytold/boxcraft) (MIT or Apache-2.0) | A virtual machine manager in Rust, like VirtualBox, with a CLI and an MCP server | No stable release, and it says it is **not a hardened sandbox**: never use it to contain an agent | It has a stable release, for ordinary virtual machines |
| [Blood](https://blood-lang.org) ([code](https://github.com/anomalyco/blood), MIT) | A systems programming language from the makers of OpenCode | Early pre-alpha: no compatibility before 1.0, its own README says not for production, and Windows is experimental. Nothing here needs a compiled language | It reaches 1.0, or OpenCode asks for it |
| [CVE MCP Server](https://github.com/mukul975/cve-mcp-server) (Apache-2.0 in its `LICENSE`, MIT on its page) | 28 tools for CVE, exploit, IP, domain and file-hash lookups | No task needs it: a project's dependencies are checked from the command line (`osv-scanner`, `npm audit`, Dependabot) without loading 28 tools. Its page and README disagree on tool names, and some tools want keys from other services | A task is real security triage: ranking many CVEs, or looking up suspicious IPs and files |

## Trust

Official documentation and source code outrank posts and videos. Check the date and the
version, and verify a command or package exists before relying on it.

## Icons, images and vectors

Free and legal: no subscriptions. Take the first that works:

1. What the project already has, or its icon library.
2. **Draw it as text:** a simple SVG written by the agent, or Mermaid for diagrams.
3. **Icons:** the [Iconify](https://iconify.design) API, no account:
   `https://api.iconify.design/search?query=…`, then `/<set>/<name>.svg`.
   The licence depends on the set (`/collections?prefix=<set>`).
4. **Brand logos:** [Simple Icons](https://simpleicons.org)
   (`https://cdn.simpleicons.org/<name>`). The marks stay trademarks: use them only to
   name the product.
5. **Images and illustrations:** [Openverse](https://openverse.org)
   (`https://api.openverse.org/v1/images/?q=…&license=cc0,pdm`) or Wikimedia Commons.
6. **Generate an image** only if none of these works and it costs nothing extra.

- Prefer CC0, public domain, MIT, ISC or Apache-2.0. CC BY needs credit; avoid NC and ND.
- Save the file in the project, do not hotlink it, and note its source and licence.
