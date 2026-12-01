# Demo video

Limit: under 3 minutes, public on YouTube, no third-party logos and no copyrighted music.

First version (captions only) uploaded on 2 December, public: https://youtu.be/eWit47cdxHM. The narrated version below replaces it once uploaded.

The video is recorded by a script, `video/record.cjs`, and written to `video/out/gopherhole-demo.mp4` (not committed). `video/narrate.py` then adds the narration and writes `video/out/gopherhole-demo-narrated.mp4`, the file to upload. As rebuilt on 2 December it is 2:55 long, 1920 x 1080 at 30 frames a second, about 44 MB. The Kiro scene was re-recorded that day; the other scenes are the recordings of 28 November.

It has captions and a spoken narration. The voice is synthetic: Kokoro, an open-weight text-to-speech model (voice `af_heart`), run locally. The narration text is in `video/narration.json`, with every figure spelled out from `bench/results/` and `docs/kiro-log.md`. There is no music. Say in the YouTube description that the voice is synthetic.

## What is on screen is real

- **Browser scenes** film the deployed site, driven with the keyboard. The script presses keys; it does not click or edit the page.
- **The terminal scene** prints the output of the two commands it shows. The script runs them while recording. It is drawn in a page styled like a terminal, not captured from a terminal emulator.
- **The MCP scene** shows three JSON-RPC requests the script sends to the live endpoint while recording, and their replies. The `tools/list` reply is shown in a shortened form: each tool's name, the first line of its description and its argument names. The two `tools/call` replies are shown as received.
- **Every figure** is read at recording time from `bench/results/summary.md`, `bench/results/canary-survival.json`, `bench/results/replay.json`, or the live `/api/inspect` and `/api/replay`. No number is typed into the script. If the two benchmark files disagree, or a caption's claim no longer holds (for example the three replayed runs no longer give the same correct answer), the script stops with an error.
- **The Kiro scene** shows files from the repository: a steering file, the MCP servers in the custom agent (the deployed gateway among them), the Sources table of the Kiro power's spec, the coverage table of the codec-properties spec, and the work log. Its figures (sections read, properties, tests added) are read from those files and `docs/kiro-log.md`. Its steps are timed to the narration (`video/.work/narration/timing.json`). Long lines are cut at the right edge.

The caption band at the bottom, and the key caps that flash on it, are drawn by the recorder (`video/overlay.js`). They are not part of the product.

## Scenes

| Start | Scene | On screen | Captions |
|---|---|---|---|
| 0:00 | `title` | Title card | "One gateway, three doors: real Gopher on port 70, an MCP server for agents, and a web client." |
| 0:06 | `bloat` | Live site: the root menu, then the Wikipedia article on Gopher with the bloat gauge | The page's HTML size and estimated tokens, how many are content, and the size of the menu served instead |
| 0:23 | `tree` | Live site: RFC 1436 as a tree, into section 3, then section 3.8 as text, then the Wire view | "Headings become menus. Prose becomes documents, each with a size hint." The agent reads only the part it needs |
| 0:45 | `gopher` | Terminal: the root menu and the RFC's menu over `nc` on port 70 | "The same menus are served over real Gopher, RFC 1436, on TCP port 70. No HTTP, no JSON." |
| 1:03 | `mcp` | Requests to `/mcp`: `tools/list`, `menu`, `read` with a token budget | Three tools; one line per item; a document cut by the budget names the selector that continues it |
| 1:21 | `replay` | Live site: the Replay view playing the two-page Wikipedia task in three arms | The three arms give the same correct answer; the input tokens of each |
| 1:42 | `results` | The benchmark totals and the task-by-task comparison | Correct runs, summed input tokens, and "It is not free": the tasks it lost and the tool calls |
| 2:00 | `canaries` | The 14 planted instructions, by arm | How many reach a model through each arm. "It reduces hidden-text prompt injection. It does not prevent it." |
| 2:14 | `kiro` | Steering file, agent MCP servers, power spec sources, codec properties, work log | "The first version of the code was written with Claude Code; then the work moved into Kiro." Kiro reads documentation through Gopherhole to build a Kiro power, and derives the codec's correctness properties from RFC 1436 |
| 2:49 | `outro` | Addresses: web, Gopher, MCP, repository | "Gopherhole. The web, as a tree, for agents. Port 70 is open." |

The exact captions are in `video/record.cjs`. The Kiro captions must stay in step with `docs/kiro-log.md` and the write-up on Devpost: change all three together.

## Recording it again

Narration: `KOKORO_DIR=<folder with kokoro-v1.0.onnx and voices-v1.0.bin> python video/narrate.py speak` before recording the kiro scene (it is timed to the narration), and `python video/narrate.py mix` after `record.cjs` has built the video. The Python needs `kokoro-onnx`, `soundfile` and `numpy`.

Record again after anything shown in it changes: the web client, the benchmark results, the Kiro files, or the live address.

```sh
# every scene, then the final file
PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core node video/record.cjs

# one or two scenes, then the final file
node video/record.cjs replay results

# also keep four stills per scene in video/.work/stills, to check them
node video/record.cjs --frames kiro
```

It needs `ffmpeg`, and `playwright-core` with its Chromium. `GOPHERHOLE_URL` points it at another deployment. The script refuses to write a video of 3 minutes or more.

## Before uploading

- [ ] Watch it once from start to end.
- [ ] Every figure still matches the current files in `bench/results/`. Recording again makes sure of it.
- [ ] The Kiro captions still match `docs/kiro-log.md` and the Devpost write-up.
- [ ] On YouTube: visibility public, no password, not marked as made for kids.

## Lines to avoid in any new caption

- "Blocks" or "prevents" prompt injection.
- Any percentage or ratio that is not printed in a results file.
- Calling the demo site a real publication.
- Any claim about how the project was built that the repository history does not support.
