# Codec Correctness Properties

## Context

The Gopher codec (`packages/core/src/codec.ts`) serializes and parses menus and text
documents on the wire. These properties are derived directly from RFC 1436 (§2, §3.4,
§3.5, §3.8, §3.9) and from the invariants in `.kiro/steering/gopher-protocol.md`.

---

## Properties

### P1 — Menu round trip (Invariant 1; RFC §2)

> For all valid menus M:
> `parseMenu(serializeMenu(M)) ≡ M`

A "valid menu" is one where every item's type is a single code point free of TAB, CR, LF
and NUL, every field is free of TAB, CR, LF and NUL, and the port is an integer 0–65535.

**Acceptance criteria (EARS):**
- WHEN any valid menu is serialized and then parsed, the parsed menu SHALL equal the
  original menu, field for field.
- WHEN the wire form uses bare-LF line endings (server sent LF instead of CRLF), the
  round trip SHALL still hold.

### P2 — No forged items (Invariant 2; RFC §2)

> For any display string D containing TAB, CR, LF or other framing characters:
> `serializeMenu` strips them so the wire holds exactly one line per item.

A hostile display string with embedded `\r\n1Forged\t/x\thost\t70` SHALL NOT produce
an extra item when the wire is parsed.

**Acceptance criteria (EARS):**
- WHEN any menu is serialized with arbitrarily hostile fields (fields containing the
  wire framing characters), the number of CRLF-terminated lines (excluding the
  terminator) SHALL equal the number of items.
- WHEN the wire is then parsed, the parsed item count SHALL equal the original item count.

### P3 — Text round trip (Invariant 3; RFC §2)

> For all text documents with lines free of CR and LF:
> `parseText(serializeText(D)) ≡ D`

Lines that begin with `.` (including the lone `.` and `..`) MUST survive the round trip
unchanged via dot-stuffing.

**Acceptance criteria (EARS):**
- WHEN any text document with lines free of CR/LF is serialized and parsed, the parsed
  document SHALL equal the original.
- WHEN a line begins with `.`, the serializer SHALL prefix an extra `.`; the parser
  SHALL strip it, returning the original line.

### P4 — Termination (Invariant 4; RFC §2)

> Every serialized menu and text response ends with exactly one `.` CRLF terminator line.
> No earlier line is a terminator.

**Acceptance criteria (EARS):**
- WHEN any menu (including hostile menus) is serialized, the last CRLF-terminated line
  SHALL be exactly `.`, and NO earlier line SHALL be exactly `.`.
- WHEN any text document (including hostile documents with line-breaks inside lines) is
  serialized, the same SHALL hold.

### P5 — Sanitization is complete: forbidden characters never appear in output (RFC §3.9; steering limits)

> For all inputs to `serializeMenu` or `serializeText`, TAB, CR, LF and NUL never
> appear inside any field (type, display, selector, host).

RFC §3.9 states the display string is "displayed on a line"; TAB and line breaks in
any field would corrupt the framing.

**Acceptance criteria (EARS):**
- WHEN any menu with arbitrarily hostile fields is serialized, the resulting wire bytes
  SHALL contain no TAB, CR, LF or NUL except the CRLF line endings and the tab
  delimiters between the four fields of a line.
- WHEN any text document is serialized, the resulting wire bytes SHALL contain no NUL,
  TAB or bare CR or LF inside a content line.

### P6 — Display-string length limit (RFC §3.9; steering limits)

> `clampDisplay(s)` always returns a string of fewer than 70 Unicode code points.
> `serializeMenu` applied to any menu produces display strings that all satisfy this
> limit after sanitization.

RFC §3.9: "the user display string should be kept under 70 characters in length."

**Acceptance criteria (EARS):**
- WHEN `clampDisplay` is applied to any string, the result SHALL have fewer than 70
  code points.
- WHEN any menu (including one with display strings over 70 code points) is serialized
  and parsed, the display field of every item SHALL have fewer than 70 code points.

