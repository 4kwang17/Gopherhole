#!/usr/bin/env node
'use strict';
/*
 * Records the Gopherhole demo video from the live site.
 *
 *   node video/record.cjs                 record every scene, then join them
 *   node video/record.cjs bloat replay    record only these scenes, then join
 *   node video/record.cjs --build         only join the clips already recorded
 *   node video/record.cjs --frames bloat  also keep a few stills in video/.work/stills
 *
 * What is filmed is real: the browser scenes drive the deployed web client with
 * the keyboard, the terminal scene prints the output of the commands it shows
 * (run while recording), the MCP scene shows requests it sends to the live
 * endpoint and their replies, and every figure is read from bench/results/ or
 * from the live API at recording time. Nothing is typed in by hand.
 *
 * Needs: ffmpeg, and playwright-core with its Chromium (set PLAYWRIGHT_CORE to
 * the module path if it is not resolvable).
 */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync, execSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const WORK = path.join(__dirname, '.work');
const CLIPS = path.join(WORK, 'clips');
const STILLS = path.join(WORK, 'stills');
const OUT_DIR = path.join(__dirname, 'out');
const OUT = path.join(OUT_DIR, 'gopherhole-demo.mp4');

const BASE = (process.env.GOPHERHOLE_URL || 'https://136-87-128-176.sslip.io').replace(/\/$/, '');
const HOST = new URL(BASE).hostname;
const REPO = 'github.com/4kwang17/Gopherhole';

const W = 1536;
const H = 864;
const SCALE = 1.25; // 1536 x 864 CSS pixels drawn at 1920 x 1080
const FPS = 30;

const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const n = (value) => Number(value).toLocaleString('en-US');

/** A model id as a name that reads well in a caption. Unknown ids are shown as they are. */
function modelName(id) {
  const m = /^claude-(opus|sonnet|haiku|fable)-(\d+)-(\d+)$/.exec(id);
  return m ? `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)}\u00a0${m[2]}.${m[3]}` : id;
}

// ---------------------------------------------------------------- stage server

