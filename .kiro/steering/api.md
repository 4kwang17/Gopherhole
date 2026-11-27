---
inclusion: fileMatch
fileMatchPattern: ["packages/adapter-web/**", "packages/server/**", "packages/demo-site/**", "apps/web/**", "bench/**", "power/**"]
---
# Interfaces between the parts

The TypeScript contracts live in three files. Read them before changing anything that crosses a package boundary:

- `packages/core/src/types.ts`: wire model, compiled page, rendering.
- `packages/adapter-web/src/types.ts`: the gateway.
- `packages/server/src/api-types.ts`: JSON shapes of the HTTP API and the replay file.

## Selector scheme

Owned by `packages/adapter-web`. Every other part treats a selector as an opaque string, except that the empty selector is the root.

| Selector | Meaning |
|---|---|
| empty, or `/` | Root menu: the allowlisted sites, the demo site, the about document |
| `about` | Text document describing the gateway |
| `@<offset>`, `about@<offset>` | Continuation of the root menu or the about document when a token budget cut it short |
| `<host>[/<path>][?<query>]` | Root menu of a page, fetched from `https://<host>/<path>?<query>`. Example: `en.wikipedia.org/wiki/Gopher_(protocol)` |
| `<page>#<node>` | One node of that page: a section menu or a text document |
| `<page>#<node>@<offset>` | Continuation of a node that a token budget cut short |
| `<page>#:<anchor>` | The node holding the HTML element with that `id`, so a link to `page.html#history` opens the History section. Falls back to the page's root menu |
| `<page>#?<param>` | Search target for a type `7` item. The search string is appended to the page URL as `<param>=<encoded string>`, and the result page's root menu is returned |
| `~<id>` | Short stable id for a target whose selector would pass 255 bytes |
| `URL:<absolute url>` | External link in an `h` item. The gateway never fetches it |

- `<host>` is a hostname on the allowlist, or the dotless pseudo-hostname of a bundled site (`demo`).
- A leading `/` is tolerated and removed. HTTPS only.
- `#` never reaches an upstream server, which is why it separates the page from the node.
- A bundled site's pages report the pseudo-URL `https://demo/<path>` as their source. The server and the web client map it to `/demo/<path>` on the gateway's own HTTP port.
- A selector a person can type must keep working: `printf 'en.wikipedia.org/wiki/Gopher_(protocol)\r\n' | nc <host> 70`.

## HTTP routes (packages/server)

| Route | Returns |
|---|---|
| `GET /api/info` | `InfoView` |
| `GET /api/resolve?selector=&search=&max_tokens=` | `ResolveView`. `selector` may also be an `https://` URL of a served site. Failures are a menu with a type `3` item and status 200 |
| `GET /api/inspect?selector=` | `InspectView`, or status 404 with `ApiError` |
| `GET /api/replay` | `ReplayData` read from `bench/results/replay.json`, or status 404 |
| `GET /bench/results/*` | The raw benchmark traces, read-only, confined to that folder |
| `GET /healthz` | `ok` |
| `POST /mcp` | MCP over Streamable HTTP, stateless |
| `GET /demo/*` | The bundled demo site's original HTML, so a person can see the page the gateway compiled |
| anything else | The built web client (`apps/web/dist`) |

Bad input (an over-long selector, a `max_tokens` below the minimum) is status 400 with `ApiError`.

## MCP tools

Three tools, mirroring item types `1`, `0` and `7`:

- `menu({ target?, max_tokens? })`: `target` is a selector or an `https://` URL of an allowlisted site; omitted means the root menu.
- `read({ selector, max_tokens? })`
- `search({ selector, query, max_tokens? })`

A menu is returned in the compact form of `formatMenuCompact` in core: the wire format with the constant host and port left out. A document is returned as its lines joined by LF. Each tool returns whatever the selector resolves to, menu or document, so a wrong guess costs one call, not an error.

## Bundled demo site

`packages/demo-site` is a small fictional news site served from memory under the pseudo-hostname `demo`. It is deliberately bloated in the ways ad-supported pages are, it has a working single-field search, and its facts are fixed, so it gives the demo and the benchmark stable, checkable answers. It is always described as a synthetic site, never as a real one.
