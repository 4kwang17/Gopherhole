# Gopherhole: status and remaining work

Working notes for the Kiroween 2026 entry. Times are local (GMT+11). Hard deadline: Saturday 5 December, 9:00 am. Aim to submit Friday night.

Last updated: Wednesday 2 December.

## Where it stands

Built and passing its tests (935 tests, every package typechecks, `npm run build` succeeds):

| Part | State |
|---|---|
| `packages/core` | Gopher codec, HTML compiler, renderer with token budgets; property tests for the eight invariants |
| `packages/adapter-web` | Selector scheme, guarded fetching, robots.txt, cache; tested against the real compiler and the demo site |
| `packages/demo-site` | Fictional news site with search, 14 fixed facts, 14 planted hidden instructions |
| `packages/server` | Gopher daemon, HTTP API, MCP endpoint, static client; checked by hand with `nc`, `curl` and a browser |
| `apps/web` | Terminal browser, bloat gauge, replay view (empty until the benchmark runs) |
| `bench` | Static-size and hidden-instruction tables generated; three-arm runner built and tested with a scripted stand-in for the model |

Checked against live sites on 28 November: the RFC 1436 page and the Wikipedia article on Gopher compile and browse over raw Gopher.

This code was written with Claude Code, not with Kiro. See "Kiro" below: that matters for eligibility.

## Not done

1. **Kiro use.** Started: a custom agent with hooks, two features built by Kiro from its own specs (the Google Cloud deployment, the run-count reporting), and a batch of follow-up fixes. See `docs/kiro-log.md`. It is still a small share of the code base. The free plan's 50 credits a month are half used (25.14 on 28 November; they reset on 1 December).
2. **Devpost project.** Registered on 28 November as a team of two. The draft "Gopherhole" is 3 of 5 steps done: team, overview and additional info are complete. Category entered: Frankenstein (the other Gopher gateways in this hackathon are resurrection entries; this one is a 1991 protocol stitched to MCP agents). It can be changed until the deadline. Still missing before it can be submitted:
   - the demo video URL: entered on 2 December (the draft is now 4 of 5 steps; only Submit is left);
   - for Best Student Project: LinkedIn profile, student email, year and degree, and school for each member (not entered yet, so no bonus prize is selected);
   - blog and social post URLs, if entering those prizes.
   The Kiro write-up in the draft says plainly that the first version was written with Claude Code. Update it as more is built in Kiro.
3. **Submission materials.** The demo video is made: `video/out/gopherhole-demo.mp4`, 2:45, 1920 x 1080, captions and no sound (see `docs/video-script.md`). Uploaded to YouTube on 2 December, public: https://youtu.be/eWit47cdxHM (checked: public, plays, 2:45). Its URL is in the Devpost draft. Blog post and social post are not started.

## Done on 2 December

- **Demo video** uploaded to YouTube, public: https://youtu.be/eWit47cdxHM.
- **Devpost draft** at 4 of 5 steps: video URL entered, the GitHub repository added as a second "Try it out" link. Checked: category Frankenstein, repository and app URLs, testing instructions, the Kiro write-up and the disclosure are filled in; both teammates are on the team (no pending invite). No bonus prize selected. Only Submit is left (it asks to agree to the rules). After 4 December, 2:00 pm PT the submission is locked: do not change the repository, video or app until winners are announced (fork to keep building).
- **GitHub** brought up to date: the five commits of 28 November that had not been pushed (Kiro session 5, the video recorder, plan updates).
- **README** says how the project was built (Claude Code first, then Kiro) and links the video and the live instance.
- **Prompt caching in the benchmark** (written with Claude Code). `run` now sends top-level `cache_control: { type: 'ephemeral' }` unless `--no-cache`; each trace records which. The token figures do not depend on it, because the measure already sums cached and uncached input. One results folder holds one setup: `run` and `report` refuse to mix the two. The recorded results in `bench/results/` were all run without caching and are unchanged.

## Done on 28 November

- **Replay view and deploy checks.** The run counts that ran together, the six-decimal times, and the two false failures in `deploy.sh` were fixed by Kiro (session 5 in `docs/kiro-log.md`) and deployed.
- **GitHub.** Public at https://github.com/4kwang17/Gopherhole, MIT license detected, `.kiro/` at the root. Traces were redacted before the first push (see `bench/results/traces/REDACTIONS.md`). The live gateway's User-Agent names the repository.
- **HTTPS.** Enabled with `deploy.sh --tls`.
- **Benchmark with a model.** 20 tasks, three arms, Claude Opus 5.5: markdown and Gopherhole 3 runs per task, raw HTML 1 run per task. Results are in `bench/results/summary.md`. Cost about $67 at list price, pilot and re-runs included.
- **Deployment.** Live on a Google Compute Engine e2-micro VM (`gopherhole`, us-west1-b, address 136.87.128.176): Gopher on port 70 and the web client, API and MCP endpoint over HTTPS, at `136-87-128-176.sslip.io`. The app must stay up through judging (16 December to 29 January).

## Competing entries

Found on Devpost on 28 November, already submitted to Kiroween 2026: at least two gateways that turn web pages into Gopher menus (one with a bloat meter, both speaking real Gopher) and a Gopher browser. Neither gateway targets AI agents or offers MCP tools. So "web page to Gopher menu" is not the differentiator. Lead with what only this entry has: the MCP tools with token budgets, the measured comparison against a markdown reader, and the hidden-instruction table. The draft is entered under Frankenstein (a 1991 protocol stitched to MCP agents) for that reason.

