import { describe, expect, it } from 'vitest';
import {
  MIN_BUDGET_TOKENS,
  errorMenu,
  estimateTokens,
  renderNode,
  serializeMenu,
  serializeText,
  type CompiledPage,
  type Entry,
  type PageNode,
  type RenderOptions,
  type SelectorMinter,
} from './index';
import { codePointLength } from './sanitize';
import { utf8Length } from './estimator';
import { GATEWAY, WORST_HOST, limitViolations, recordingMinter, worstMinter } from './test-helpers';

function page(nodes: PageNode[]): CompiledPage {
  const record: Record<string, PageNode> = {};
  for (const n of nodes) record[n.id] = n;
  return {
    baseUrl: 'https://example.org/p',
    title: 'T',
    rootId: 'root',
    nodes: record,
    anchors: {},
    stats: { rawBytes: 0, rawTokens: 0, codeTokens: 0, boilerplateTokens: 0, contentTokens: 0 },
  };
}

const menu = (entries: Entry[], id = 'root'): PageNode => ({ kind: 'menu', id, title: 'Root', entries });
const opts = (minter: SelectorMinter, extra: Partial<RenderOptions> = {}): RenderOptions => ({
  minter,
  host: GATEWAY.host,
  port: GATEWAY.port,
  ...extra,
});

describe('renderNode: item types', () => {
  const p = page([
    menu([
      { kind: 'info', text: 'Hello' },
      { kind: 'node', id: 'doc', title: 'A document' },
      { kind: 'node', id: 'sub', title: 'A menu' },
      { kind: 'node', id: 'missing', title: 'Dangling' },
      { kind: 'link', url: 'https://example.org/served', title: 'Served page' },
      { kind: 'link', url: 'https://evil.example/x', title: 'Outside page' },
      { kind: 'link', url: 'javascript:alert(1)', title: 'Script' },
      { kind: 'link', url: 'https://evil.example/' + 'a'.repeat(300), title: 'Too long for a selector' },
      { kind: 'search', title: 'Search here', form: { action: 'https://example.org/s', param: 'q' } },
      { kind: 'search', title: 'Search there', form: { action: 'https://evil.example/s', param: 'q' } },
    ]),
    { kind: 'text', id: 'doc', title: 'Doc', lines: ['x'] },
    menu([], 'sub'),
  ]);

  it('maps entries to i, 0, 1, h and 7 items and drops what cannot be served', () => {
    const minter = recordingMinter();
    const r = renderNode(p, 'root', opts(minter));
    expect(r?.kind).toBe('menu');
    if (r?.kind !== 'menu') return;
    expect(r.menu.items.map((i) => [i.type, i.display])).toEqual([
      ['i', 'Hello'],
      ['0', 'A document'],
      ['1', 'A menu'],
      ['1', 'Served page'],
      ['h', 'Outside page'],
      ['7', 'Search here'],
    ]);
    const [info, doc, , served, out, search] = r.menu.items;
    expect(info).toEqual({ type: 'i', display: 'Hello', selector: 'fake', host: '(NULL)', port: 0 });
    expect(doc?.selector).toBe('MINT:node:doc@0');
    expect(served?.selector).toMatch(/^MINT:page:/);
    expect(out).toEqual({ type: 'h', display: 'Outside page', selector: 'URL:https://evil.example/x', host: GATEWAY.host, port: GATEWAY.port });
    expect(search?.selector).toMatch(/^MINT:search:/);
    expect(r.next).toBeUndefined();
  });

  it('returns null for an unknown node, including names on Object.prototype', () => {
    for (const id of ['nope', 'constructor', '__proto__', 'toString']) {
      expect(renderNode(p, id, opts(recordingMinter()))).toBeNull();
    }
  });

  it('throws when the minter breaks the selector limits', () => {
    const ok = recordingMinter();
    const cases: SelectorMinter[] = [
      { node: () => 'a\tb', page: () => null, search: () => null },
      { node: () => 'x'.repeat(256), page: () => null, search: () => null },
      { node: ok.node, page: () => 'page\r\nforged', search: () => null },
      { node: ok.node, page: () => 'p'.repeat(256), search: () => null },
      { node: ok.node, page: () => null, search: () => 'search\0' },
      { node: ok.node, page: () => null, search: () => '\u{1F600}'.repeat(64) },
    ];
    for (const bad of cases) expect(() => renderNode(p, 'root', opts(bad))).toThrow(/SelectorMinter/);
  });

  it('refuses a bad host, port or budget with a RangeError', () => {
    const m = recordingMinter();
    expect(() => renderNode(p, 'root', opts(m, { host: 'a\tb' }))).toThrow(RangeError);
    expect(() => renderNode(p, 'root', opts(m, { host: 'h'.repeat(256) }))).toThrow(RangeError);
    expect(() => renderNode(p, 'root', opts(m, { port: 70000 }))).toThrow(RangeError);
    expect(() => renderNode(p, 'root', opts(m, { port: 1.5 }))).toThrow(RangeError);
    expect(() => renderNode(p, 'root', opts(m, { maxTokens: MIN_BUDGET_TOKENS - 1 }))).toThrow(RangeError);
    expect(() => renderNode(p, 'root', opts(m, { maxTokens: Number.NaN }))).toThrow(RangeError);
    expect(renderNode(p, 'root', opts(m, { maxTokens: MIN_BUDGET_TOKENS }))).not.toBeNull();
  });

  it('gives an empty menu or document at or past the end', () => {
    const m = recordingMinter();
    expect(renderNode(p, 'root', opts(m, { offset: 10 }))).toEqual({ kind: 'menu', menu: { items: [] } });
    expect(renderNode(p, 'doc', opts(m, { offset: 1 }))).toEqual({ kind: 'text', doc: { lines: [] } });
    expect(renderNode(p, 'doc', opts(m, { offset: 99, maxTokens: 1000 }))).toEqual({ kind: 'text', doc: { lines: [] } });
  });
});

