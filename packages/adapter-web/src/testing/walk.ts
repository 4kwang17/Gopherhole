/**
 * Walks the tree of one page through `resolve`, so tests can find an item wherever the
 * compiler put it instead of assuming a layout. Needs nothing but the public API.
 */
import { estimateTokens, serializeMenu, serializeText, type MenuItem } from '@gopherhole/core';
import { expect } from 'vitest';
import type { Gateway, GatewayResponse } from '../types';

export interface PageTree {
  readonly root: GatewayResponse;
  /** Every response that belongs to the page (its `pageSelector` is the page's), by selector. */
  readonly nodes: Map<string, GatewayResponse>;
  /** Every item of every menu of the page, with the selector of the menu it is in. */
  readonly items: { readonly item: MenuItem; readonly in: string }[];
  /** Type 1 and 0 items that lead to another page, or to a failure. */
  readonly outbound: { readonly item: MenuItem; readonly response: GatewayResponse }[];
}

export async function walkPage(gateway: Gateway, selector: string): Promise<PageTree> {
  const root = await gateway.resolve(selector);
  const page = root.pageSelector;
  const nodes = new Map<string, GatewayResponse>([[root.selector, root]]);
  const items: PageTree['items'][number][] = [];
  const outbound: PageTree['outbound'][number][] = [];
  const seen = new Set<string>([root.selector, selector]);
  const queue: GatewayResponse[] = [root];
  for (let res = queue.shift(); res !== undefined; res = queue.shift()) {
    if (res.kind !== 'menu') continue;
    for (const item of res.menu.items) {
      items.push({ item, in: res.selector });
      if ((item.type !== '1' && item.type !== '0') || seen.has(item.selector)) continue;
      seen.add(item.selector);
      const next = await gateway.resolve(item.selector);
      if (page !== undefined && next.pageSelector === page) {
        nodes.set(next.selector, next);
        queue.push(next);
      } else {
        outbound.push({ item, response: next });
      }
    }
  }
  return { root, nodes, items, outbound };
}

export function wire(res: GatewayResponse): string {
  return res.kind === 'menu' ? serializeMenu(res.menu) : serializeText(res.doc);
}

export function isFailure(res: GatewayResponse): boolean {
  return res.kind === 'menu' && res.menu.items.some((i) => i.type === '3');
}

/**
 * Follows `next` from `selector` to the end under a budget, checking each response
 * against it, and returns what the pieces add up to with "more" items and marker lines
 * taken out.
 */
export async function followBudget(gateway: Gateway, selector: string, maxTokens: number) {
  const pieces: GatewayResponse[] = [];
  let current: string | undefined = selector;
  for (let guard = 0; current !== undefined && guard < 2000; guard++) {
    const res = await gateway.resolve(current, { maxTokens });
    expect(estimateTokens(wire(res)), current).toBeLessThanOrEqual(maxTokens);
    expect(isFailure(res), current).toBe(false);
    pieces.push(res);
    current = res.next;
  }
  expect(current).toBeUndefined();
  const items = pieces.flatMap((p) => (p.kind === 'menu' ? (p.next === undefined ? p.menu.items : p.menu.items.slice(0, -1)) : []));
  const lines = pieces.flatMap((p) => (p.kind === 'text' ? (p.next === undefined ? p.doc.lines : p.doc.lines.slice(0, -1)) : []));
  return { pieces, items, lines };
}
