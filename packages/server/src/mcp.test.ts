import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { MIN_BUDGET_TOKENS } from '@gopherhole/core';
import { createAgentTools } from './agent-tools';
import { errorLog, startTestServer, type TestServer } from './testing/harness';

function textOf(result: Awaited<ReturnType<Client['callTool']>>): string {
  const content = result.content as { type: string; text?: string }[];
  expect(content).toHaveLength(1);
  expect(content[0]?.type).toBe('text');
  return content[0]?.text ?? '';
}

/** Selector of the first compact menu line of `type`. */
function selectorOf(menu: string, type: string): string {
  const line = menu.split('\n').find((l) => l.startsWith(type) && l.includes('\t'));
  expect(line, `a type ${type} line in:\n${menu}`).toBeDefined();
  return (line ?? '').split('\t')[1] ?? '';
}

describe('MCP endpoint', () => {
  let server: TestServer;
  let client: Client;
  const log = errorLog();

  beforeAll(async () => {
    server = await startTestServer({}, { logError: log.logError });
    client = new Client({ name: 'gopherhole-test', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${server.base}/mcp`)));
  });
  afterAll(async () => {
    await client.close();
    await server.close();
    expect(log.entries).toEqual([]);
  });

  it('lists exactly the agent tools, with their own schemas and descriptions', async () => {
    const { tools } = await client.listTools();
    const specs = createAgentTools(server.gateway).specs;
    expect(tools.map((t) => t.name)).toEqual(['menu', 'read', 'search']);
    for (const spec of specs) {
      const tool = tools.find((t) => t.name === spec.name);
      expect(tool?.description).toBe(spec.description);
      expect(tool?.inputSchema).toEqual(spec.inputSchema);
      expect(tool?.annotations?.readOnlyHint).toBe(true);
    }
  });

  it('calls menu, read and search', async () => {
    const root = textOf(await client.callTool({ name: 'menu', arguments: {} }));
    expect(root).toMatch(/^1.*\tdemo/m);
    const demo = textOf(await client.callTool({ name: 'menu', arguments: { target: selectorOf(root, '1') } }));
    expect(demo).toMatch(/^7/m);

    const doc = textOf(await client.callTool({ name: 'read', arguments: { selector: selectorOf(demo, '0') } }));
    expect(doc.length).toBeGreaterThan(20);
    expect(doc).not.toContain('\r');

    const results = await client.callTool({ name: 'search', arguments: { selector: selectorOf(demo, '7'), query: 'ferry' } });
    expect(results.isError).toBe(false);
    expect(textOf(results)).toMatch(/^[01]/m);

    const cut = textOf(await client.callTool({ name: 'menu', arguments: { target: 'https://demo/', max_tokens: MIN_BUDGET_TOKENS } }));
    expect(cut.length).toBeGreaterThan(10);
  });

  it('reports bad arguments and failures as tool errors', async () => {
    const bad = await client.callTool({ name: 'read', arguments: { selector: 5 } });
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toMatch(/selector must be a string/);
    const small = await client.callTool({ name: 'menu', arguments: { max_tokens: 10 } });
    expect(small.isError).toBe(true);
    const missing = await client.callTool({ name: 'read', arguments: { selector: 'example.com/' } });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toMatch(/^3/);
    const unknown = await client.callTool({ name: 'fetch', arguments: {} });
    expect(unknown.isError).toBe(true);
  });

  it('refuses an oversized body and junk without falling over', async () => {
    const big = await fetch(`${server.base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(100_000) } }),
    });
    expect(big.status).toBe(413);
    const junk = await fetch(`${server.base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: '{ not json',
    });
    expect(junk.status).toBeGreaterThanOrEqual(400);
    expect(junk.status).toBeLessThan(500);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(3);
  });
});
