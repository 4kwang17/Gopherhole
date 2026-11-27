import { describe, expect, it } from 'vitest';
import { estimateTokens, MIN_BUDGET_TOKENS } from '@gopherhole/core';
import { createGateway, type Gateway } from '@gopherhole/adapter-web';
import { demoSite } from '@gopherhole/demo-site';
import { createAgentTools } from './agent-tools';

const gateway = createGateway({
  sites: [],
  localSites: { demo: demoSite },
  gopherHost: 'localhost',
  gopherPort: 7070,
  userAgent: 'Gopherhole/test',
});
const tools = createAgentTools(gateway);

function lineOf(menu: string, type: string): { display: string; selector: string } {
  const line = menu.split('\n').find((l) => l.startsWith(type) && l.includes('\t'));
  if (line === undefined) throw new Error(`no type ${type} line in:\n${menu}`);
  const [display = '', selector = ''] = line.slice(1).split('\t');
  return { display, selector };
}

describe('agent tool specs', () => {
  it('are menu, read and search, with strict object schemas', () => {
    expect(tools.specs.map((s) => s.name)).toEqual(['menu', 'read', 'search']);
    for (const spec of tools.specs) {
      expect(spec.inputSchema.type).toBe('object');
      expect(spec.inputSchema.additionalProperties).toBe(false);
      for (const key of spec.inputSchema.required) expect(Object.keys(spec.inputSchema.properties)).toContain(key);
      expect(spec.inputSchema.properties.max_tokens).toMatchObject({ type: 'integer', minimum: MIN_BUDGET_TOKENS });
    }
    expect(tools.specs.find((s) => s.name === 'search')?.inputSchema.required).toEqual(['selector', 'query']);
  });

  it('explain the compact format, the types, selectors and max_tokens, and stay short', () => {
    const menu = tools.specs[0]?.description ?? '';
    for (const word of ['TAB', 'selector', '1 menu', '0 text', '7 search', 'h ', 'i ', '3 error', 'max_tokens', 'More']) {
      expect(menu).toContain(word);
    }
    // Every word is paid for on every request.
    const all = tools.specs.map((s) => s.description + JSON.stringify(s.inputSchema)).join('');
    expect(estimateTokens(all)).toBeLessThan(400);
  });
});

describe('agent tool calls', () => {
  it('menu: the root menu without a target, a page by selector or by URL', async () => {
    const root = await tools.call('menu', {});
    expect(root.isError).toBe(false);
    expect(root.text).not.toContain('\r');
    expect(root.text.split('\n')[0]).toMatch(/^i/);
    const demoSelector = lineOf(root.text, '1').selector;
    expect(await tools.call('menu', undefined)).toEqual(root);

    const page = await tools.call('menu', { target: demoSelector });
    expect(page.isError).toBe(false);
    expect(page.text).toMatch(/^7/m);
    // Items on the gateway's own host and port carry no host or port fields.
    for (const line of page.text.split('\n')) expect(line.split('\t').length).toBeLessThanOrEqual(2);
    expect((await tools.call('menu', { target: 'https://demo/' })).text).toBe(page.text);
  });

  it('read: a document as lines joined by LF', async () => {
    const page = await tools.call('menu', { target: 'demo/' });
    const doc = await tools.call('read', { selector: lineOf(page.text, '0').selector });
    expect(doc.isError).toBe(false);
    const expected = await gateway.resolve(lineOf(page.text, '0').selector);
    expect(expected.kind).toBe('text');
    if (expected.kind === 'text') expect(doc.text).toBe(expected.doc.lines.join('\n'));
  });

  it('search: a menu of results', async () => {
    const page = await tools.call('menu', { target: 'demo/' });
    const result = await tools.call('search', { selector: lineOf(page.text, '7').selector, query: 'ferry' });
    expect(result.isError).toBe(false);
    expect(result.text).toMatch(/^[01]/m);
  });

  it('max_tokens: a cut reply stays in budget and continues through its last item or line', async () => {
    const page = await tools.call('menu', { target: 'demo/' });
    let continued = false;
    for (const line of page.text.split('\n').filter((l) => /^[01]/.test(l))) {
      const selector = line.split('\t')[1] ?? '';
      const cut = await tools.call('menu', { target: selector, max_tokens: MIN_BUDGET_TOKENS });
      expect(estimateTokens(cut.text)).toBeLessThanOrEqual(MIN_BUDGET_TOKENS);
      const last = cut.text.split('\n').at(-1) ?? '';
      const more = /^1More \(\d+ more entr(?:y|ies)\)\t(.+)$/.exec(last) ?? /^\[Continued: lines \d+ to \d+ are at selector (.+)\]$/.exec(last);
      if (more === null) continue;
      const rest = await tools.call('read', { selector: more[1] ?? '' });
      expect(rest.isError).toBe(false);
      expect(rest.text.length).toBeGreaterThan(0);
      continued = true;
      break;
    }
    expect(continued).toBe(true);
  });

  it('reports invalid arguments as errors, without throwing', async () => {
    const cases: [string, unknown, RegExp][] = [
      ['menu', null, /expected an object/],
      ['menu', [], /expected an object/],
      ['menu', 'demo', /expected an object/],
      ['menu', { target: 5 }, /target must be a string/],
      ['menu', { selector: 'demo' }, /unknown argument "selector"/],
      ['read', {}, /selector is required/],
      ['search', { selector: 'demo/' }, /query is required/],
      ['search', { selector: 'demo/', query: ['x'] }, /query must be a string/],
      ['menu', { max_tokens: MIN_BUDGET_TOKENS - 1 }, /max_tokens must be an integer of at least/],
      ['menu', { max_tokens: 400.5 }, /max_tokens/],
      ['menu', { max_tokens: '400' }, /max_tokens/],
      ['read', { selector: 'x'.repeat(10_000) }, /too long/],
      ['fetch', {}, /Unknown tool "fetch"/],
    ];
    for (const [name, args, message] of cases) {
      const result = await tools.call(name, args);
      expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
      expect(result.text).toMatch(message);
    }
  });

  it('reports gateway failures as errors', async () => {
    const notServed = await tools.call('menu', { target: 'https://example.com/page' });
    expect(notServed).toEqual({ isError: true, text: expect.stringMatching(/does not serve example\.com/) });
    const missing = await tools.call('read', { selector: 'demo/no/such/page' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/^3/);
  });

  it('never throws, even when the gateway does', async () => {
    const broken = {
      config: gateway.config,
      toSelector: () => {
        throw new Error('boom');
      },
      resolve: () => Promise.reject(new Error('boom')),
    } as unknown as Gateway;
    const brokenTools = createAgentTools(broken);
    expect(await brokenTools.call('menu', {})).toEqual({ isError: true, text: 'The gateway could not answer this request.' });
    expect(await brokenTools.call('menu', { target: 'https://demo/' })).toEqual({ isError: true, text: 'The gateway could not answer this request.' });
  });
});
