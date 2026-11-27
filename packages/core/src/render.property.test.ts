/**
 * Invariant 7 (budget) and invariant 5 (limits) for the renderer, on synthetic pages
 * built to be as hostile as possible: worst-case selectors, hosts and display strings,
 * over-long lines, lines that are a lone dot, dangling entries. The same properties are
 * checked on compiled HTML in compiler.property.test.ts.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MIN_BUDGET_TOKENS, renderNode, type CompiledPage, type Entry } from './index';
import {
  ASTRAL_TITLE,
  WORST_HOST,
  WORST_INFO,
  followBudget,
  fullRender,
  limitViolations,
  setups,
  syntheticPage,
  runs,
  worstMinter,
  type Setup,
} from './test-helpers';

const RUNS = runs(150);

describe('invariant 7: budget', () => {
  it('never exceeds the budget, and following "next" visits everything once, in order', () => {
    fc.assert(
      fc.property(syntheticPage, fc.integer({ min: MIN_BUDGET_TOKENS, max: 2500 }), fc.constantFrom(0, 1), (page, maxTokens, which) => {
        const setup = setups[which] as Setup;
        const base = { minter: setup.minter, host: setup.host, port: 65535 };
        for (const id of Object.keys(page.nodes)) {
          expect(followBudget(page, id, base, maxTokens)).toEqual(fullRender(page, id, base));
        }
      }),
      RUNS,
    );
  });

  it('makes progress at MIN_BUDGET_TOKENS in the worst case: longest display, selector and host', () => {
    const worstEntries: Entry[] = [];
    for (let i = 0; i < 30; i++) {
      worstEntries.push({ kind: 'info', text: WORST_INFO });
      worstEntries.push({ kind: 'link', url: `https://example.org/served/${i}`, title: ASTRAL_TITLE });
      worstEntries.push({ kind: 'node', id: 't0', title: ASTRAL_TITLE });
      worstEntries.push({ kind: 'search', title: ASTRAL_TITLE, form: { action: `https://example.org/s${i}`, param: 'q' } });
    }
    const worstLines = Array.from({ length: 40 }, () => '.' + '\u{1F4A9}'.repeat(400));
    const page: CompiledPage = {
      baseUrl: 'https://example.org/p',
      title: 'Worst',
      rootId: 'root',
      nodes: {
        root: { kind: 'menu', id: 'root', title: 'Root', entries: worstEntries },
        t0: { kind: 'text', id: 't0', title: 'T', lines: worstLines },
      },
      anchors: {},
      stats: { rawBytes: 0, rawTokens: 0, codeTokens: 0, boilerplateTokens: 0, contentTokens: 0 },
    };
    const base = { minter: worstMinter(), host: WORST_HOST, port: 65535 };
    for (const id of ['root', 't0']) {
      const items = followBudget(page, id, base, MIN_BUDGET_TOKENS);
      expect(items).toEqual(fullRender(page, id, base));
    }
  });
});

describe('invariant 5: limits on synthetic pages', () => {
  it('every rendered item satisfies the limits, with or without a budget, from any offset', () => {
    fc.assert(
      fc.property(syntheticPage, fc.nat(45), fc.option(fc.integer({ min: MIN_BUDGET_TOKENS, max: 4000 }), { nil: undefined }), (page, offset, maxTokens) => {
        for (const setup of setups) {
          for (const id of Object.keys(page.nodes)) {
            const r = renderNode(page, id, { minter: setup.minter, host: setup.host, port: 70, offset, ...(maxTokens !== undefined ? { maxTokens } : {}) });
            if (r?.kind === 'menu') for (const it of r.menu.items) expect(limitViolations(it)).toEqual([]);
          }
        }
      }),
      RUNS,
    );
  });
});
