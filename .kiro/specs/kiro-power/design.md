# Design: Kiro power for Gopherhole

## Overview

The power lives at `power/` in the repository root (already referenced in
`structure.md` and the README layout). It follows the Agent Plugins
specification as documented on kiro.dev.

The power is minimal: it has no skills directory (there is no multi-step
procedure for the user to run) and no scripts. It has:

- `plugin.json` — manifest, keywords, metadata
- `mcp.json` — remote MCP server pointing at the deployed instance
- `dev.kiro/INSTRUCTIONS.md` — agent overview loaded on activation
- `dev.kiro/steering/browsing.md` — standing conventions injected while
  the power is active

## Architecture decisions

### No `skills/` directory

A skill is for a named, multi-step procedure the agent runs on request
(e.g. "run migrations"). Using the Gopherhole tools is not a procedure:
the agent decides when to call each tool based on item types it sees in
menus. The right home for that guidance is `dev.kiro/INSTRUCTIONS.md`
(read once on activation) and a steering file (applied throughout).

### Remote server, no credentials

The deployed instance at `https://136-87-128-176.sslip.io/mcp` accepts
Streamable HTTP with no authentication. The `mcp.json` uses `"url"` only;
no `headers` or `env` fields are needed.

### Steering vs INSTRUCTIONS

`INSTRUCTIONS.md` describes what the power is for and gives a compact
tool reference — the kind of content a developer reads once to orient
themselves, and the agent reads when it needs to know what tools are
available.

`dev.kiro/steering/browsing.md` carries the standing rules that should
apply throughout any conversation where the tools are in use: open the
root menu first, use `max_tokens` on long documents, and follow "more"
items. These rules need to stay in context even after `INSTRUCTIONS.md`
scrolls off.

### Keywords

Keywords that trigger activation: terms a user naturally types when they
want to browse the web or reduce token cost — "browse", "documentation",
"web page", "gopher", "gopherhole", "read docs", "token budget". The
power should not activate on every task, only when the user mentions
something that browsing the web would help with.

## Affected packages

`power/` only. No changes to any `packages/` workspace.

## File layout

```
power/
├── plugin.json
├── mcp.json
└── dev.kiro/
    ├── INSTRUCTIONS.md
    └── steering/
        └── browsing.md
```

## Sources

Every selector read through gopherhole-live during research for this
spec, with the size hint shown in the menu where available. The Agent
Plugins JSON schemas (`plugin.schema.json`, `mcp.schema.json`) were
fetched directly from agent-plugins.org for validation, not through the
gateway — the gateway serves HTML pages only and cannot retrieve raw JSON
schema files.

| Selector | Size hint | Helped? |
|---|---|---|
| `kiro.dev/docs/powers/` | root menu | Yes — found all sub-pages |
| `kiro.dev/docs/powers/#concept` | section menu | Yes — led to "What's in a power?" |
| `kiro.dev/docs/powers/#get-started` | section menu | Yes — led to create page |
| `kiro.dev/docs/powers/#what-s-in-a-power` | ~320 tokens | Yes — file layout, plugin.json/mcp.json/skills |
| `kiro.dev/docs/powers/#how-powers-differ-from-skills` | ~170 tokens | Yes — clarified skills vs steering |
| `kiro.dev/docs/powers/create/` | root menu | Yes — found all create sub-pages |
| `kiro.dev/docs/powers/create/#intro` | ~830 tokens | Yes — confirmed Agent Plugins format |
| `kiro.dev/docs/powers/create/#creating-plugin-json` | section menu | Yes — led to required/optional fields |
| `kiro.dev/docs/powers/create/#creating-plugin-json.text` | ~140 tokens | Yes — plugin.json example |
| `kiro.dev/docs/powers/create/#required-fields` | ~240 tokens | Yes — all required fields with types |
| `kiro.dev/docs/powers/create/#optional-fields` | ~140 tokens | Yes — homepage, repository, license |
| `kiro.dev/docs/powers/create/#adding-mcp-servers` | ~170 tokens | Yes — mcp.json format with schema URL |
| `kiro.dev/docs/powers/create/#adding-skills` | section menu | Yes — confirmed no skills needed |
| `kiro.dev/docs/powers/create/#adding-skills.text` | ~90 tokens | Yes — skills are for procedures |
| `kiro.dev/docs/powers/create/#skill-md` | ~190 tokens | Partial — confirmed SKILL.md format; not needed here |
| `kiro.dev/docs/powers/create/#scripts` | ~49 tokens | No — not needed |
| `kiro.dev/docs/powers/create/#references` | ~51 tokens | No — not needed |
| `kiro.dev/docs/powers/create/#adding-kiro-specific-files` | section menu | Yes — led to INSTRUCTIONS.md and steering |
| `kiro.dev/docs/powers/create/#adding-kiro-specific-files.text` | ~140 tokens | Yes — dev.kiro/ namespace explained |
| `kiro.dev/docs/powers/create/#instructions-md` | ~200 tokens | Yes — INSTRUCTIONS.md purpose and format |
| `kiro.dev/docs/powers/create/#steering-files` | ~200 tokens | Yes — steering in dev.kiro/steering/ |
| `kiro.dev/docs/powers/create/#directory-structure` | ~190 tokens | Yes — full directory example |
| `kiro.dev/docs/powers/create/#testing-locally` | ~68 tokens | Yes — validation steps |
| `kiro.dev/docs/powers/create/#sharing-your-power` | ~140 tokens | Partial — sharing details, not needed |
| `kiro.dev/docs/powers/create/#examples` | ~200 tokens | Yes — confirmed minimal power pattern |
| `kiro.dev/docs/mcp/` | root menu | Yes — led to configuration sub-pages |
| `kiro.dev/docs/mcp/#full` | ~2.2k tokens | Yes — HTTP/SSE table, confirmed remote server works |
| `kiro.dev/docs/mcp/#full@340` | continuation | Partial — additional resources, not needed |
| `kiro.dev/docs/mcp/configuration/` | root menu | Yes — led to remote server properties |
| `kiro.dev/docs/mcp/configuration/#configuration-file-structure` | section menu | Yes |
| `kiro.dev/docs/mcp/configuration/#configuration-properties` | section menu | Yes — led to remote-server properties |
| `kiro.dev/docs/mcp/configuration/#local-server` | ~140 tokens | Partial — confirmed local format for contrast |
| `kiro.dev/docs/mcp/configuration/#remote-server` | ~380 tokens | Yes — `url`, `headers`, `disabled`, `autoApprove` fields |
| `kiro.dev/docs/mcp/configuration/#example-configurations` | section menu | Yes |
| `kiro.dev/docs/mcp/configuration/#remote-server-with-headers` | ~71 tokens | Yes — example remote mcp.json with url |
