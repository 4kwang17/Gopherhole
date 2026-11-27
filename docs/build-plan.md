# Gopherhole: status and remaining work

Working notes for the Kiroween 2026 entry. Times are local (GMT+11). Hard deadline: Saturday 5 December, 9:00 am. Aim to submit Friday night.

Last updated: Saturday 28 November.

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

1. **Kiro use.** Required by the rules; nothing has been done in Kiro yet.
2. **Benchmark run with a model.** Needs an API key and a decision on model and budget.
3. **Deployment.** `Dockerfile` and `fly.toml` are written but have never been run.
4. **Git and GitHub.** No repository exists yet. The rules need a public GitHub repository with the license visible and `.kiro/` committed.
5. **Submission materials.** Video, write-up, blog post, social post.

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

- `npm run bench -- run` prints the plan and stops. It executes only with `--confirm`.
- The model is `BENCH_MODEL` (default `claude-opus-5-5`). The plan's rough upper estimate for the full set (20 tasks, 3 arms, 3 runs) is about 61 million input tokens, nearly all of it from the raw-HTML arm; at Opus 5.5 list prices that is roughly $390. A first pass with `--runs 1` or `--tasks` costs far less.
- Fix the task list before the first full run and do not trim it afterwards.
- After a run, `npm run bench -- report` writes `summary.md` and `replay.json`, and the web client's replay view fills in.
- Decision gate: if Gopherhole does not clearly beat the markdown arm on tokens per task, lead the pitch with the small first response, deterministic navigation and the hidden-instruction table instead.

## Deployment

1. Pick a host with a raw TCP port (Fly.io or a small VM). Port 70 on Fly needs a dedicated IPv4 address.
2. Set `GOPHER_PUBLIC_HOST` to the real hostname and `REPO_URL` to the GitHub URL (it goes into the User-Agent).
3. Check each allowlisted site's robots.txt and terms before making the gateway public.
4. Done when `printf '\r\n' | nc <host> 70` returns the root menu from outside.

## Schedule

| Day | Goal |
|---|---|
| Sat 28 | Join the hackathon, request the Kiro credits, install the Kiro IDE, create the GitHub repository and push |
| Sun 29 | First Kiro spec (codec properties); hooks; add the gateway as an MCP server in Kiro |
| Mon 30 | Deploy; confirm port 70 works from outside |
| Tue 1 | Benchmark run; choose the headline claim from real numbers |
| Wed 2 | One or two features built in Kiro from specs; the Kiro power |
| Thu 3 | Polish; README from final numbers; rehearse the demo |
| Fri 4 | Video, Kiro write-up, blog post, social post, submit |

The credit request form closes Wednesday 2 December, 7:00 am, and review can take 48 business hours, so request them first.

## Submission checklist

- [ ] Public GitHub repository, license visible in About, `.kiro/` at the root and not ignored
- [ ] Working URL, plus the Gopher host and port
- [ ] Text description of features
- [ ] Demo video under 3 minutes, public on YouTube, no third-party logos or copyrighted music
- [ ] Write-up of how Kiro was used, accurate about what Kiro did
- [ ] Category: Resurrection
- [ ] Best Student Project: LinkedIn profile, student email, year and degree, school name
- [ ] Blog post URL (must say it was written for the Kiroween 2026 hackathon)
- [ ] Social post URL (post must start with `#KiroweenHackathon26`)
