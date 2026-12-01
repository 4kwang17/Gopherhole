# Tasks: Codec Correctness Properties

## Task list

- [x] T1 — P2 (partly covered): Add a property test asserting `parseMenu(serializeMenu(M)).items.length === M.items.length` for any hostile menu (not just checking line count).
- [x] T2 — P5 (missing): Add a property test asserting that every field in the wire output of `serializeMenu` is free of TAB, CR, LF and NUL (i.e. forbidden characters never appear inside item fields in the wire, only as delimiters and line endings).
- [x] T3 — P6 (partly covered): Add a property test asserting `clampDisplay(s)` has fewer than 70 code points for any string `s`.
- [x] T4 — P7 (partly covered): Add a property test exhaustively checking valid ports (0–65535) round-trip through `serializeMenu`/`parseMenu` and hostile ports always parse back as `0`.
- [x] T5 — P8 (partly covered): Add a property test asserting the parsed type from `serializeMenu`/`parseMenu` is always exactly one Unicode code point, for any string used as a type.
- [x] T6 — P10 (partly covered): Add a property test for `parseRequest` with arbitrary selectors and search strings that contain no TAB or line-break characters, asserting the round-trip holds.
- [x] T7 — P9 (codec-level sanity): Add a property test asserting `sanitizeField(s)` never increases the UTF-8 byte length of `s` (the sanitizer is strictly non-expanding), and that `sanitizeField(sanitizeField(s)) === sanitizeField(s)` for any string (idempotence). The 255-byte selector cap is the renderer's responsibility and is covered by compiler invariant 5.
