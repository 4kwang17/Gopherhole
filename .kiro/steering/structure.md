---
inclusion: always
---
# Project structure

```
.kiro/                 specs, steering, hooks, agents, settings (always committed)
packages/
  core/                pure library: menu model, Gopher codec, HTML compiler, token budget
  adapter-web/         turns a URL into input for core: fetch, allowlist, robots, cache, selector mapping
  demo-site/           the bundled, deliberately bloated fictional site, served from memory
  server/              Gopher TCP daemon, HTTP server, MCP endpoint
apps/
  web/                 CRT terminal client, bloat gauge, benchmark replay
bench/
  tasks/               benchmark task definitions
  results/             raw traces and summary tables (committed)
fixtures/              saved HTML pages used by tests, including our bloated demo page
power/                 Kiro power: plugin.json, skills/, mcp.json
docs/                  build plan and working notes
```

## Rules

- Dependencies point one way: `apps/web` and `server` depend on `adapter-web` and `core`; `adapter-web` depends on `core`; `core` and `demo-site` depend on nothing in this repository. `apps/web` imports types only (never runtime code) from `packages/server/src/api-types.ts`. `bench` sits on top of everything: it may import from any package, and it takes the agent tools from `packages/server` so the benchmark measures exactly what the MCP endpoint serves.
- `core` knows nothing about HTTP or about websites as a source. It receives HTML and a base URL and returns menus and documents. A different adapter must be able to feed it without changes to `core`.
- Tests sit next to the code as `*.test.ts`. Property tests use `*.property.test.ts`.
- Tests never touch the network. Use files in `fixtures/`.
- Never add `.kiro` or anything under it to `.gitignore`.
- A `LICENSE` file stays at the repository root.
