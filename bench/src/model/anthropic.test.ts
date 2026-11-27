/**
 * The real client, offline: the SDK's own `fetch` option is replaced, so these tests
 * check the request the SDK actually sends and how it reads answers and errors, with no
 * network and no key. What they cannot check is the live API itself.
 */
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { ModelCallError } from './client';
import { createAnthropicModelClient, toModelCallError } from './anthropic';

const PARAMS: Anthropic.MessageCreateParamsNonStreaming = {
  model: 'claude-opus-5-5',
  max_tokens: 16000,
  system: 'system prompt',
  tools: [{ name: 'fetch_html', description: 'd', input_schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } }],
  messages: [{ role: 'user', content: 'Question: q' }],
  thinking: { type: 'adaptive' },
  output_config: { effort: 'medium' },
};

const MESSAGE = {
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [{ type: 'text', text: 'ANSWER: 1894', citations: null }],
  stop_reason: 'end_turn',
  stop_sequence: null,
  stop_details: null,
  container: null,
  diagnostics: null,
  usage: { input_tokens: 120, output_tokens: 30, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
};

function fakeFetch(status: number, body: unknown, seen: { url: string; body: unknown; headers: Headers }[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(input), body: JSON.parse(String(init?.body ?? 'null')), headers: new Headers(init?.headers) });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } });
  }) as typeof fetch;
}

describe('createAnthropicModelClient', () => {
  it('sends the request unchanged to the regular Messages endpoint, with no fallback and no beta header', async () => {
    const seen: { url: string; body: unknown; headers: Headers }[] = [];
    const client = createAnthropicModelClient({ apiKey: 'test-key', fetch: fakeFetch(200, MESSAGE, seen) });
    const message = await client.create(PARAMS);
    expect(client.kind).toBe('anthropic-sdk');
    expect(client.description).toMatch(/^@anthropic-ai\/sdk \d+\.\d+\.\d+$/);
    expect(message.model).toBe('claude-opus-5-5');
    expect(message.usage.input_tokens).toBe(120);
    expect(seen).toHaveLength(1);
    expect(new URL(seen[0]?.url ?? '').pathname).toBe('/v1/messages');
    expect(seen[0]?.body).toEqual(PARAMS);
    expect(seen[0]?.body).not.toHaveProperty('fallbacks');
    expect(seen[0]?.headers.get('anthropic-beta')).toBeNull();
  });

  it('does not retry: an overloaded answer is one request and a transient ModelCallError', async () => {
    const seen: { url: string; body: unknown; headers: Headers }[] = [];
    const client = createAnthropicModelClient({ apiKey: 'test-key', fetch: fakeFetch(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, seen) });
    const error = await client.create(PARAMS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelCallError);
    expect((error as ModelCallError).details).toMatchObject({ status: 529, type: 'overloaded_error', transient: true, requestId: 'req_test' });
    expect(seen).toHaveLength(1);
  });

  it('marks a bad request as not transient', async () => {
    const client = createAnthropicModelClient({
      apiKey: 'test-key',
      fetch: fakeFetch(400, { type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long' } }, []),
    });
    const error = (await client.create(PARAMS).catch((e: unknown) => e)) as ModelCallError;
    expect(error.details).toMatchObject({ status: 400, type: 'invalid_request_error', transient: false });
  });
});

describe('toModelCallError', () => {
  it('maps the SDK error classes', () => {
    const headers = new Headers();
    expect(toModelCallError(new Anthropic.RateLimitError(429, { error: { type: 'rate_limit_error' } }, 'slow down', headers)).details).toMatchObject({
      status: 429,
      type: 'rate_limit_error',
      transient: true,
    });
    expect(toModelCallError(new Anthropic.AuthenticationError(401, undefined, 'bad key', headers)).details).toMatchObject({ status: 401, transient: false });
    expect(toModelCallError(new Anthropic.APIConnectionTimeoutError()).details).toEqual({ type: 'timeout', transient: true });
    expect(toModelCallError(new Anthropic.APIConnectionError({ message: 'reset' })).details).toEqual({ type: 'connection', transient: true });
    expect(toModelCallError(new Error('bug')).details).toEqual({ type: 'client', transient: false });
  });
});