(Note: `serializeMenu` does not truncate automatically; `clampDisplay` is called by the
renderer before building menu items. This property checks `clampDisplay` exhaustively
and separately checks that the renderer's output never violates it. The former is
the codec-level coverage; the latter is in `compiler.property.test.ts` via invariant 5.)

### P7 — Port round trip: valid ports survive; invalid ports become 0

> `wirePort(p)` → `parsePort(wirePort(p))` is an identity for 0 ≤ p ≤ 65535.
> Any other value serializes to `"0"` and parses back to `0`.

RFC §2 uses port 70 throughout; nothing in the RFC specifies overflow handling, but
the steering rule caps the port at 65535 (the TCP maximum).

**Acceptance criteria (EARS):**
- WHEN a valid port integer (0–65535) goes through `serializeMenu`/`parseMenu`, the
  parsed port SHALL equal the original port.
- WHEN a hostile port (negative, fractional, NaN, Infinity, > 65535) goes through
  `serializeMenu`/`parseMenu`, the parsed port SHALL be `0`.

### P8 — Type character: exactly one code point, forbidden characters become `i`

> `wireType(t)` always produces exactly one Unicode code point. The empty string and
> strings whose only characters are TAB/CR/LF/NUL all become `i`.
> Any other string gives its first valid code point.

RFC §3.4 and §3.8: the first character of each directory-listing line is the item type.

**Acceptance criteria (EARS):**
- WHEN any string is used as an item type and the menu is serialized then parsed, the
  parsed type SHALL be exactly one code point.
- WHEN the type string's first (or only) code point is TAB, CR, LF or NUL, the
  serialized type SHALL be `i`.
- WHEN the type string is empty after forbidden-character removal, the serialized type
  SHALL be `i`.

### P9 — `sanitizeField` is non-expanding and idempotent (codec sanitizer contract)

> `sanitizeField` only removes characters (TAB, CR, LF, NUL); it never inserts or
> substitutes them. Therefore the UTF-8 byte length of the result is always ≤ the
> byte length of the input, and applying it a second time produces the same string.

The 255-byte selector cap is enforced by `renderNode` before menu items are built, not
by the codec. That end-to-end limit is already covered by `compiler.property.test.ts`
invariant 5 and is out of scope here.

**Acceptance criteria (EARS):**
- WHEN `sanitizeField` is applied to any string, the UTF-8 byte length of the result
  SHALL be less than or equal to the UTF-8 byte length of the input.
- WHEN `sanitizeField` is applied to any string and then applied a second time to the
  result, the second result SHALL equal the first result (idempotence).

### P10 — `parseRequest` correctness (RFC §2)

> For all selector strings S and optional search strings Q free of TAB and line breaks:
> `parseRequest(S + "\r\n")` → `{ selector: S }`
> `parseRequest(S + "\t" + Q + "\r\n")` → `{ selector: S, search: Q }`

RFC §2: "The client sends the server a selector (a line of text, which may be empty)
via a TCP connection." The search extension uses a TAB to separate the selector from
the search string.

**Acceptance criteria (EARS):**
- WHEN a request line with no TAB is parsed, the selector SHALL equal the text before
  the CRLF.
- WHEN a request line with one TAB is parsed, the selector SHALL be the text before the
  TAB and `search` SHALL be the text between the TAB and the CRLF.
- WHEN extra TABs follow the search string, only the first TAB-delimited segment after
  the selector is the search string.

### P11 — `formatMenuCompact` is never longer than the wire form (codec contract)

> For all menus M and gateway coordinates (host, port):
> `formatMenuCompact(M, { host, port }).length ≤ serializeMenu(M).length`
> and likewise in UTF-8 bytes.

This is the guarantee that a budget checked on the wire form holds for the compact form
agents receive through MCP.

**Acceptance criteria (EARS):**
- WHEN any menu is formatted compactly with any gateway coordinates, the compact form
  SHALL be no longer (in characters or UTF-8 bytes) than the wire form.
- WHEN the menu is empty, the compact form SHALL be the empty string.
