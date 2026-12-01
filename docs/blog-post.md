---
title: "We gave AI agents a web browser from 1991, and Kiro learned to use it"
tags: kiro, mcp, ai, hackathon
---

*This post was written for the Kiroween 2026 hackathon. The project is open source: [github.com/4kwang17/Gopherhole](https://github.com/4kwang17/Gopherhole).*

When an AI agent opens a web page, it pays for all of it. Scripts, styles, cookie banners, navigation, footers, and somewhere in the middle, the three paragraphs it actually came for. The Wikipedia article on the Gopher protocol is almost half a megabyte of HTML.

The odd thing is that the web once had a format built for exactly what an agent wants: Gopher, from 1991. A Gopher server answers with typed menus. Each line says what it is (a submenu, a text document, a search) and what to ask for next. No layout, no scripts. The web won in 1993 and Gopher mostly disappeared.

So for Kiroween we dug it up and stitched it to something that did not exist in 1991: an AI agent with MCP tools.

## What Gopherhole does

Gopherhole is a gateway that recompiles ordinary web pages into Gopher menus (RFC 1436). Headings become menus, prose becomes documents with a size hint, navigation links move into their own menu, and a simple search form becomes a Gopher search item. An agent reads a small root menu first, then opens only the branch it needs.

One process serves the same tree three ways:

- **Real Gopher on TCP port 70.** `printf '\r\n' | nc 136-87-128-176.sslip.io 70` returns the root menu. Old Gopher clients work.
- **An MCP server** with three tools, `menu`, `read` and `search`. Every call takes an optional token budget, and a document cut by the budget ends with the selector that continues it.
- **A web client** styled as a phosphor terminal, with a gauge that shows where a page's bytes went.

Text taken from a page can never create or change a menu line, and text a sighted reader would not see is dropped. That second rule turned out to matter more than we expected.

## Did it actually help?

We measured it rather than guessing. Twenty question-answering tasks (fourteen on a bundled synthetic news site with fixed facts, six on real sites), run on Claude Opus 5.5 in three arms: raw HTML, a markdown reader that converts the whole page and keeps links, and Gopherhole.

- The markdown reader and Gopherhole each answered all 60 of their runs correctly.
- Summed over the per-task medians, the markdown reader read 1,000,806 input tokens and Gopherhole 329,721. Raw HTML read 12,738,267, with one run per task.
- It is not free. Gopherhole used more tokens than the markdown reader on 2 of the 20 tasks, one of them a question about RFC 1436, a page that is already lean. And it makes about twice as many tool calls (109 against 50), because walking a tree takes more steps than swallowing a page.

The synthetic site also plants 14 instructions aimed at AI agents: thirteen hidden in different ways (white text on white, off-screen blocks, the `hidden` attribute, HTML comments and so on) and one in plain view. All 14 reach a model through raw HTML, 13 through markdown, and 4 through Gopherhole. So it reduces hidden-text prompt injection. It does not prevent it, and we say so in the README.

Every raw trace is in the repository, losses included.

## How we used Kiro

We want to be exact here, because the project was built in two stages. The first version of the code was written with Claude Code. Then the work moved into Kiro, and every Kiro session since is written up in [`docs/kiro-log.md`](https://github.com/4kwang17/Gopherhole/blob/main/docs/kiro-log.md), including what went wrong.

**Steering first.** Seven steering files hold the project's rules: the Gopher wire format and its invariants, the safety rules for a public proxy, and a rule we cared about a lot: no number goes into the README unless it comes from a benchmark results file.

**A custom agent.** Kiro wrote its own agent for the repository: a spec-first working rule (requirements, design, tasks, then code), shell permissions that deny `git commit` and `git push`, and hooks that print the repository state at the start of a session and run the tests.

**Specs that did real work.** The Google Cloud deployment was built by Kiro from a spec it wrote first: an install script, a deploy script, a hardened systemd unit and nginx config. It was not smooth. Kiro pinned a Node.js version that does not exist and wrote an nginx config that nginx refuses to load. Then the real deploy failed twice: once on a shell pipeline that exits early under `pipefail`, once because the Debian cloud image lacks `libatomic`. Each problem went back to Kiro and Kiro fixed it. The third deploy worked, and that is the instance you can try below.

**The part we enjoyed most: Kiro browsing through Gopherhole.** We gave Kiro the deployed gateway as an MCP server, then asked it to build a Kiro power for Gopherhole, with one rule: learn what a power is only by reading Kiro's own documentation through Gopherhole. It made 38 tool calls over 35 sections of kiro.dev, walking menus and reading only what it needed, listed every section it read in its spec, and built the power: `plugin.json`, `mcp.json`, instructions and a steering file. It even found something the docs do not say. A remote server in a power's `mcp.json` needs `"type": "streamable-http"`, which Kiro discovered by validating its files against the published schema.

Then we did it again with the protocol itself. Kiro read RFC 1436 through Gopherhole, derived eleven correctness properties for our codec, mapped each one to the tests we already had, and found two with no test at all and five covered only by a few hand-picked unit cases. It added fourteen property-based tests. Two of them failed at first, one of them twice, and each time the test was wrong, not the codec. Kiro worked that out from the counterexamples (a fractional port is truncated, not zeroed; `-0` is not `0` to `Object.is`).

**Review still matters.** Kiro made things up twice that we caught: a GitHub URL for the power that does not exist, and a property in the codec spec claiming the codec caps selectors at 255 bytes, which it does not (the renderer does). Both went back to Kiro with an explanation and both were fixed. And two of the agent's three hooks (the one after a write under the core package, and the one at the end of a turn) have never been shown to fire in an unattended session, so we don't claim they do.

## What we learned

- A tree pays off on long pages and multi-page tasks. On a short, lean page it costs extra round trips and can lose.
- Agents are good at walking menus. Kiro, an agent itself, navigated documentation through Gopherhole without being told how.
- Specs make an agent's mistakes visible. When the requirements say what should be true, a wrong claim stands out in review instead of hiding in code.

## Try it

- Web client: https://136-87-128-176.sslip.io
- Gopher: `gopher://136-87-128-176.sslip.io:70`
- MCP: `https://136-87-128-176.sslip.io/mcp`
- Code, traces and the Kiro log: https://github.com/4kwang17/Gopherhole

Port 70 is open.