describe('renderNode: info lines and titles', () => {
  it('wraps long info text into at most three i lines and marks a cut', () => {
    const text = 'The quick brown fox jumps over the lazy dog. '.repeat(10);
    const p = page([menu([{ kind: 'info', text }])]);
    const r = renderNode(p, 'root', opts(recordingMinter()));
    if (r?.kind !== 'menu') throw new Error('menu expected');
    expect(r.menu.items).toHaveLength(3);
    for (const it of r.menu.items) {
      expect(it.type).toBe('i');
      expect(codePointLength(it.display)).toBeLessThan(70);
    }
    expect(r.menu.items[2]?.display.endsWith('\u{2026}')).toBe(true);
    expect(r.menu.items[0]?.display.startsWith('The quick brown fox')).toBe(true);
  });

  it('keeps short info text on one line, and an empty one as a blank i line', () => {
    const p = page([menu([{ kind: 'info', text: 'Short' }, { kind: 'info', text: '' }])]);
    const r = renderNode(p, 'root', opts(recordingMinter()));
    if (r?.kind !== 'menu') throw new Error('menu expected');
    expect(r.menu.items.map((i) => i.display)).toEqual(['Short', '']);
  });

  it('clamps selectable titles and strips forbidden characters from every field', () => {
    const p = page([
      menu([
        { kind: 'link', url: 'https://evil.example/a', title: 'A\ttitle\r\nwith 1Forged\tsel\thost\t70 ' + 'x'.repeat(100) },
        { kind: 'info', text: 'line\r\n.\r\nnext' },
      ]),
    ]);
    const r = renderNode(p, 'root', opts(recordingMinter()));
    if (r?.kind !== 'menu') throw new Error('menu expected');
    for (const it of r.menu.items) expect(limitViolations(it)).toEqual([]);
    expect(serializeMenu(r.menu).split('\r\n')).toHaveLength(r.menu.items.length + 2);
  });
});