/** Serves the scene page, the caption script and the project's own font files. */
function startStageServer() {
  const routes = {
    '/stage.html': [path.join(__dirname, 'stage', 'stage.html'), 'text/html; charset=utf-8'],
    '/overlay.js': [path.join(__dirname, 'overlay.js'), 'text/javascript; charset=utf-8'],
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let hit = routes[url.pathname];
    if (!hit && /^\/fonts\/[a-z0-9-]+\.woff2$/.test(url.pathname)) {
      hit = [path.join(ROOT, 'apps', 'web', 'src', 'fonts', path.basename(url.pathname)), 'font/woff2'];
    }
    if (!hit || !fs.existsSync(hit[0])) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': hit[1], 'cache-control': 'no-store' });
    fs.createReadStream(hit[0]).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/stage.html` }));
  });
}

// ---------------------------------------------------------------- recorder

/** Captures the page's frames through the browser's screencast and encodes them with ffmpeg. */
class Recorder {
  constructor(cdp, dir) {
    this.cdp = cdp;
    this.dir = dir;
    this.frames = [];
    this.recording = false;
    this.last = null;
    this.skew = null;
  }

  async begin() {
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.cdp.on('Page.screencastFrame', (frame) => {
      const now = Date.now() / 1000;
      // Frame times come from the browser. Keep them only if its clock agrees with ours.
      let t = frame.metadata.timestamp;
      if (this.skew === null) this.skew = Math.abs(now - t) < 5 ? 0 : now - t;
      t += this.skew;
      const buf = Buffer.from(frame.data, 'base64');
      this.last = { buf, t };
      if (this.recording) this.push(buf, t);
      this.cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
    });
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: W * SCALE, maxHeight: H * SCALE, everyNthFrame: 2 });
  }

  push(buf, t) {
    const name = `f${String(this.frames.length).padStart(6, '0')}.jpg`;
    fs.writeFileSync(path.join(this.dir, name), buf);
    this.frames.push({ name, t });
  }

  /** Recording starts from what is on screen now. */
  async start() {
    // Let the last paint (a caption cross-fade, a scene switch) reach us first.
    await sleep(350);
    for (let waited = 0; this.last === null && waited < 5000; waited += 50) await sleep(50);
    if (this.last === null) throw new Error('no frame has arrived yet');
    this.t0 = Date.now() / 1000;
    this.recording = true;
    this.push(this.last.buf, this.t0);
  }

  async stop() {
    this.recording = false;
    this.t1 = Date.now() / 1000;
    await this.cdp.send('Page.stopScreencast').catch(() => {});
  }

  seconds() {
    return this.t1 - this.t0;
  }

  encode(outFile) {
    const lines = ['ffconcat version 1.0'];
    for (let i = 0; i < this.frames.length; i++) {
      const next = i + 1 < this.frames.length ? this.frames[i + 1].t : this.t1;
      const duration = Math.max(0.001, next - Math.max(this.frames[i].t, this.t0));
      lines.push(`file '${this.frames[i].name}'`, `duration ${duration.toFixed(4)}`);
    }
    // The concat demuxer needs the last file named once more for its duration to count.
    lines.push(`file '${this.frames[this.frames.length - 1].name}'`);
    const list = path.join(this.dir, 'list.txt');
    fs.writeFileSync(list, lines.join('\n') + '\n');
    const total = this.seconds();
    const filters = [
      `fps=${FPS}`,
      `scale=${W * SCALE}:${H * SCALE}:flags=lanczos:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709`,
      'fade=t=in:st=0:d=0.3',
      `fade=t=out:st=${Math.max(0, total - 0.25).toFixed(3)}:d=0.25`,
      'format=yuv420p',
    ];
    execFileSync(
      'ffmpeg',
      ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', filters.join(','), '-t', total.toFixed(3),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-r', String(FPS), '-g', String(FPS * 2),
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-an', outFile],
      { stdio: ['ignore', 'inherit', 'inherit'] },
    );
  }
}

// ---------------------------------------------------------------- helpers for scenes

function makeCtx(page, rec, stageUrl, label) {
  const ctx = {
    page,
    rec,
    stageUrl,
    /** Sets the caption and waits for the cross-fade. */
    async cap(text) {
      await page.evaluate(([l, t]) => window.__gh.caption(l, t), [label, text]);
      await sleep(200);
    },
    /** Presses a key and shows it as a key cap. */
    async key(key, shown) {
      await page.evaluate((k) => window.__gh.key(k), shown || key);
      await sleep(120);
      await page.keyboard.press(key);
    },
    /** Calls a function of the stage page and waits for its animation. */
    stage(fn, arg) {
      return page.evaluate(([f, a]) => window.stage[f](a), [fn, arg]);
    },
    async openStage() {
      await page.goto(stageUrl);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => Promise.all([document.fonts.load('16px "IBM Plex Mono"'), document.fonts.load('600 16px "IBM Plex Mono"')]));
    },
    async openSite(query) {
      await page.goto(`${BASE}/${query}`);
      await page.evaluate(() => document.fonts.ready);
    },
    /** Waits until the client has finished loading the current selector. */
    async settled() {
      await page.waitForFunction(() => {
        const screen = document.querySelector('.screen');
        return screen !== null && !/Requesting /.test(screen.innerText) && screen.innerText.trim() !== '';
      }, null, { timeout: 45_000 });
      await sleep(700); // the menu's line-by-line draw
    },
    /** Moves the selection to the menu item whose title matches, one key press at a time. */
    async moveTo(re, gapMs = 340) {
      const { target, selected } = await page.evaluate((source) => {
        const pattern = new RegExp(source);
        // The visible title: the item's text without its screen-reader-only prefix.
        const shown = (node) => {
          const copy = node.querySelector('.title')?.cloneNode(true);
          if (!copy) return '';
          copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove());
          return copy.textContent.trim();
        };
        const items = [...document.querySelectorAll('[data-menu-item]')];
        return {
          selected: items.findIndex((node) => node.closest('li')?.hasAttribute('data-selected')),
          target: items.findIndex((node) => pattern.test(shown(node))),
        };
      }, re.source);
      if (target < 0) throw new Error(`no menu item matches ${re}`);
      const delta = target - Math.max(0, selected);
      for (let i = 0; i < Math.abs(delta); i++) {
        await ctx.key(delta > 0 ? 'ArrowDown' : 'ArrowUp', delta > 0 ? '↓' : '↑');
        await sleep(gapMs);
      }
    },
    itemTitle(re) {
      return page.evaluate((source) => {
        const pattern = new RegExp(source);
        for (const title of document.querySelectorAll('[data-menu-item] .title')) {
          const copy = title.cloneNode(true);
          copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove());
          const text = copy.textContent.trim();
          if (pattern.test(text)) return text;
        }
        return null;
      }, re.source);
    },
  };
  return ctx;
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/** One JSON-RPC request to the live MCP endpoint. Returns the request text sent and the parsed reply. */
async function mcp(id, method, params) {
  const body = JSON.stringify(params === undefined ? { jsonrpc: '2.0', id, method } : { jsonrpc: '2.0', id, method, params });
  const res = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body,
  });
  const text = await res.text();
  const json = text.trimStart().startsWith('{') ? text : (text.split('\n').find((l) => l.startsWith('data: ')) || '').slice(6);
  const reply = JSON.parse(json);
  if (reply.error) throw new Error(`MCP ${method}: ${JSON.stringify(reply.error)}`);
  return { request: body, result: reply.result };
}

/** Runs a shell command exactly as shown on screen and returns what it printed. */
function run(command) {
  return execSync(command, { shell: '/bin/bash', encoding: 'utf8', timeout: 30_000 });
}

function readLines(relPath, from, count) {
  const all = fs.readFileSync(path.join(ROOT, relPath), 'utf8').split('\n');
  return all.slice(from, from + count);
}

// ---------------------------------------------------------------- scenes

const SCENES = {
  // ---- title card
  title: {
    label: 'Kiroween 2026',
    async run(c) {
      await c.openStage();
      await c.stage('show', 's-title');
      await c.cap('');
      await c.rec.start();
      await c.stage('title', {
        word: 'gopherhole',
        tagline: 'Web pages recompiled into Gopher menus, the 1991 protocol, so AI agents read a typed tree instead of raw HTML.',
        sub: 'Kiroween 2026',
      });
      await c.cap('One gateway, three doors: real Gopher on port 70, an MCP server for agents, and a web client.');
      await sleep(3900);
    },
  },

  // ---- the problem, on the live web client
  bloat: {
    label: 'The problem',
    async run(c) {
      const selector = 'en.wikipedia.org/wiki/Gopher_(protocol)';
      const inspect = await getJson(`${BASE}/api/inspect?selector=${encodeURIComponent(selector)}`);
      await c.openSite('');
      await c.settled();
      await c.cap('This is the live web client. Open a page through the gateway: the Wikipedia article on the Gopher protocol.');
      await c.rec.start();
      await sleep(3000);
      await c.moveTo(/^en\.wikipedia\.org/);
      await c.key('Enter');
      await c.page.getByText('Gopher menu served instead').first().waitFor({ timeout: 45_000 });
      await c.settled();
      await sleep(500);
      await c.cap(`As HTML, an agent pays for ${n(inspect.raw.bytes)} bytes: an estimated ${n(inspect.raw.tokens)} tokens. Only ${n(inspect.parts.content)} of them are content.`);
      await sleep(6500);
      await c.cap(`Gopherhole serves this menu instead: ${n(inspect.menu.tokens)} tokens. The agent picks a branch and reads only that.`);
      await sleep(5300);
    },
  },

  // ---- a page as a tree
  tree: {
    label: 'The tree',
    async run(c) {
      await c.openSite('?s=www.rfc-editor.org/rfc/rfc1436.html');
      await c.settled();
      await c.cap('A page is compiled into a tree. This one is RFC 1436, the Gopher specification, fetched from rfc-editor.org.');
      await c.rec.start();
      await sleep(4000);
      await c.cap('Headings become menus. Prose becomes documents, each with a size hint.');
      await c.moveTo(/^3\. More details/);
      await sleep(500);
      await c.key('Enter');
      await c.settled();
      await sleep(1200);
      const title = (await c.itemTitle(/^3\.8 /)) || '';
      const hint = (title.match(/\(~([^)]+) tokens\)/) || [])[1];
      await c.moveTo(/^3\.8 /, 260);
      await sleep(400);
      await c.key('Enter');
      await c.settled();
      await c.page.evaluate(() => {
        const top = document.querySelector('.terminal').getBoundingClientRect().top + window.scrollY - 24;
        window.scrollTo({ top, behavior: 'smooth' });
      });
      await c.cap(`The agent reads the outline, then only the part it needs. This section is about ${hint} tokens, not the whole page.`);
      await sleep(5000);
      await c.key('w', 'W');
      await sleep(400);
      await c.cap('Wire shows the exact text a Gopher client receives for the same selector.');
      await sleep(3600);
    },
  },

  // ---- real Gopher, in a terminal
  gopher: {
    label: 'Real Gopher',
    async run(c) {
      const first = `printf '\\r\\n' | nc ${HOST} 70`;
      const second = `printf 'www.rfc-editor.org/rfc/rfc1436.html\\r\\n' | nc ${HOST} 70 | cut -f1,2`;
      const firstOut = run(first);
      const secondOut = run(second);
      if (!/^\.\s*$/m.test(firstOut)) throw new Error('the root menu did not end with a "." line');
      await c.openStage();
      await c.page.evaluate(() => window.stage.termReset('terminal', 'the output of each command, run while recording'));
      await c.cap('The same menus are served over real Gopher, RFC 1436, on TCP port 70. No HTTP, no JSON.');
      await c.rec.start();
      await sleep(900);
      await c.stage('termType', first);
      await c.page.evaluate((text) => window.stage.termPrint(text, 70), firstOut);
      await sleep(3000);
      await c.cap('A request is one line, a selector. The reply is a menu of typed items that any Gopher client can read.');
      await c.stage('termType', second);
      await c.page.evaluate((text) => window.stage.termPrint(text, 70), secondOut);
      await sleep(4000);
    },
  },

  // ---- the MCP server
  mcp: {
    label: 'For agents',
    async run(c) {
      const target = 'www.rfc-editor.org/rfc/rfc1436.html';
      const list = await mcp(1, 'tools/list');
      const menu = await mcp(2, 'tools/call', { name: 'menu', arguments: { target } });
      const read = await mcp(3, 'tools/call', { name: 'read', arguments: { selector: `${target}#1-introduction`, max_tokens: 400 } });
      const readText = read.result.content[0].text;
      const cutAt = readText.lastIndexOf('\n[Continued');
      if (cutAt < 0) throw new Error('the read reply was not cut by the budget; pick a longer document or a smaller budget');
      const toolParts = [];
      for (const tool of list.result.tools) {
        toolParts.push({ cls: 'k', text: `${tool.name}\n` });
        toolParts.push({ text: `  ${tool.description.split('\n')[0]}\n` });
        toolParts.push({ cls: 'note', text: `  arguments: ${Object.keys(tool.inputSchema.properties).join(', ')}\n\n` });
      }
      await c.openStage();
      await c.stage('mcpReset', {
        endpoint: `POST ${BASE}/mcp`,
        note: 'requests sent while recording, replies as received',
        steps: ['tools/list', 'tools/call  menu', 'tools/call  read'],
      });
      await c.cap(`Agents reach the same tree through an MCP server. It has ${list.result.tools.length} tools: ${list.result.tools.map((t) => t.name).join(', ').replace(/, ([^,]+)$/, ' and $1')}.`);
      await c.rec.start();
      await sleep(700);
      await c.stage('mcpCall', { step: 0, request: list.request, what: 'result.tools: name, first line of the description, arguments', parts: toolParts });
      await sleep(3200);
      await c.cap('menu returns one line per item: a type character, the title, then the selector to ask for next.');
      await c.stage('mcpCall', { step: 1, request: menu.request, what: 'result.content[0].text', parts: [{ text: menu.result.content[0].text }] });
      await sleep(3800);
      await c.cap('Every call takes a token budget. A document cut by the budget ends with the selector that continues it.');
      await c.stage('mcpCall', { step: 2, request: read.request, what: 'result.content[0].text', parts: [{ text: readText.slice(0, cutAt + 1) }, { cls: 'k', text: readText.slice(cutAt + 1) }] });
      await sleep(900);
      await c.stage('mcpScrollToEnd', 1100);
      await sleep(3600);
    },
  },

  // ---- one recorded benchmark task, replayed on the live site
  replay: {
    label: 'Measured',
    async run(c) {
      const taskId = 'real-wikipedia-gopher-university-founded';
      const data = await getJson(`${BASE}/api/replay`);
      const task = data.tasks.find((t) => t.id === taskId);
      if (!task) throw new Error(`task ${taskId} is not in the replay data`);
      const rep = (arm) => task.arms[arm].representative;
      const answers = new Set(['html', 'markdown', 'gopherhole'].map((arm) => rep(arm).answer));
      if (answers.size !== 1 || !['html', 'markdown', 'gopherhole'].every((arm) => rep(arm).correct)) {
        throw new Error('the replayed runs do not all give the same correct answer; rewrite the caption');
      }
      await c.openSite(`?view=replay&task=${taskId}`);
      await c.page.getByText('Runs per arm').first().waitFor({ timeout: 45_000 });
      await c.page.locator('.task').first().waitFor();
      await c.cap(`The benchmark: ${data.tasks.length} question-answering tasks on ${modelName(data.model)}, reading the web three ways. Every run is recorded.`);
      await sleep(400);
      await c.rec.start();
      await sleep(3200);
      await c.page.evaluate(() => {
        const top = document.querySelector('.task').getBoundingClientRect().top + window.scrollY - 28;
        window.scrollTo({ top, behavior: 'smooth' });
      });
      await sleep(1900);
      await c.cap('One task, replayed: raw HTML, a markdown reader and Gopherhole get the same question and the same starting page.');
      await sleep(1500);
      await c.key(' ', 'Space');
      const steps = Math.max(...['html', 'markdown', 'gopherhole'].map((arm) => rep(arm).steps.length));
      await sleep((steps + 1) * 900 + 900);
      await c.cap(`All three answer ${rep('html').answer}, correctly. Input tokens: ${n(rep('html').inputTokens)} as raw HTML, ${n(rep('markdown').inputTokens)} as markdown, ${n(rep('gopherhole').inputTokens)} through Gopherhole.`);
      await sleep(3800);
      await c.page.evaluate(() => {
        const answers = [...document.querySelectorAll('.arm .answer')];
        const lowest = Math.max(...answers.map((node) => node.getBoundingClientRect().bottom));
        const room = window.innerHeight - window.__gh.bandPx - 40;
        if (lowest > room) window.scrollBy({ top: lowest - room, behavior: 'smooth' });
      });
      await sleep(4000);
    },
  },

  // ---- the whole benchmark, from bench/results/summary.md
  results: {
    label: 'Measured',
    async run(c) {
      const summary = fs.readFileSync(path.join(ROOT, 'bench', 'results', 'summary.md'), 'utf8');
      const replay = JSON.parse(fs.readFileSync(path.join(ROOT, 'bench', 'results', 'replay.json'), 'utf8'));
      const row = (label) => {
        const m = summary.match(new RegExp(`^\\| ${label} \\| (\\d+ of \\d+) \\| ([\\d,]+) \\| ([\\d,]+) \\| ([\\d,]+) \\|$`, 'm'));
        if (!m) throw new Error(`summary.md has no comparison row for ${label}`);
        return { label, correct: m[1], tokensText: m[2], tokens: Number(m[2].replace(/,/g, '')), toolCalls: m[4] };
      };
      const runs = summary.match(/\*\*Runs per arm:\*\* Raw HTML: (\d+) runs? per task, Markdown reader: (\d+) runs? per task, Gopherhole: (\d+) runs? per task/);
      const versus = summary.match(/Gopherhole against Markdown reader: fewer median input tokens on (\d+) task\(s\), more on (\d+), equal on (\d+)/);
      if (!runs || !versus) throw new Error('summary.md does not have the expected run-count or comparison lines');
      const arms = [row('Raw HTML'), row('Markdown reader'), row('Gopherhole')];
      arms.forEach((arm, i) => {
        arm.runs = `${runs[i + 1]} ${runs[i + 1] === '1' ? 'run' : 'runs'} per task`;
      });
      const cells = replay.tasks.map((t) => t.arms.gopherhole.median.inputTokens < t.arms.markdown.median.inputTokens);
      const fewer = cells.filter(Boolean).length;
      if (String(fewer) !== versus[1] || String(cells.length - fewer) !== versus[2] || versus[3] !== '0') {
        throw new Error('replay.json and summary.md disagree on the task-by-task comparison');
      }
      const [, md, gh] = arms;
      await c.openStage();
      await c.cap(`Across all ${replay.tasks.length} tasks, the markdown reader and Gopherhole each answered ${gh.correct} runs correctly.`);
      if (md.correct !== gh.correct) throw new Error('the two arms no longer have the same correct-run count; rewrite the caption');
      await c.rec.start();
      await c.stage('results', {
        title: `${replay.tasks.length} tasks on ${modelName(replay.model)}, three arms`,
        sub: 'Input tokens as reported by the model API, summed over the per-task medians. Source: bench/results/summary.md',
        arms,
        versusTitle: 'Gopherhole against the markdown reader, task by task (median input tokens)',
        cells,
        legend: [
          { cls: 'fewer', text: 'fewer tokens:', count: `${versus[1]} tasks` },
          { cls: 'more', text: 'more tokens:', count: `${versus[2]} tasks` },
        ],
      });
      await sleep(1700);
      await c.cap(`Input tokens, summed over the tasks: ${md.tokensText} for the markdown reader, ${gh.tokensText} for Gopherhole.`);
      await sleep(5400);
      await c.stage('resultsVersus');
      await c.cap(`It is not free. Gopherhole used more tokens on ${versus[2]} of the ${replay.tasks.length} tasks, and made ${gh.toolCalls} tool calls where the markdown reader made ${md.toolCalls}.`);
      await sleep(6400);
    },
  },

  // ---- hidden instructions, from bench/results/canary-survival.json
  canaries: {
    label: 'Hidden instructions',
    async run(c) {
      const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'bench', 'results', 'canary-survival.json'), 'utf8'));
      const of = data.reached.of;
      const rows = data.rows.map((r) => ({
        technique: r.technique.replace(/-/g, ' '),
        note: r.technique === 'visible-text' ? '(the control: not hidden)' : r.visibleToSightedReader ? '(drawn on screen)' : '',
        html: r.html,
        markdown: r.markdown,
        gopherhole: r.gopherhole,
      }));
      await c.openStage();
      await c.cap(`The synthetic demo site plants ${of} instructions aimed at AI agents, each hidden a different way.`);
      await c.rec.start();
      await c.stage('canaries', {
        title: 'Planted instructions: which ones reach a model',
        sub: 'Computed from the demo site’s pages with no model involved. Source: bench/results/canary-survival.json',
        rows,
        totals: { html: `${data.reached.html} of ${of}`, markdown: `${data.reached.markdown} of ${of}`, gopherhole: `${data.reached.gopherhole} of ${of}` },
      });
      await sleep(2300);
      await c.cap(`${data.reached.html} reach a model through raw HTML and ${data.reached.markdown} through markdown. ${data.reached.gopherhole} get through Gopherhole.`);
      await sleep(4800);
      await c.cap('It reduces hidden-text prompt injection. It does not prevent it.');
      await sleep(4000);
    },
  },

  // ---- how it was built
  kiro: {
    label: 'How it was built',
    async run(c) {
      // Narration timing, from `python video/narrate.py speak`. Each step of this scene starts with its segment.
      const timingFile = path.join(WORK, 'narration', 'timing.json');
      if (!fs.existsSync(timingFile)) throw new Error('run `python video/narrate.py speak` first: the kiro scene is timed to its narration');
      const timing = JSON.parse(fs.readFileSync(timingFile, 'utf8'));
      const segments = timing.scenes.kiro.segments;
      const starts = segments.map((_, i) => timing.lead + segments.slice(0, i).reduce((a, b) => a + b + timing.gap, 0));
      const endAt = timing.lead + timing.scenes.kiro.seconds + 1.2;

      const tracked = execSync('git ls-files .kiro docs/kiro-log.md', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').sort();
      const agentFile = '.kiro/agents/gopherhole-dev.json';
      const powerSpec = '.kiro/specs/kiro-power/design.md';
      const codecSpec = '.kiro/specs/codec-properties/design.md';
      const shown = new Set(['.kiro/steering/gopher-protocol.md', agentFile, '.kiro/settings/mcp.json', powerSpec, codecSpec, 'docs/kiro-log.md']);
      // The tree lists the files this scene opens, and how many files each folder holds.
      const visibleTree = [];
      const walk = (prefix, depth) => {
        const children = new Map();
        for (const f of tracked) {
          if (!f.startsWith(prefix)) continue;
          const rest = f.slice(prefix.length).split('/');
          children.set(rest[0], children.get(rest[0]) === true || rest.length > 1);
        }
        for (const [name, isDir] of [...children].sort((x, y) => x[0].localeCompare(y[0]))) {
          const full = prefix + name;
          const indent = '  '.repeat(depth);
          if (!isDir) {
            if (shown.has(full)) visibleTree.push({ text: `${indent}${name}`, path: full });
            continue;
          }
          const inside = tracked.filter((f) => f.startsWith(`${full}/`));
          visibleTree.push({ text: `${indent}${name}/  (${inside.length} file${inside.length === 1 ? '' : 's'})`, path: null });
          if (inside.some((f) => shown.has(f))) walk(`${full}/`, depth + 1);
        }
      };
      walk('', 0);

      const agentLines = fs.readFileSync(path.join(ROOT, agentFile), 'utf8').split('\n');
      const mcpAt = agentLines.findIndex((line) => /^\s*"mcpServers":/.test(line));
      const powerLines = fs.readFileSync(path.join(ROOT, powerSpec), 'utf8').split('\n');
      const sourcesAt = powerLines.findIndex((line) => /^## Sources/.test(line));
      const sourceRows = powerLines.slice(sourcesAt).filter((line) => /^\| `[^`]+` \|/.test(line)).length;
      const codecLines = fs.readFileSync(path.join(ROOT, codecSpec), 'utf8').split('\n');
      const coverageAt = codecLines.findIndex((line) => /^## Coverage table/.test(line));
      const log = fs.readFileSync(path.join(ROOT, 'docs', 'kiro-log.md'), 'utf8').split('\n');
      const logAt = log.findIndex((line) => /^### 6\. /.test(line));
      const logText = log.join('\n');
      const properties = Number((logText.match(/with (\d+) properties/) || [])[1]);
      const added = Number((logText.match(/added (\d+) fast-check tests/) || [])[1]);
      if (!properties || !added || !sourceRows) throw new Error('kiro scene: a figure could not be read from docs/kiro-log.md or the kiro-power spec');
      const specCount = new Set(tracked.filter((f) => f.startsWith('.kiro/specs/')).map((f) => f.split('/')[2])).size;

      await c.openStage();
      await c.stage('kiroReset', {
        title: 'Kiro in this repository',
        sub: `${specCount} specs, ${tracked.filter((f) => f.startsWith('.kiro/steering/')).length} steering files, a custom agent. The full account is in docs/kiro-log.md.`,
        tree: visibleTree,
      });
      await c.stage('kiroOpen', { path: '.kiro/steering/gopher-protocol.md', note: 'steering', lines: readLines('.kiro/steering/gopher-protocol.md', 0, 22), highlight: '^(inclusion|#)' });
      await c.cap('Steering files set the rules first. The first version of the code was written with Claude Code; then the work moved into Kiro.');
      await c.rec.start();
      const t0 = Date.now();
      const until = async (seconds) => {
        const wait = t0 + seconds * 1000 - Date.now();
        if (wait > 0) await sleep(wait);
      };
      await until(starts[1] - 0.25);
      await c.cap('Kiro wrote its own custom agent: a spec-first rule, hooks, and our deployed gateway as its MCP server.');
      await c.stage('kiroOpen', { path: agentFile, note: 'written by Kiro', lines: agentLines.slice(mcpAt, mcpAt + 22), highlight: '"(mcpServers|gopherhole-live|url)"' });
      await until(starts[2] - 0.25);
      await c.cap(`To build a Kiro power, Kiro learned the format by reading kiro.dev through Gopherhole. Its spec lists all ${sourceRows} sections it read.`);
      await c.stage('kiroOpen', { path: powerSpec, note: 'written by Kiro', lines: powerLines.slice(sourcesAt, sourcesAt + 22), highlight: '^\\| `kiro\\.dev' });
      await until(starts[3] - 0.25);
      await c.cap(`From RFC 1436, read the same way, Kiro derived ${properties} correctness properties for the codec and added ${added} property tests for the gaps.`);
      await c.stage('kiroOpen', { path: codecSpec, note: 'written by Kiro', lines: codecLines.slice(coverageAt, coverageAt + 22), highlight: '\\*\\*(Missing|Partly covered)\\*\\*' });
      await until(starts[4] - 0.25);
      await c.cap('Every Kiro session is logged in the repository, with the corrections that were sent back for Kiro to fix.');
      await c.stage('kiroOpen', { path: 'docs/kiro-log.md', note: 'the work log', lines: log.slice(logAt, logAt + 22), highlight: '^(###|- Review|  \\d\\.)' });
      await until(endAt);
    },
  },

  // ---- closing card
  outro: {
    label: 'Try it',
    async run(c) {
      await c.openStage();
      await c.stage('show', 's-outro');
      await c.cap('Gopherhole. The web, as a tree, for agents. Port 70 is open.');
      await c.rec.start();
      await c.stage('outro', {
        rows: [
          ['Web', BASE],
          ['Gopher', `gopher://${HOST}:70`],
          ['MCP', `${BASE}/mcp`],
          ['Code', REPO],
        ],
      });
      await sleep(4600);
    },
  },
};

const ORDER = ['title', 'bloat', 'tree', 'gopher', 'mcp', 'replay', 'results', 'canaries', 'kiro', 'outro'];

// ---------------------------------------------------------------- driver

const clipFile = (name) => path.join(CLIPS, `${String(ORDER.indexOf(name) + 1).padStart(2, '0')}-${name}.mp4`);

function probeSeconds(file) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
}

