/**
 * The last line of defence: if extraction ever throws, compileHtml still returns a valid
 * page that says so, with exact stats. Extraction is mocked to throw here.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('./compile/extract', () => ({
  extract: () => {
    throw new Error('simulated failure');
  },
}));

const { compileHtml, estimateTokens, renderNode } = await import('./index');

describe('compileHtml fallback', () => {
  it('returns a root menu that says the page could not be compiled', () => {
    const html = '<p>caf\u{E9} \u{1F600}</p>';
    const page = compileHtml(html, { baseUrl: 'https://example.org/x' });
    const root = page.nodes[page.rootId];
    expect(root?.kind === 'menu' && root.entries).toEqual([
      { kind: 'info', text: 'example.org' },
      { kind: 'info', text: 'This page could not be compiled.' },
    ]);
    expect(page.stats.rawTokens).toBe(estimateTokens(html));
    expect(page.stats.codeTokens + page.stats.boilerplateTokens + page.stats.contentTokens).toBe(page.stats.rawTokens);
    const r = renderNode(page, page.rootId, { minter: { node: () => 'n', page: () => null, search: () => null }, host: 'h', port: 70 });
    expect(r?.kind).toBe('menu');
  });

  it('survives inputs that are not what the types promise', () => {
    const throwing = Object.defineProperty({}, 'baseUrl', {
      get() {
        throw new Error('getter');
      },
    });
    expect(() => compileHtml(undefined as unknown as string, throwing as { baseUrl: string })).not.toThrow();
    expect(() => compileHtml(42 as unknown as string, null as unknown as { baseUrl: string })).not.toThrow();
  });
});