describe('renderNode: budgets', () => {
  const entries: Entry[] = Array.from({ length: 50 }, (_, i) => ({ kind: 'link', url: `https://evil.example/${i}`, title: `Link number ${i}` }));
  const lines = Array.from({ length: 120 }, (_, i) => (i % 7 === 0 ? `.dotted line ${i}` : `Line ${i} of the document, with some words.`));
  const p = page([menu(entries), { kind: 'text', id: 'doc', title: 'Doc', lines }]);

  it('cuts a menu to the budget and ends it with a "more" item for the rest', () => {
    const minter = recordingMinter();
    const r = renderNode(p, 'root', opts(minter, { maxTokens: 400 }));
    if (r?.kind !== 'menu') throw new Error('menu expected');
    expect(estimateTokens(serializeMenu(r.menu))).toBeLessThanOrEqual(400);
    expect(r.next).toBeGreaterThan(0);
    const more = r.menu.items[r.menu.items.length - 1];
    expect(more?.type).toBe('1');
    expect(more?.selector).toBe(`MINT:node:root@${r.next}`);
    expect(more?.display).toMatch(/^More \(\d+ more entries\)$/);
  });

  it('cuts a document and ends it with a marker naming the continuation', () => {
    const minter = recordingMinter();
    const r = renderNode(p, 'doc', opts(minter, { maxTokens: 400 }));
    if (r?.kind !== 'text') throw new Error('text expected');
    expect(estimateTokens(serializeText(r.doc))).toBeLessThanOrEqual(400);
    expect(r.next).toBe(r.doc.lines.length - 1);
    expect(r.doc.lines[r.doc.lines.length - 1]).toBe(
      `[Continued: lines ${(r.next as number) + 1} to 120 are at selector MINT:node:doc@${r.next}]`,
    );
  });

  it('meets every budget from the minimum up, to the byte, and always makes progress', () => {
    // Entries of many sizes, so that for some budget the page fills to the last byte.
    const mixed: Entry[] = Array.from({ length: 80 }, (_, i) => {
      const title = 'x'.repeat(i % 23) + '\u{E9}'.repeat(i % 5) + '\u{1F600}'.repeat(i % 3);
      if (i % 4 === 0) return { kind: 'info', text: title + ' info ' + 'w '.repeat(i % 40) };
      return { kind: 'link', url: `https://evil.example/${'p'.repeat(i % 31)}`, title: title || 'untitled' };
    });
    const docLines = Array.from({ length: 150 }, (_, i) => (i % 9 === 0 ? '.' : '') + 'y'.repeat(i % 61) + '\u{1F600}'.repeat(i % 4));
    const q = page([menu(mixed), { kind: 'text', id: 'doc', title: 'D', lines: docLines }]);
    const minter = recordingMinter();
    let tight = 0;
    for (let t = MIN_BUDGET_TOKENS; t <= MIN_BUDGET_TOKENS + 600; t++) {
      for (const id of ['root', 'doc']) {
        let offset = 0;
        for (let step = 0; step < 200; step++) {
          const r = renderNode(q, id, opts(minter, { maxTokens: t, offset }));
          if (!r) throw new Error('missing');
          const wire = r.kind === 'menu' ? serializeMenu(r.menu) : serializeText(r.doc);
          expect(estimateTokens(wire)).toBeLessThanOrEqual(t);
          if (utf8Length(wire) > 4 * t - 4) tight++;
          if (r.next === undefined) break;
          expect(r.next).toBeGreaterThan(offset);
          offset = r.next;
        }
      }
    }
    // Some pages land within 4 bytes of their budget, so an off-by-a-few error would show.
    expect(tight).toBeGreaterThan(50);
  });

  it('fits everything when the budget allows, with no continuation', () => {
    const r = renderNode(p, 'root', opts(recordingMinter(), { maxTokens: 100_000 }));
    if (r?.kind !== 'menu') throw new Error('menu expected');
    expect(r.menu.items).toHaveLength(50);
    expect(r.next).toBeUndefined();
  });

  it('cuts an over-long text line from a foreign page to 200 code points', () => {
    const q = page([{ kind: 'text', id: 'root', title: 'x', lines: ['y'.repeat(5000)] }]);
    const r = renderNode(q, 'root', opts(recordingMinter(), { maxTokens: MIN_BUDGET_TOKENS }));
    if (r?.kind !== 'text') throw new Error('text expected');
    expect(codePointLength(r.doc.lines[0] ?? '')).toBe(200);
  });
});

describe('MIN_BUDGET_TOKENS arithmetic', () => {
  const astral69 = '\u{1F4A9}'.repeat(69);
  const wire = (p: CompiledPage, o: RenderOptions): number => {
    const r = renderNode(p, 'root', o);
    if (r?.kind !== 'menu') throw new Error('menu expected');
    return utf8Length(serializeMenu(r.menu)) - 3;
  };
  const worst = { minter: worstMinter(), host: WORST_HOST, port: 65535 };

  it('the largest info entry is 879 bytes on the wire', () => {
    const p = page([menu([{ kind: 'info', text: `${astral69} ${astral69} ${astral69}` }])]);
    expect(wire(p, worst)).toBe(879);
  });

  it('the largest selectable item is 797 bytes on the wire', () => {
    const p = page([menu([{ kind: 'link', url: 'https://example.org/served', title: astral69 }])]);
    expect(wire(p, worst)).toBe(797);
  });

  it('the bound is 879 + 551 + 3 = 1433 bytes, which needs 359 tokens', () => {
    expect(MIN_BUDGET_TOKENS).toBe(Math.ceil((879 + 551 + 3) / 4));
  });
});

describe('errorMenu', () => {
  it('holds one type 3 item within the limits', () => {
    const m = errorMenu('Upstream timed out\r\n.\r\n1Forged\tx\ty\t70 ' + 'z'.repeat(200), { host: 'gw.example', port: 70 });
    expect(m.items).toHaveLength(1);
    const it = m.items[0];
    expect(it?.type).toBe('3');
    expect(it?.host).toBe('gw.example');
    expect(limitViolations(it as never)).toEqual([]);
    expect(errorMenu('', { host: 'gw', port: 70 }).items[0]?.display).toBe('Error');
  });
});
