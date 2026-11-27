---
inclusion: always
---
# Product: Gopherhole

Gopherhole is a gateway that recompiles ordinary web pages into Gopher menus (the 1991 protocol, RFC 1436) so that AI agents can browse the web as a tree of typed items instead of reading raw HTML. One process serves it three ways: real Gopher on TCP port 70, an MCP server, and a web client styled as a CRT terminal.

Thesis: the modern web is built for human eyes and ad networks. A protocol well suited to agents already existed in 1991.

## Who it is for

- Primary: developers who build AI agents and pay for every token an agent reads. They get smaller inputs, deterministic navigation and fewer hidden-text injection routes.
- Secondary: people on terminals, slow links or screen readers.

## What makes it different from a markdown reader

1. A typed tree, not a flat dump. Menus (`1`), documents (`0`) and search (`7`) are separate item types, so an agent fetches only the branch it needs.
2. Search without a browser. A single-field GET search form becomes a type `7` item.
3. Structural separation. Text from a page can never create or alter a navigable item, and hidden content is dropped.
4. It speaks the real protocol. `nc` and `lynx` work against it.

## Scope

Must have:
- HTML to menu-tree compiler for server-rendered pages.
- Gopher server on TCP port 70.
- MCP server with menu, read and search tools, each accepting a token budget.
- Type `7` search for single-field GET forms.
- Web client: terminal browser, context bloat gauge, replay of recorded benchmark runs.
- Benchmark with three arms on the same tasks: raw HTML, a local markdown reader, Gopherhole.

Nice to have, only after everything above works: a static bloat leaderboard for the allowlisted sites, a Kiro power that installs the MCP server, a small Kiro Crew app.

Out of scope. Do not build or propose these:
- Rendering JavaScript-driven pages with a headless browser.
- POST requests, multi-field forms, logins, cookies or any state-changing request.
- Mounting sites as a local filesystem.
- Letting agents publish content.
- Image conversion.

## Rules for claims

- Every number shown in the product, README, video or write-up comes from files in `bench/results/`. Never invent or round up a figure.
- Say that the gateway reduces hidden-text prompt injection. Never say it blocks or prevents prompt injection: visible text can still carry one.
- The replay view is labelled as a replay of recorded runs.

## Sites

The hosted demo fetches only from an allowlist. Candidates: Wikipedia, MDN, docs.python.org, rfc-editor.org, kiro.dev/docs, plus our own deliberately bloated fixture site. Before adding a site, check its robots.txt and terms. Show sites as plain hostnames; never reproduce third-party logos or brand artwork.

## Context

This is a solo student entry for Kiroween 2026 (Resurrection category). Hard deadline: 4 December 2026, 2:00 pm Pacific. Judging weighs five things equally: potential impact, depth of Kiro use, design, innovation, presentation. Prefer a small product that is finished and polished over a broad one that is not.
