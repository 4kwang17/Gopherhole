# Tasks: Kiro power for Gopherhole

- [x] 1. Create `power/plugin.json` with required fields (`$schema`, `name`,
         `version`, `description`, `author`, `keywords`) and optional fields
         (`homepage`, `repository`, `license`).

- [x] 2. Create `power/mcp.json` pointing at the deployed Streamable HTTP
         endpoint (`https://136-87-128-176.sslip.io/mcp`), no credentials.

- [x] 3. Create `power/dev.kiro/INSTRUCTIONS.md` — compact overview: what the
         power is for, the three tools and when to use each, item type
         reference, how `max_tokens` and "more" items work.

- [x] 4. Create `power/dev.kiro/steering/browsing.md` — standing browsing
         conventions: start with the root menu, use `max_tokens` on long
         documents, follow "more" items, what the gateway cannot do.

- [x] 5. Validate `plugin.json` and `mcp.json` against their Agent Plugins
         schemas using Ajv (2020-12 draft), confirm no errors.

- [x] 6. Confirm `npm test` still passes.
