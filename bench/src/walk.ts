/**
 * Reads one page's whole tree the way an agent would, through the agent tools: the
 * root menu with `menu`, then every menu and document of the same page with `menu` or
 * `read`. Used by `static` (sizes) and `canaries` (what reaches a model).
 *
 * Only selectors of the form `<page>#<node>` are followed, so the walk never resolves a
 * link to another page and never causes a second upstream fetch: every node comes from
 * the page's one cache entry. Anchor (`#:`), search (`#?`), external (`URL:`) and short
 * (`~`) selectors are not followed. A node selector only becomes a short id past 255
 * bytes, so the walk reports itself incomplete when the page selector is long enough for
 * that to happen.
 */
import type { Gateway } from '@gopherhole/adapter-web';
import { estimateTokens, LIMITS } from '@gopherhole/core';
import type { AgentTools } from '@gopherhole/server';

export interface WalkedNode {
  readonly selector: string;
  /** The tool the walk used, as an agent would: `menu` for type 1, `read` for type 0. */
  readonly tool: 'menu' | 'read';
  readonly text: string;
  readonly bytes: number;
  readonly estimatedTokens: number;
}

export type WalkResult =
  | {
      readonly ok: true;
      readonly url: string;
      readonly pageSelector: string;
      /** Root menu first. */
      readonly nodes: readonly WalkedNode[];
      /** False when a node may have been out of reach (see above). */
      readonly complete: boolean;
    }
  | { readonly ok: false; readonly url: string; readonly error: string };

const utf8 = (text: string): number => Buffer.byteLength(text, 'utf8');

function node(selector: string, tool: 'menu' | 'read', text: string): WalkedNode {
  return { selector, tool, text, bytes: utf8(text), estimatedTokens: estimateTokens(text) };
}

/** Node ids, as core mints them. */
const NODE_ID = /^[a-z0-9][a-z0-9.-]*$/;

export function isNodeOf(pageSelector: string, selector: string): boolean {
  if (!selector.startsWith(`${pageSelector}#`)) return false;
  const rest = selector.slice(pageSelector.length + 1);
  return NODE_ID.test(rest);
}

/** Lines of the compact menu format: `<type><display>\t<selector>[\t<host>\t<port>]`. */
function compactItems(text: string): { type: string; selector: string }[] {
  return text
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('i'))
    .map((line) => {
      const cp = line.codePointAt(0) ?? 0;
      const typeLength = cp > 0xffff ? 2 : 1;
      const fields = line.slice(typeLength).split('\t');
      return { type: line.slice(0, typeLength), selector: fields[1] ?? '' };
    });
}

export async function walkPage(gateway: Gateway, tools: AgentTools, url: string): Promise<WalkResult> {
  const root = await tools.call('menu', { target: url });
  if (root.isError) return { ok: false, url, error: root.text };
  const start = gateway.toSelector(url);
  const resolved = start === null ? null : await gateway.resolve(start);
  const pageSelector = resolved?.pageSelector;
  if (pageSelector === undefined) return { ok: false, url, error: 'the gateway did not report a page for this URL' };

  const nodes: WalkedNode[] = [node(pageSelector, 'menu', root.text)];
  const seen = new Set<string>([pageSelector]);
  const queue: string[] = [root.text];
  for (let text = queue.shift(); text !== undefined; text = queue.shift()) {
    for (const item of compactItems(text)) {
      if ((item.type !== '1' && item.type !== '0') || seen.has(item.selector) || !isNodeOf(pageSelector, item.selector)) continue;
      seen.add(item.selector);
      const tool = item.type === '1' ? 'menu' : 'read';
      const result = await tools.call(tool, tool === 'menu' ? { target: item.selector } : { selector: item.selector });
      nodes.push(node(item.selector, tool, result.text));
      if (tool === 'menu') queue.push(result.text);
    }
  }
  // `#` plus the longest node id the walk met must still fit in a wire selector.
  const longestId = Math.max(0, ...nodes.map((n) => n.selector.length - pageSelector.length - 1));
  const complete = utf8(pageSelector) + 1 + Math.max(longestId, 16) <= LIMITS.selectorBytes;
  return { ok: true, url, pageSelector, nodes, complete };
}

/**
 * The page's "Full text" document: core gives it the reserved node id `full`, and it
 * repeats the text of every section (packages/core/src/compile/outline.ts).
 */
export function isReadingCopy(pageSelector: string, selector: string): boolean {
  return selector === `${pageSelector}#full`;
}

/** Selectors in a compact menu, for tests. */
export function menuSelectors(text: string): string[] {
  return compactItems(text).map((i) => i.selector);
}