## Kiro

The rules say the application must be built with Kiro and that insufficient use is grounds for disqualification. One fifth of the score is the depth of Kiro use. The write-up has to describe what Kiro actually did, so it can only claim work that was done in Kiro.

Real work that is still open and suits Kiro:

- **Property tests through specs.** Create a spec for an existing part (start with the codec) from `gopher-protocol.md`, let Kiro derive correctness properties, and compare them with the property tests already in `packages/core`. Anything it finds is a genuine result. Correctness properties exist only in the Kiro IDE.
- **New features as specs.** Candidates that are not built: hiding search items that robots.txt would refuse; detecting white-on-white text set by inline style; a bloat leaderboard page for the allowlisted sites; a `/api/source` route so the client can show markdown beside the menu.
- **The Kiro power** in `power/` (`plugin.json`, `skills/`, `mcp.json`) that installs the MCP server. Not started.
- **Hooks**, created in Kiro's hook editor: run the core tests when a file under `packages/core/` is saved; regenerate the benchmark tables when `bench/results/` changes.
- **MCP dogfooding.** Add the running gateway to `.kiro/settings/mcp.json` and have Kiro read documentation through it.
- **A reviewer agent** in `.kiro/agents/` that checks changes against `gopher-protocol.md`. Custom agents do not load steering automatically; list the steering files under `resources`.
- **Steering.** The seven files in `.kiro/steering/` are in use and current. They were drafted outside Kiro.

## Benchmark run

- Credentials: `ANTHROPIC_API_KEY` in `.env` at the repository root (git ignores it) if set; otherwise the SDK uses the `ant auth login` profile, which is what the 28 November run used. If the login has expired, run `ant auth login`.
- Prompt caching is on by default (`--no-cache` turns it off). A new run with caching goes in a new `--results` folder, because `bench/results/` holds runs without it.
- `npm run bench -- run` prints the plan and stops. It executes only with `--confirm`.
- The model is `BENCH_MODEL` (default `claude-opus-5-5`). The plan's rough upper estimate for the full set (20 tasks, 3 arms, 3 runs) is about 61 million input tokens, nearly all of it from the raw-HTML arm; at Opus 5.5 list prices that is roughly $390 without caching. A first pass with `--runs 1` or `--tasks` costs far less.
- Fix the task list before the first full run and do not trim it afterwards.
- After a run, `npm run bench -- report` writes `summary.md` and `replay.json`, and the web client's replay view fills in.
- Decision gate: if Gopherhole does not clearly beat the markdown arm on tokens per task, lead the pitch with the small first response, deterministic navigation and the hidden-instruction table instead.

## Deployment

Google Cloud, on a Compute Engine VM. Cloud Run cannot be used for the Gopher port: its public ingress is HTTP and gRPC only, and custom TCP is reachable only from inside a VPC (checked in Google's container contract page on 28 November).

- The free tier lists one e2-micro VM per month in us-west1, us-central1 or us-east1, with 30 GB of standard disk and 1 GB of outbound transfer from North America (destinations in Australia and China excluded). That page does not say whether the public IPv4 address is covered; check the price before creating anything.
- The server bundle runs without `node_modules`, so the VM needs only Node.js, `packages/server/dist/main.js`, `apps/web/dist` and `bench/results`.
- Open TCP 70 for Gopher and 80/443 for the web client. Binding port 70 needs either a capability on the service or a redirect to 7070.

Steps:

1. Create the VM and firewall rules (billable; confirm cost first).
2. Set `GOPHER_PUBLIC_HOST` to the real hostname and `REPO_URL` to the GitHub URL (it goes into the User-Agent).
3. Check each allowlisted site's robots.txt and terms before making the gateway public.
4. Done when `printf '\r\n' | nc <host> 70` returns the root menu from outside.

`Dockerfile` and `fly.toml` remain in the repository, untested, as an alternative.

## Schedule

| Day | Goal |
|---|---|
| Sat 28 | Done: joined the hackathon, GitHub repository pushed, deployed, benchmark run. Still open: request the Kiro credits, install the Kiro IDE |
| Sun 29 | First Kiro spec (codec properties); hooks; add the gateway as an MCP server in Kiro |
| Mon 30 | Deploy; confirm port 70 works from outside |
| Tue 1 | Benchmark run; choose the headline claim from real numbers |
| Wed 2 | One or two features built in Kiro from specs; the Kiro power |
| Thu 3 | Polish; README from final numbers; rehearse the demo |
| Fri 4 | Video, Kiro write-up, blog post, social post, submit |

The credit request form closes Wednesday 2 December, 7:00 am, and review can take 48 business hours, so request them first.

## Submission checklist

- [x] Public GitHub repository, license visible in About, `.kiro/` at the root and not ignored (checked 2 December)
- [ ] Working URL, plus the Gopher host and port
- [ ] Text description of features
- [x] Demo video under 3 minutes, public on YouTube, no third-party logos or copyrighted music (2:45, no logos, silent audio track; public at https://youtu.be/eWit47cdxHM; in the Devpost draft)
- [ ] Write-up of how Kiro was used, accurate about what Kiro did
- [x] Category: Frankenstein (as entered in the draft; see item 2 above)
- [ ] Best Student Project: LinkedIn profile, student email, year and degree, school name
- [ ] Blog post URL (must say it was written for the Kiroween 2026 hackathon)
- [ ] Social post URL (post must start with `#KiroweenHackathon26`)
