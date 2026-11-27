/**
 * What each arm gives the model: tool definitions and the function that runs a call.
 *
 * - `html`: one tool, `fetch_html`, returning the page's HTML as the gateway fetched it.
 * - `markdown`: one tool, `fetch_markdown`, returning that same HTML converted locally.
 * - `gopherhole`: the three tools of `createAgentTools`, exactly as the MCP endpoint
 *   serves them (names, descriptions, schemas and output are taken from it unchanged).
 *
 * The two baselines read pages through `Gateway.source`, Gopherhole through `resolve`
 * (inside the agent tools). Both use the gateway's one cache entry per page, so every
 * arm works from the same bytes.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Gateway } from '@gopherhole/adapter-web';
import type { AgentTools } from '@gopherhole/server';
import type { ArmId } from '@gopherhole/server/api-types';
import { htmlToMarkdown } from './markdown';

export type { ArmId };
export const ARMS: readonly ArmId[] = ['html', 'markdown', 'gopherhole'];

export interface ToolOutcome {
  readonly text: string;
  readonly isError: boolean;
}

export interface ArmToolset {
  readonly arm: ArmId;
  /** Sent to the model as `tools`, in this order. */
  readonly tools: readonly Anthropic.Tool[];
  /** Runs one tool call. Never throws. */
  call(name: string, input: unknown): Promise<ToolOutcome>;
}

const URL_SCHEMA: Anthropic.Tool.InputSchema = {
  type: 'object',
  properties: {
    url: { type: 'string', description: 'Absolute http:// or https:// URL of the page.' },
  },
  required: ['url'],
  additionalProperties: false,
};

const GET_ONLY =
  'It makes GET requests only; to use a site search form, fetch the URL the form would submit (its action with the query in the query string).';

export const FETCH_HTML: Anthropic.Tool = {
  name: 'fetch_html',
  description:
    'Fetch a web page by URL and return its HTML source exactly as the server sent it. ' +
    'The first line of the result is "URL: <address>", the address of the page after any redirects; ' +
    `relative links in the HTML resolve against it. ${GET_ONLY}`,
  input_schema: URL_SCHEMA,
};

export const FETCH_MARKDOWN: Anthropic.Tool = {
  name: 'fetch_markdown',
  description:
    'Fetch a web page by URL and return the whole page converted to Markdown, with scripts and styles removed. ' +
    'Links are kept, as absolute URLs. The first line of the result is "URL: <address>", the address of the page ' +
    `after any redirects. ${GET_ONLY}`,
  input_schema: URL_SCHEMA,
};

function urlArgument(input: unknown): { url: string } | { error: string } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { error: 'The arguments must be an object with a "url" string.' };
  }
  const args = input as Record<string, unknown>;
  const extra = Object.keys(args).find((key) => key !== 'url');
  if (extra !== undefined) return { error: `Unknown argument "${extra}". The only argument is "url".` };
  const url = args.url;
  if (typeof url !== 'string' || url.trim() === '') return { error: 'The "url" argument must be a non-empty string.' };
  if (!/^https?:\/\//i.test(url.trim())) return { error: 'The "url" argument must be an absolute http:// or https:// URL.' };
  return { url: url.trim() };
}

/** The exact text the baseline tools return for a fetched page. */
export function baselineText(url: string, body: string): string {
  return `URL: ${url}\n\n${body}`;
}

function baselineArm(arm: 'html' | 'markdown', tool: Anthropic.Tool, gateway: Gateway): ArmToolset {
  return {
    arm,
    tools: [tool],
    async call(name, input) {
      if (name !== tool.name) return { text: `Error: unknown tool "${name}". The only tool is "${tool.name}".`, isError: true };
      const parsed = urlArgument(input);
      if ('error' in parsed) return { text: `Error: ${parsed.error}`, isError: true };
      try {
        const page = await gateway.source(parsed.url);
        if (!page.ok) return { text: `Error: ${page.error}`, isError: true };
        const body = arm === 'html' ? page.html : htmlToMarkdown(page.html, page.url);
        return { text: baselineText(page.url, body), isError: false };
      } catch {
        // `source` never rejects by contract; this keeps a broken page from ending the run.
        return { text: 'Error: the page could not be read.', isError: true };
      }
    },
  };
}

export function createHtmlArm(gateway: Gateway): ArmToolset {
  return baselineArm('html', FETCH_HTML, gateway);
}

export function createMarkdownArm(gateway: Gateway): ArmToolset {
  return baselineArm('markdown', FETCH_MARKDOWN, gateway);
}

/** The Gopherhole arm. `agentTools` is `createAgentTools(gateway)` from @gopherhole/server. */
export function createGopherholeArm(agentTools: AgentTools): ArmToolset {
  const tools: Anthropic.Tool[] = agentTools.specs.map((spec) => ({
    name: spec.name,
    description: spec.description,
    input_schema: {
      type: 'object',
      properties: spec.inputSchema.properties,
      required: [...spec.inputSchema.required],
      additionalProperties: spec.inputSchema.additionalProperties,
    },
  }));
  return {
    arm: 'gopherhole',
    tools,
    async call(name, input) {
      try {
        const result = await agentTools.call(name, input);
        return { text: result.text, isError: result.isError };
      } catch {
        // `call` never rejects by contract; this keeps a bug there from ending the run.
        return { text: 'Error: the tool failed.', isError: true };
      }
    },
  };
}

/** The tool's main argument, shortened, for traces and the replay view. */
export function mainArgument(input: unknown, max = 120): string {
  let text = '';
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    const args = input as Record<string, unknown>;
    const main = ['url', 'target', 'selector'].map((k) => args[k]).find((v) => typeof v === 'string');
    text = typeof main === 'string' ? main : '';
    if (typeof args.query === 'string') text = `${text === '' ? '' : `${text} `}"${args.query}"`;
    if (text === '' && Object.keys(args).length === 0) text = '(no arguments)';
  }
  if (text === '') text = JSON.stringify(input) ?? '';
  return Array.from(text).length > max ? `${Array.from(text).slice(0, max - 1).join('')}…` : text;
}
