# Demo video script (first draft)

Limit: under 3 minutes, public on YouTube, no third-party logos and no copyrighted music. Target length 2:45.

Items in [square brackets] do not exist yet. Do not record a line that depends on one until it is real: every number spoken or shown must come from `bench/results/`.

Show sites as plain hostnames. When a real site's page is on screen, keep it to the gateway's text output; do not show the site's own logo or artwork.

## Shot list

| Time | On screen | Voice |
|---|---|---|
| 0:00–0:12 | A terminal. Type `printf '\r\n' \| nc 136-87-128-176.sslip.io 70` and the root menu appears. | "This is Gopher, the protocol the web replaced in 1993. I brought it back for a reader that did not exist then: AI agents." |
| 0:12–0:30 | The web client, bloat gauge open on the Wikipedia article about Gopher. | "An agent that opens a web page pays for all of it. This article is 489,754 bytes of HTML. As markdown it is still 148,429. The menu Gopherhole serves first is 991 bytes." |
| 0:30–0:55 | Keyboard only: open the RFC 1436 page, show its sections as menu items, open section 3, then one subsection. | "Gopherhole compiles a page into a tree. Sections become menus, prose becomes documents, each with a size hint. This is the Gopher RFC itself, served back over Gopher. The agent reads the outline, then only the branch it needs." |
| 0:55–1:15 | The demo site. Press `/`, type a search, results appear as links. Then "Open the original page" beside it for two seconds. | "A search form becomes a Gopher search item, so an agent can search without a browser. This demo site is synthetic. It is built to be as heavy as an ad-supported news page, and its numbers are reported separately from real sites." |
| 1:15–1:40 | An MCP client connected to `http://136-87-128-176.sslip.io/mcp` (HTTPS once it is enabled), calling `menu`, then `read`. | "Agents use it through three MCP tools: menu, read and search. Every call takes a token budget. Same menus, same server, same bytes as the Gopher port." |
| 1:40–2:05 | The replay view: the two-page Wikipedia task, three arms side by side, token counters running. Then the summary table. | "I ran twenty tasks on Claude Opus 5.5. The markdown reader and Gopherhole each answered all sixty runs correctly. The markdown reader read about one million input tokens. Gopherhole read about three hundred and thirty thousand. It won eighteen tasks and lost two, and it makes about twice as many tool calls." |
| 2:05–2:20 | The hidden-instruction table from `bench/results/canary-survival.md`. | "The demo site hides fourteen instructions aimed at AI agents. All fourteen reach a model through raw HTML and thirteen through markdown. Four get through Gopherhole. It reduces hidden-text injection. It does not prevent it." |
| 2:20–2:40 | [Kiro on screen: the spec, the correctness properties, a hook firing, the steering files.] | "[How Kiro was used, in two sentences that match the write-up exactly. Only what Kiro actually did.]" |
| 2:40–2:45 | The root menu again, with the URL and the Gopher address. | "Gopherhole. The web, as a tree, for agents. Port 70 is open." |

## Before recording

- [x] The public Gopher port answers from outside (checked 28 November).
- [x] The benchmark has been run and `replay.json` exists, so the replay view shows recorded runs.
- [ ] Every figure in the script has been re-checked against the current files in `bench/results/`. The byte counts above are from the files generated on 28 November and will change if the pages change.
- [ ] The Kiro segment shows real sessions, not staged screens.
- [ ] Sound effects are off unless they are your own.

## Lines to avoid

- "Blocks" or "prevents" prompt injection.
- Any percentage that is not printed in a results file.
- Calling the demo site a real publication.
- Any claim about how the project was built that the repository history does not support.
