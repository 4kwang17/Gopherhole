# Requirements: Kiro power for Gopherhole

## User stories

1. As a Kiro user, I want to install the Gopherhole power so that the
   `menu`, `read`, and `search` tools are available in my Kiro session
   without any manual MCP configuration.

2. As a Kiro user, when I mention browsing documentation, reading a web
   page, or reducing token usage, I want the power to activate
   automatically so the tools load into context.

3. As a Kiro agent, when the power is active, I want clear instructions
   on when to use each tool (`menu` to navigate, `read` for text
   documents, `search` for single-field searches) so I make efficient
   use of the Gopher tree.

4. As a Kiro agent, when the power is active, I want guidance on passing
   a `max_tokens` budget when reading long documents, so I open only the
   sections I need and avoid exceeding the context window.

5. As a Kiro user, I want all descriptions in the power to be accurate
   about what the deployed gateway does and does not support, so I am
   not misled.

## Acceptance criteria (EARS)

- **REQ-1** When a user installs the power from the `power/` folder, Kiro
  registers an MCP server named `gopherhole` pointing to
  `https://136-87-128-176.sslip.io/mcp` over Streamable HTTP with no
  credentials required.

- **REQ-2** When the agent sees keywords such as "browse", "documentation",
  "web page", "gopher", "gopherhole", "token budget", or "read docs" in a
  conversation, the power activates and the tools become available.

- **REQ-3** When the power activates, the agent reads `dev.kiro/INSTRUCTIONS.md`
  and understands: (a) what the three tools do, (b) which item types map
  to which tool, (c) that it should fetch the root menu first and open
  only the sections it needs, (d) that `max_tokens` caps a reply and a
  cut response ends with a "more" item.

- **REQ-4** When a text document or menu is likely to be long, the agent
  passes a `max_tokens` budget and follows the continuation selector in
  the "more" item rather than fetching everything.

- **REQ-5** No claim in any power file states something untrue of the
  deployed gateway: no JavaScript execution, GET only, no logins,
  content is served from an allowlist of hosts.

- **REQ-6** No number appears in any power file that does not come from
  `bench/results/`.

- **REQ-7** The power's `plugin.json` validates against the Agent Plugins
  schema `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`.

- **REQ-8** The power's `mcp.json` validates against the Agent Plugins
  schema `https://agent-plugins.org/schemas/1.0.0/mcp.schema.json`.

- **REQ-9** `npm test` continues to pass after the power files are added.
