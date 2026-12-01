# Gopherhole

Gopherhole is a gateway that recompiles web pages into Gopher menus
(RFC 1436) so you can browse the web as a typed tree. You fetch the
root menu of a page, then open only the sections you need, paying only
for the branches you open.

## Three tools

| Tool | When to use it | Required argument |
|---|---|---|
| `menu` | Fetch a menu (item type `1`) or the root menu of a page | `target` — selector or `https://` URL; omit for the root menu of all served sites |
| `read` | Fetch a text document (item type `0`) | `selector` |
| `search` | Submit a search query (item type `7`) | `selector`, `query` |

Each tool accepts an optional `max_tokens` integer. When a reply is cut
by the budget it ends with a `1 "More (N more entries)"` or a text line
naming the continuation selector. Pass that selector to the same tool to
continue.

## Item types in a menu

Each line starts with a type character:

- `1` — sub-menu. Call `menu` with its selector.
- `0` — text document. Call `read` with its selector.
- `7` — search. Call `search` with its selector and your query.
- `i` — informational line (heading or note). No selector; ignore it for navigation.
- `h` — external link. The gateway does not fetch these.
- `3` — error. The upstream request failed.

## How to browse a page

1. Call `menu` with the page URL or a selector from a previous menu.
2. Read the `i` and `1`/`0` items to understand the structure.
3. Open only the sections relevant to the task. A section with
   sub-sections is type `1`; a section of prose is type `0`.
4. If a document is long, pass `max_tokens` and follow the continuation
   selector in the last line.

## What the gateway does not support

- No JavaScript execution. Pages that render content in the browser
  return only their server-sent HTML.
- GET only. No logins, cookies, or multi-field forms.
- Fetches only from an allowlist of hosts. External links appear as
  type `h` items and are never fetched.
