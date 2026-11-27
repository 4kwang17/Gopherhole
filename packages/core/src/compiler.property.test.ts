/**
 * Invariants 2 (no forged items), 5 (limits), 6 (provenance), 7 (budget) and
 * 8 (determinism) from .kiro/steering/gopher-protocol.md, checked on compiled HTML,
 * plus the compiler's own promises: it never throws, its output is well-formed plain
 * data, the stats partition is exact, and planted hidden text never comes through.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  MIN_BUDGET_TOKENS,
  compileHtml,
  estimateTokens,
  parseMenu,
  parseText,
  renderNode,
  serializeMenu,
  serializeText,
  type CompiledPage,
  type MenuItem,
  type Rendered,
  type SelectorMinter,
} from './index';
import { codePointLength } from './sanitize';
import { utf8Length } from './estimator';
import {
  ALLOWED_HOSTS,
  GATEWAY,
  PLANTED_INJECTION,
  anyHtml,
  baseUrlArb,
  followBudget,
  fullRender,
  intactHtml,
  limitViolations,
  recordingMinter,
  runs,
} from './test-helpers';

const RUNS = runs(250);
const NODE_ID = /^[a-z0-9][a-z0-9.-]*$/;

function renderAll(page: CompiledPage, minter: SelectorMinter, maxTokens?: number, offset?: number): Rendered[] {
  const out: Rendered[] = [];
  for (const id of Object.keys(page.nodes)) {
    const r = renderNode(page, id, {
      minter,
      host: GATEWAY.host,
      port: GATEWAY.port,
      ...(maxTokens !== undefined ? { maxTokens } : {}),
      ...(offset !== undefined ? { offset } : {}),
    });
    if (r === null) throw new Error(`node ${id} did not render`);
    out.push(r);
  }
  return out;
}

const budget = fc.option(fc.integer({ min: MIN_BUDGET_TOKENS, max: 1500 }), { nil: undefined });

describe('the compiler never throws and returns well-formed plain data', () => {
  it('for any input string', () => {
    fc.assert(
      fc.property(anyHtml, baseUrlArb, (html, baseUrl) => {
        const page = compileHtml(html, { baseUrl });
        expect(page.baseUrl).toBe(baseUrl);
        const root = page.nodes[page.rootId];
        expect(root?.kind).toBe('menu');
        expect(Object.getPrototypeOf(page.anchors)).toBe(Object.prototype);
        expect(Object.getPrototypeOf(page.nodes)).toBe(Object.prototype);
        for (const [key, node] of Object.entries(page.nodes)) {
          expect(key).toMatch(NODE_ID);
          expect(node.id).toBe(key);
          if (node.kind === 'text') {
            for (const line of node.lines) {
              expect(line).not.toMatch(/[\r\n]/);
              expect(codePointLength(line)).toBeLessThanOrEqual(200);
            }
            continue;
          }
          for (const e of node.entries) {
            if (e.kind === 'node') expect(Object.hasOwn(page.nodes, e.id)).toBe(true);
            if (e.kind === 'link') expect(new URL(e.url).protocol).toMatch(/^https?:$/);
            if (e.kind === 'search') {
              expect(new URL(e.form.action).protocol).toMatch(/^https?:$/);
              expect(e.form.param).not.toBe('');
            }
          }
        }
        for (const target of Object.values(page.anchors)) expect(Object.hasOwn(page.nodes, target)).toBe(true);
        expect(JSON.parse(JSON.stringify(page))).toEqual(page);
      }),
      RUNS,
    );
  });

  it('keeps code + boilerplate + content === rawTokens exactly', () => {
    fc.assert(
      fc.property(anyHtml, (html) => {
        const { stats } = compileHtml(html, { baseUrl: 'https://example.org/page' });
        expect(stats.rawBytes).toBe(utf8Length(html));
        expect(stats.rawTokens).toBe(estimateTokens(html));
        expect(stats.codeTokens + stats.boilerplateTokens + stats.contentTokens).toBe(stats.rawTokens);
        for (const n of [stats.codeTokens, stats.boilerplateTokens, stats.contentTokens]) {
          expect(Number.isInteger(n)).toBe(true);
          expect(n).toBeGreaterThanOrEqual(0);
        }
      }),
      RUNS,
    );
  });
});

describe('invariant 2: no forged items', () => {
  it('the serialized menu parses to exactly the items the renderer produced', () => {
    fc.assert(
      fc.property(anyHtml, budget, (html, maxTokens) => {
        const page = compileHtml(html, { baseUrl: 'https://example.org/page' });
        for (const r of renderAll(page, recordingMinter(), maxTokens)) {
          if (r.kind === 'menu') {
            const wire = serializeMenu(r.menu);
            expect(parseMenu(wire)).toEqual(r.menu);
            expect(wire.split('\r\n')).toHaveLength(r.menu.items.length + 2);
          } else {
            expect(parseText(serializeText(r.doc))).toEqual(r.doc);
          }
        }
      }),
      RUNS,
    );
  });
});

describe('invariant 5: limits', () => {
  it('every item rendered from any page satisfies the limits', () => {
    fc.assert(
      fc.property(anyHtml, budget, fc.nat(30), (html, maxTokens, offset) => {
        const page = compileHtml(html, { baseUrl: 'https://example.org/page' });
        for (const r of [...renderAll(page, recordingMinter(), maxTokens), ...renderAll(page, recordingMinter(), maxTokens, offset)]) {
          if (r.kind === 'menu') for (const it of r.menu.items) expect(limitViolations(it)).toEqual([]);
        }
      }),
      RUNS,
    );
  });
});

describe('invariant 6: provenance', () => {
  it('every 0, 1 and 7 item carries a selector the gateway minted, for an allowlisted target', () => {
    fc.assert(
      fc.property(anyHtml, budget, (html, maxTokens) => {
        const page = compileHtml(html, { baseUrl: 'https://example.org/page' });
        const minter = recordingMinter();
        for (const r of renderAll(page, minter, maxTokens)) {
          if (r.kind !== 'menu') continue;
          // Check what a client receives: the parsed wire, not the renderer's objects.
          for (const it of parseMenu(serializeMenu(r.menu)).items as MenuItem[]) {
            expect(['i', '0', '1', '7', 'h']).toContain(it.type);
            if (it.type === 'i') {
              expect([it.selector, it.host, it.port]).toEqual(['fake', '(NULL)', 0]);
              continue;
            }
            expect([it.host, it.port]).toEqual([GATEWAY.host, GATEWAY.port]);
            if (it.type === 'h') {
              expect(it.selector.startsWith('URL:')).toBe(true);
              const url = new URL(it.selector.slice(4));
              expect(url.protocol).toMatch(/^https?:$/);
              expect(ALLOWED_HOSTS.has(url.hostname)).toBe(false);
              continue;
            }
            const minted = minter.minted.get(it.selector);
            expect(minted, `${it.type} item with selector ${it.selector} was not minted`).toBeDefined();
            if (!minted) continue;
            if (it.type === '7') expect(minted.kind).toBe('search');
            if (it.type === '0') {
              expect(minted.kind).toBe('node');
              expect(page.nodes[minted.target]?.kind).toBe('text');
            }
            if (it.type === '1') expect(['node', 'page']).toContain(minted.kind);
            if (minted.kind === 'page' || minted.kind === 'search') {
              expect(ALLOWED_HOSTS.has(new URL(minted.target).hostname)).toBe(true);
            }
            if (minted.kind === 'node') expect(Object.hasOwn(page.nodes, minted.target)).toBe(true);
          }
        }
      }),
      RUNS,
    );
  });
});

describe('invariant 7: budget on compiled pages', () => {
  it('no page exceeds the budget and the continuations cover every entry and line once', () => {
    fc.assert(
      fc.property(anyHtml, fc.integer({ min: MIN_BUDGET_TOKENS, max: 1200 }), (html, maxTokens) => {
        const page = compileHtml(html, { baseUrl: 'https://example.org/page' });
        const base = { minter: recordingMinter(), host: GATEWAY.host, port: GATEWAY.port };
        for (const id of Object.keys(page.nodes)) {
          expect(followBudget(page, id, base, maxTokens)).toEqual(fullRender(page, id, base));
        }
      }),
      runs(150),
    );
  });
});

describe('invariant 8: determinism', () => {
  it('compiling the same HTML twice gives byte-identical output, whatever was compiled in between', () => {
    fc.assert(
      fc.property(anyHtml, anyHtml, baseUrlArb, (html, other, baseUrl) => {
        const a = compileHtml(html, { baseUrl });
        compileHtml(other, { baseUrl });
        const b = compileHtml(html, { baseUrl });
        expect(b).toEqual(a);
        expect(JSON.stringify(b)).toBe(JSON.stringify(a));
        const wire = (p: CompiledPage): string =>
          renderAll(p, recordingMinter())
            .map((r) => (r.kind === 'menu' ? serializeMenu(r.menu) : serializeText(r.doc)))
            .join('');
        expect(wire(b)).toBe(wire(a));
      }),
      runs(150),
    );
  });
});

describe('hidden text', () => {
  it('text planted in hidden containers never reaches a menu or a document', () => {
    fc.assert(
      fc.property(intactHtml, (html) => {
        const page = compileHtml(html, { baseUrl: 'https://example.org/page' });
        for (const r of renderAll(page, recordingMinter())) {
          const text = r.kind === 'menu' ? serializeMenu(r.menu) : serializeText(r.doc);
          expect(text).not.toContain(PLANTED_INJECTION);
          expect(text).not.toContain('evil.example/hidden');
        }
      }),
      RUNS,
    );
  });
});
