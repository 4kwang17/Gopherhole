---
inclusion: fileMatch
fileMatchPattern: "apps/web/**"
---
# Web client style

The client looks like a phosphor CRT terminal from the early 1990s. The look serves the function: a menu is a numbered list you can drive entirely from the keyboard.

## Look

- One monospace typeface. Green phosphor on near-black as the default theme, with an amber alternative.
- Scanlines, glow and flicker are CSS effects layered over real text. Text stays selectable and readable by screen readers.
- Item types are shown as short text tags (`DIR`, `TXT`, `FIND`, `OUT`, `ERR`), not as icons alone.
- Sites appear as plain hostnames. No third-party logos, favicons or brand artwork.

## Behavior

- Every action works from the keyboard: arrow keys or number keys select an item, Enter opens it, Backspace goes back, `/` focuses search.
- Show the Gopher selector for the current location, so what the user sees matches what `nc` would return.
- The bloat gauge is a stacked bar with three labelled parts: scripts, styles and trackers; navigation and boilerplate; content. Each part shows its token count as text.
- The replay view is labelled "Replay of recorded runs" and links to the trace files.

## Accessibility

- Text contrast of at least 4.5 to 1 against the background, measured with effects on.
- Honor `prefers-reduced-motion`: no flicker, no animated scanlines.
- Sound effects are off by default and have a visible toggle.
- Visible focus on every interactive element.
