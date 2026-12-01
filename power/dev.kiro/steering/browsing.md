---
inclusion: auto
---
# Gopherhole browsing conventions

When the Gopherhole tools are available, follow these rules.

## Start with the menu

Always call `menu` before `read`. The root menu of a page is small;
reading the whole page as a document without looking at the menu first
wastes tokens on sections you do not need.

## Use max_tokens on long documents

Pass `max_tokens` when a document or menu is likely to be long. A good
default is 2000 tokens for a document and 500 tokens for a menu.
If the reply ends with a "More" item or a continuation line, call the
same tool with that selector to fetch the next part.

## Match the tool to the item type

- Type `1` (menu): call `menu`.
- Type `0` (text document): call `read`.
- Type `7` (search): call `search` with your query string.
- Type `h` (external link): do not call any Gopherhole tool — the
  gateway cannot fetch it.

## Copy selectors exactly

Selectors are opaque strings. Copy them from the menu line without
modification. Do not construct selectors by hand.

## What the gateway cannot do

- It does not execute JavaScript.
- It does not follow POST requests, logins, or multi-step forms.
- It fetches only from its allowlist; off-list URLs appear as `h` items.
