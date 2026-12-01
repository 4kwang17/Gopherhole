# Design: Codec Correctness Properties

## Coverage table

| Property | Status | Existing test name / location |
|---|---|---|
| P1 — Menu round trip | **Covered** | `codec.property.test.ts` › "invariant 1: menu round trip" › "parsing a serialized valid menu returns the same menu" + bare-LF variant |
| P2 — No forged items | **Partly covered** | `codec.test.ts` › "strips forbidden characters on the way out" checks the item count is 2 (not the item count equals the input item count for arbitrary inputs). `codec.property.test.ts` › "invariant 4: termination" checks line count = item count for hostile menus but does not assert the _parsed_ item count equals the input item count. |
| P3 — Text round trip | **Covered** | `codec.property.test.ts` › "invariant 3: text round trip" |
| P4 — Termination | **Covered** | `codec.property.test.ts` › "invariant 4: termination" (both menu and text variants) |
| P5 — Forbidden chars absent from wire | **Missing** | The unit test in `codec.test.ts` checks one hostile string; there is no property test that exhaustively verifies no TAB/CR/LF/NUL appears in item fields in the wire for arbitrary inputs. |
| P6 — Display-string length limit | **Partly covered** | `codec.test.ts` › `clampDisplay` has three unit tests including surrogate-pair handling. No property test over arbitrary strings. |
| P7 — Port round trip | **Partly covered** | `codec.test.ts` › "reads a bad port as 0" is a unit test on two inputs; "writes exactly one type character and a valid port" tests three inputs. No exhaustive property test over the full 0–65535 range and all hostile values. |
| P8 — Type: exactly one code point | **Partly covered** | `codec.test.ts` › "writes exactly one type character" checks three specific inputs. `codec.test.ts` › "keeps an astral type character whole" checks one astral. No property test over arbitrary type strings. |
| P9 — `sanitizeField` non-expanding and idempotent | **Missing** | No property test verifies that `sanitizeField` never increases the UTF-8 byte length of its input, or that applying it twice yields the same result. The 255-byte selector cap is the renderer's responsibility and is covered by `compiler.property.test.ts` invariant 5. |
| P10 — `parseRequest` correctness | **Partly covered** | `codec.test.ts` › "parseRequest" has six unit cases. No property test for arbitrary selectors and search strings without forbidden characters. |
| P11 — `formatMenuCompact` ≤ wire | **Covered** | `codec.property.test.ts` › "formatMenuCompact" › "is never longer than the wire form, in characters or bytes" |

## Summary

- **Covered (no work needed):** P1, P3, P4, P11
- **Partly covered (need a property test):** P2 (parsed count = input count for arbitrary menus), P6 (clampDisplay over arbitrary strings), P7 (port round trip over full range), P8 (type: exactly one code point for arbitrary strings), P10 (parseRequest for arbitrary inputs)
- **Missing (need new property tests):** P5 (no forbidden chars in wire fields)

P9 is a special case: `serializeMenu` does not truncate selectors and the 255-byte cap is
the renderer's responsibility, already covered by `compiler.property.test.ts` invariant 5.
What we can assert at the codec level is that `sanitizeField` never _increases_ the byte
length of a field (it only removes characters), and that applying it twice gives the same
result (idempotence). These are the properties T7 adds.

## Architecture decisions

All new tests live in `packages/core/src/codec.property.test.ts`, which already contains
the other codec invariants. Each new property uses the existing `hostileString` and `runs`
helpers from `test-helpers.ts`. No changes to codec behaviour are expected; if a property
fails, the counterexample is reported before any fix is considered.

## Affected packages

- `packages/core/src/codec.property.test.ts` — new and extended property tests
- No production code changes expected.