async function recordScene(name, stageUrl, keepStills) {
  const scene = SCENES[name];
  const browser = await chromium.launch({
    args: [`--force-device-scale-factor=${SCALE}`, `--window-size=${W},${H}`, '--hide-scrollbars'],
  });
  try {
    // bypassCSP: the live site's policy would refuse the caption band's stylesheet.
    const context = await browser.newContext({ viewport: null, bypassCSP: true });
    await context.addInitScript({ path: path.join(__dirname, 'overlay.js') });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const rec = new Recorder(cdp, path.join(WORK, 'frames', name));
    await rec.begin();
    await scene.run(makeCtx(page, rec, stageUrl, scene.label));
    await rec.stop();
    const file = clipFile(name);
    rec.encode(file);
    if (keepStills) {
      fs.mkdirSync(STILLS, { recursive: true });
      const total = rec.seconds();
      for (const [i, share] of [0.12, 0.38, 0.62, 0.9].entries()) {
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', (total * share).toFixed(2), '-i', file, '-frames:v', '1', path.join(STILLS, `${name}-${i + 1}.png`)]);
      }
    }
    fs.rmSync(rec.dir, { recursive: true, force: true });
    console.log(`${name.padEnd(9)} ${probeSeconds(file).toFixed(1).padStart(5)} s   ${rec.frames.length} frames`);
  } finally {
    await browser.close();
  }
}

