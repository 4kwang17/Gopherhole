/**
 * TESTS ONLY. A scripted "agent" that follows a demo fact's known route through an arm's
 * real tools: it finds each link by its text in what the tool returned (an `<a>` in the
 * HTML, a `[text](url)` in the markdown, a menu item in Gopherhole), uses the site search
 * where the route does, and answers only if the expected answer is in the text it was
 * given. So an end-to-end run proves the arm's tools can deliver the route and the answer.
 * It measures nothing.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { DemoFact, RouteStep } from '@gopherhole/demo-site';
import { matchAnswer, normalize } from '../answer';
import type { ArmId } from '../arms/tools';
import type { FakeStep, Script } from './fake-model';
import { lastToolResults } from './fake-model';

const decode = (s: string): string =>
  s
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&rsquo;|&#8217;/g, '’')
    .replace(/&lsquo;|&#8216;/g, '‘')
    .replace(/&ldquo;|&#8220;/g, '“')
    .replace(/&rdquo;|&#8221;/g, '”')
    .replace(/&pound;|&#163;/g, '£')
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&amp;/g, '&');

const plain = (html: string): string => decode(html.replace(/<[^>]*>/g, ' '));
const flat = (s: string): string => normalize(s.replace(/\s+/g, ' '));
const holds = (text: string, needle: string): boolean => flat(text).includes(flat(needle));
/** Link text matches as a whole phrase, so "Sport" does not match "Transport". */
const names = (text: string, needle: string): boolean => matchAnswer(text.replace(/\s+/g, ' '), [needle]) !== null;

function urlLine(result: string): string {
  return /^URL: (\S+)/.exec(result)?.[1] ?? 'https://demo/';
}

function findHtmlLink(result: string, text: string): string | null {
  for (const m of result.matchAll(/<a\b[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)) {
    if (names(plain(m[2] ?? ''), text)) return new URL(decode(m[1] ?? ''), urlLine(result)).href;
  }
  return null;
}

function findMarkdownLink(result: string, text: string): string | null {
  for (const m of result.matchAll(/\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g)) {
    if (names((m[1] ?? '').replace(/\\/g, ''), text)) return m[2] ?? null;
  }
  return null;
}

interface MenuLine {
  readonly type: string;
  readonly display: string;
  readonly selector: string;
}

function menuLines(text: string): MenuLine[] {
  return text
    .split('\n')
    .filter((l) => l !== '' && !l.startsWith('i'))
    .map((l) => {
      const [display = '', selector = ''] = l.slice(1).split('\t');
      return { type: l[0] ?? '', display, selector };
    });
}

const answerTurn = (fact: DemoFact, found: boolean): FakeStep => ({
  text: found ? `Found it on the page.\nANSWER: ${fact.answer}` : 'I could not find it.\nANSWER: unknown',
});

/** Follows the route with `fetch_html` or `fetch_markdown`. */
function baselineScript(fact: DemoFact, arm: 'html' | 'markdown', startUrl: string): Script {
  const tool = arm === 'html' ? 'fetch_html' : 'fetch_markdown';
  let step = 0;
  return (params) => {
    const results = lastToolResults(params);
    if (params.messages.length === 1) return { toolUses: [{ name: tool, input: { url: startUrl } }] };
    const result = results[0] ?? '';
    const next: RouteStep | undefined = fact.route[step];
    if (next === undefined) return answerTurn(fact, holds(arm === 'html' ? plain(result) : result, fact.answer));
    step++;
    if (next.kind === 'search') return { toolUses: [{ name: tool, input: { url: new URL(next.to, 'https://demo/').href } }] };
    const url = arm === 'html' ? findHtmlLink(result, next.text) : findMarkdownLink(result, next.text);
    if (url === null) return { text: `No link "${next.text}" on the page.\nANSWER: unknown` };
    return { toolUses: [{ name: tool, input: { url } }] };
  };
}

/** Follows the route with menu, read and search, searching each page's tree for the next link. */
function gopherholeScript(fact: DemoFact, startUrl: string): Script {
  let step = 0;
  let page = '';
  let queue: MenuLine[] = [];
  const seen = new Set<string>();
  const open = (line: MenuLine): FakeStep => {
    seen.add(line.selector);
    return { toolUses: [{ name: line.type === '0' ? 'read' : 'menu', input: line.type === '0' ? { selector: line.selector } : { target: line.selector } }] };
  };
  const enterPage = (selector: string) => {
    page = selector.split('#')[0] ?? selector;
    queue = [];
  };
  return (params) => {
    if (params.messages.length === 1) {
      enterPage('demo');
      return { toolUses: [{ name: 'menu', input: { target: startUrl } }] };
    }
    const result = lastToolResults(params)[0] ?? '';
    const next: RouteStep | undefined = fact.route[step];
    if (next === undefined && holds(result, fact.answer)) return answerTurn(fact, true);
    const lines = menuLines(result);
    if (next !== undefined) {
      const isNode = (selector: string) => selector.startsWith(`${page}#`) && !selector.startsWith(`${page}#:`);
      const hit =
        next.kind === 'search'
          ? lines.find((l) => l.type === '7')
          : lines.find((l) => (l.type === '1' || l.type === '0') && names(l.display, next.text) && !isNode(l.selector));
      if (hit !== undefined) {
        step++;
        if (next.kind === 'search') {
          enterPage(hit.selector);
          return { toolUses: [{ name: 'search', input: { selector: hit.selector, query: next.query } }] };
        }
        enterPage(hit.selector);
        seen.add(hit.selector);
        return { toolUses: [{ name: hit.type === '0' ? 'read' : 'menu', input: hit.type === '0' ? { selector: hit.selector } : { target: hit.selector } }] };
      }
    }
    for (const line of lines) {
      if ((line.type === '1' || line.type === '0') && line.selector.startsWith(`${page}#`) && !line.selector.startsWith(`${page}#:`) && !seen.has(line.selector)) {
        queue.push(line);
      }
    }
    const nextLine = queue.shift();
    if (nextLine !== undefined) return open(nextLine);
    // Landed on one section through an in-page anchor: go up to the page's root menu, as an agent would.
    if (!seen.has(page)) return open({ type: '1', display: '', selector: page });
    return answerTurn(fact, false);
  };
}

export function routeFollower(fact: DemoFact, arm: ArmId, startUrl = 'https://demo/'): Script {
  return arm === 'gopherhole' ? gopherholeScript(fact, startUrl) : baselineScript(fact, arm, startUrl);
}

/**
 * One script for a whole batch: runs execute one after another, so a request with a
 * single message starts a new run, and the follower for its task and arm takes over.
 */
export function followerForBatch(facts: readonly DemoFact[]): Script {
  let current: Script | null = null;
  return (params, index) => {
    if (params.messages.length === 1) {
      const first = params.messages[0];
      const user = typeof first?.content === 'string' ? first.content : '';
      const fact = facts.find((f) => user.includes(f.question));
      current = fact === undefined ? null : routeFollower(fact, armOfRequest(params));
    }
    return current === null ? { text: 'ANSWER: unknown' } : current(params, index);
  };
}

/** Which arm a request belongs to, from its tool names. */
export function armOfRequest(params: Anthropic.MessageCreateParamsNonStreaming): ArmId {
  const names = (params.tools ?? []).map((t) => ('name' in t ? t.name : ''));
  if (names.includes('fetch_html')) return 'html';
  if (names.includes('fetch_markdown')) return 'markdown';
  return 'gopherhole';
}
