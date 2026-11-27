---
inclusion: always
---
# Technology

## Stack

- TypeScript in strict mode, ES modules, Node.js 26.
- npm workspaces. Do not introduce pnpm, yarn or a monorepo build tool.
- Tests: Vitest. Property-based tests for every invariant in `gopher-protocol.md`.
- HTML parsing with a parser library. No headless browser anywhere in the product.
- MCP: the official TypeScript SDK.
- Web client: Vite and React, kept small. No UI component framework.
- Check the npm registry for current versions before adding a dependency, and keep the dependency count low.

## Runtime shape

One Node process listens on two ports:
- Gopher over raw TCP. `GOPHER_PORT`, default 7070 in development and 70 in production.
- HTTP. `PORT`, default 8080. It serves the web client, a JSON API for it, and the MCP endpoint at `/mcp`.

Deployment is a single container on a host that exposes a raw TCP port (a small VM or Fly.io). Vercel cannot expose port 70, so do not target it.

## Commands

- `npm run dev` starts the server and the web client.
- `npm test` runs unit and property tests.
- `npm run build` builds everything.
- `npm run bench` runs the benchmark and writes to `bench/results/`.

Keep these four working at all times.

## Safety rules for the gateway

- GET requests only. Never send POST, cookies, credentials or custom auth headers upstream.
- Fetch only hosts on the allowlist (`ALLOWED_HOSTS`).
- Guard against server-side request forgery: resolve the hostname, refuse private, loopback and link-local addresses, and re-check after every redirect. Follow at most 3 redirects.
- Limits: response body at most 2 MB, upstream timeout 10 seconds, per-client rate limit.
- Respect robots.txt. Send a User-Agent that names the project and its repository URL. Never put a personal email address in it.
- Cache upstream responses in memory with a time-to-live.
- Upstream failures become a Gopher error item (type `3`), never a crash or a stack trace.

## Sanitizing

- Remove TAB, CR, LF and NUL from every display string, selector and host before serializing.
- Drop content a sighted reader would not see: `script`, `style`, `template`, `noscript`, comments, elements with `hidden`, `aria-hidden="true"`, or inline `display:none` / `visibility:hidden`, and zero-size elements.

## Conventions

- `packages/core` is pure: no network, filesystem, clock or randomness. Everything in it is deterministic for a given input.
- Token budgets use one documented estimator in `packages/core`. Benchmark figures use the token counts reported by the model API, not the estimator.
- No secrets in the repository. Document every variable in `.env.example`.
- Prefer plain functions and data over classes.
