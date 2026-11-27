/**
 * `POST /mcp`: MCP over Streamable HTTP, stateless. Each request gets its own server and
 * transport (the SDK refuses to reuse a stateless transport), which costs little: the
 * tools hold no state of their own.
 *
 * It uses the SDK's low-level `Server` rather than `McpServer` on purpose: the tools'
 * JSON Schemas, descriptions and output come from `createAgentTools`, which the
 * benchmark's Gopherhole arm calls directly, and `McpServer` would re-derive the schemas
 * from zod. This way both see byte-identical tool definitions and results.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { AgentTools } from './agent-tools';
import { VERSION } from './version';

/** Largest JSON-RPC request body accepted. A tool call is a few hundred bytes. */
export const MCP_MAX_BODY_BYTES = 64 * 1024;

function createMcpServer(tools: AgentTools): Server {
  const server = new Server({ name: 'gopherhole', version: VERSION }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.specs.map((spec) => ({
      name: spec.name,
      description: spec.description,
      inputSchema: {
        ...spec.inputSchema,
        properties: { ...spec.inputSchema.properties },
        required: [...spec.inputSchema.required],
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await tools.call(request.params.name, request.params.arguments ?? {});
    return { content: [{ type: 'text' as const, text: result.text }], isError: result.isError };
  });
  return server;
}

function jsonRpcError(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

export async function handleMcp(req: IncomingMessage, res: ServerResponse, tools: AgentTools): Promise<void> {
  if (req.method !== 'POST') {
    // Stateless: there is no session to stream server messages on or to delete.
    jsonRpcError(res, 405, 'Method not allowed. Send JSON-RPC requests with POST.', { Allow: 'POST' });
    return;
  }
  const server = createMcpServer(tools);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: MCP_MAX_BODY_BYTES,
  });
  res.on('close', () => {
    void transport.close().catch(() => {});
    void server.close().catch(() => {});
  });
  await server.connect(transport);
  await transport.handleRequest(req, res);
}