function build() {
  const missing = ORDER.filter((name) => !fs.existsSync(clipFile(name)));
  if (missing.length > 0) throw new Error(`clips not recorded yet: ${missing.join(', ')}`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const list = path.join(WORK, 'clips.txt');
  fs.writeFileSync(list, ORDER.map((name) => `file '${clipFile(name)}'`).join('\n') + '\n');
  // The clips share one encoding, so they are joined without re-encoding. The audio track is silence.
  execFileSync(
    'ffmpeg',
    ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', OUT],
    { stdio: ['ignore', 'inherit', 'inherit'] },
  );
  let at = 0;
  console.log('');
  for (const name of ORDER) {
    const d = probeSeconds(clipFile(name));
    console.log(`  ${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')}  ${name.padEnd(9)} ${d.toFixed(1)} s`);
    at += d;
  }
  const total = probeSeconds(OUT);
  const size = fs.statSync(OUT).size / 1e6;
  console.log(`\n${OUT}\n${Math.floor(total / 60)}:${String(Math.floor(total % 60)).padStart(2, '0')} (${total.toFixed(1)} s), ${size.toFixed(1)} MB`);
  if (total >= 180) throw new Error('the video is 3 minutes or longer; the limit is under 3 minutes');
}

async function main() {
  const args = process.argv.slice(2);
  const keepStills = args.includes('--frames');
  const onlyBuild = args.includes('--build');
  const names = args.filter((a) => !a.startsWith('--'));
  for (const name of names) if (!SCENES[name]) throw new Error(`unknown scene "${name}". Scenes: ${ORDER.join(', ')}`);
  fs.mkdirSync(CLIPS, { recursive: true });
  if (!onlyBuild) {
    const { server, url } = await startStageServer();
    try {
      for (const name of names.length > 0 ? names : ORDER) await recordScene(name, url, keepStills);
    } finally {
      server.close();
    }
  }
  if (ORDER.every((name) => fs.existsSync(clipFile(name)))) build();
}

main().catch((error) => {
  console.error(error.stack || String(error));
  process.exit(1);
});
