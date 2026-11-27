---
inclusion: always
---
# Gopher protocol rules

Source of truth: RFC 1436, "The Internet Gopher Protocol", March 1993, https://www.rfc-editor.org/rfc/rfc1436.txt. If this file and the RFC disagree, the RFC wins, except for the extensions listed below.

## Wire format

- Transport is TCP, default port 70. One request per connection. The server closes the connection after responding.
- A request is a selector followed by CRLF. An empty line (CRLF alone) asks for the root menu. The server reads the selector up to, but not including, the first TAB or CRLF.
- A search request (type `7`) is the selector, a TAB, the search string, then CRLF. The response is a menu.
- A menu line is `<type><display>TAB<selector>TAB<host>TAB<port>CRLF`, where `type` is a single character. A parser must ignore extra tab-separated fields after the port.
- A menu ends with a line holding only `.` followed by CRLF.
- A text response has lines ending in CRLF and ends with a `.` line. A content line that begins with `.` is sent with one extra `.` in front; the reader strips it.
- A parser must also accept a response that ends when the connection closes without a `.` line.

## Item types we emit

| Type | Meaning | In RFC 1436 |
|---|---|---|
| `0` | text document | yes |
| `1` | menu | yes |
| `3` | error | yes |
| `7` | search | yes |
| `i` | informational line, not selectable | no |
| `h` | link that leaves the gateway | no |

We never emit the other RFC types (`2`, `4`, `5`, `6`, `8`, `9`, `+`, `T`, `g`, `I`). The parser accepts any single type character and preserves it.

## Deliberate extensions

- `i` lines carry headings and short context. Use selector `fake`, host `(NULL)`, port `0`, the convention common clients expect.
- `h` items point outside the allowlist with the selector `URL:<absolute url>`. The gateway never fetches them.
- Text is UTF-8. The RFC assumes ASCII or ISO Latin-1; current clients expect UTF-8.

## Limits

- Display string: fewer than 70 characters. Truncate longer titles with an ellipsis.
- Selector: at most 255 characters. A longer target gets a short stable id.
- TAB, CR, LF and NUL never appear in a type, display string, selector or host.
- Port is an integer from 0 to 65535.

## Invariants

Each of these should become a correctness property with a property-based test.

1. Menu round trip: parsing a serialized menu returns the same menu, for every valid menu.
2. No forged items: for any input HTML, the serialized menu parses to exactly the items the compiler produced. Text taken from a page can never add, split, remove or alter an item.
3. Text round trip: parsing a serialized text document returns the same text, including lines that start with `.` and a line that is exactly `.`.
4. Termination: every serialized menu and text response ends with exactly one terminator line, and no earlier line is a terminator.
5. Limits: every emitted item satisfies the limits above.
6. Provenance: every `1` and `7` item has a selector the gateway minted, and its target host is on the allowlist.
7. Budget: a response built with a token budget never exceeds it under the project estimator, and what was cut is reachable through a "more" item.
8. Determinism: compiling the same HTML with the same options yields byte-identical output.
