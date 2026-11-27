import { formatMenuCompact, MIN_BUDGET_TOKENS } from '@gopherhole/core';
import type { Gateway, GatewayResponse } from '@gopherhole/adapter-web';

/**
 * The three tools an AI agent gets, in one place, so the MCP endpoint and the benchmark's
 * Gopherhole arm use exactly the same names, descriptions, schemas and output.
 * See "MCP tools" in .kiro/steering/api.md.
 */
export type AgentToolName = 'menu' | 'read' | 'search';

export interface AgentToolSpec {
  readonly name: AgentToolName;
  /** Written for a model: what the tool returns and how to read the compact menu format. */
  readonly description: string;
  /** JSON Schema of the arguments. */
  readonly inputSchema: {
    readonly type: 'object';
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required: readonly string[];
    readonly additionalProperties: false;
  };
}

export interface AgentToolResult {
  /** A menu in the compact form of `formatMenuCompact`, or a document's lines joined by LF. */
  readonly text: string;
  /** True when the arguments were invalid or the gateway answered with an error item. */
  readonly isError: boolean;
}

export interface AgentTools {
  readonly specs: readonly AgentToolSpec[];
  /** Validates `args` against the tool's schema and runs it. Never throws and never rejects. */
  call(name: string, args: unknown): Promise<AgentToolResult>;
}

// Every word below is sent to the model with every request: keep it short and exact.

const MENU_DESCRIPTION = [
  'Browse web pages as Gopher menus.',
  'Omit target for the root menu of served sites. target is a selector from a menu, or an https:// URL of a served site.',
  'Each menu line is one item: type character, display text, TAB, selector.',
  'Types: 1 menu (use menu), 0 text (use read), 7 search (use search), h external link (not fetchable), i info text (no selector), 3 error.',
  'Copy selectors exactly. max_tokens caps a reply; a cut menu ends with a 1 "More (N more entries)" item whose selector continues it.',
].join('\n');

const READ_DESCRIPTION =
  'Read a text document: the selector of a type 0 item. Returns its lines. ' +
  'A document cut by max_tokens ends with a line naming the selector that continues it.';

const SEARCH_DESCRIPTION =
  'Search: the selector of a type 7 item and a query. Returns a menu of results.';

const MAX_TOKENS_SCHEMA = {
  type: 'integer',
  minimum: MIN_BUDGET_TOKENS,
  description: 'Cap on reply size in tokens.',
} as const;

const SPECS: readonly AgentToolSpec[] = [
  {
    name: 'menu',
    description: MENU_DESCRIPTION,
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Selector or https:// URL. Omit for the root menu.' },
        max_tokens: MAX_TOKENS_SCHEMA,
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'read',
    description: READ_DESCRIPTION,
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Selector of a type 0 item.' },
        max_tokens: MAX_TOKENS_SCHEMA,
      },
      required: ['selector'],
      additionalProperties: false,
    },
  },
  {
    name: 'search',
    description: SEARCH_DESCRIPTION,
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Selector of a type 7 item.' },
        query: { type: 'string', description: 'Search text.' },
        max_tokens: MAX_TOKENS_SCHEMA,
      },
      required: ['selector', 'query'],
      additionalProperties: false,
    },
  },
];

/** Longest string argument accepted. The gateway refuses far shorter selectors and queries itself. */
const MAX_ARG_CHARS = 8192;

const INTERNAL_ERROR = 'The gateway could not answer this request.';

type Checked = { readonly ok: true; readonly selector: string; readonly search?: string; readonly maxTokens?: number } | { readonly ok: false; readonly error: string };

function fail(text: string): AgentToolResult {
  return { text, isError: true };
}

/** Checks `args` against `spec.inputSchema`. Hand-written: the schemas are small and flat. */
function check(spec: AgentToolSpec, args: unknown): Checked {
  const value = args === undefined ? {} : args;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: `Invalid arguments for ${spec.name}: expected an object.` };
  }
  const record = value as Record<string, unknown>;
  const { properties, required } = spec.inputSchema;
  for (const key of Object.keys(record)) {
    if (!Object.hasOwn(properties, key)) {
      return { ok: false, error: `Invalid arguments for ${spec.name}: unknown argument ${JSON.stringify(key.slice(0, 40))}.` };
    }
  }
  for (const key of required) {
    if (record[key] === undefined) return { ok: false, error: `Invalid arguments for ${spec.name}: ${key} is required.` };
  }
  for (const key of ['target', 'selector', 'query']) {
    const v = record[key];
    if (v === undefined) continue;
    if (typeof v !== 'string') return { ok: false, error: `Invalid arguments for ${spec.name}: ${key} must be a string.` };
    if (v.length > MAX_ARG_CHARS) return { ok: false, error: `Invalid arguments for ${spec.name}: ${key} is too long.` };
  }
  const maxTokens = record.max_tokens;
  if (maxTokens !== undefined && (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < MIN_BUDGET_TOKENS)) {
    return { ok: false, error: `Invalid arguments for ${spec.name}: max_tokens must be an integer of at least ${MIN_BUDGET_TOKENS}.` };
  }
  const selector = (spec.name === 'menu' ? record.target : record.selector) as string | undefined;
  return {
    ok: true,
    selector: selector ?? '',
    ...(spec.name === 'search' ? { search: record.query as string } : {}),
    ...(maxTokens === undefined ? {} : { maxTokens: maxTokens as number }),
  };
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.slice(0, 100) || 'that address';
  } catch {
    return 'that address';
  }
}

export function createAgentTools(gateway: Gateway): AgentTools {
  const home = { host: gateway.config.gopherHost, port: gateway.config.gopherPort };

  const format = (response: GatewayResponse): AgentToolResult => {
    if (response.kind === 'text') return { text: response.doc.lines.join('\n'), isError: false };
    return {
      text: formatMenuCompact(response.menu, home),
      isError: response.menu.items.some((item) => item.type === '3'),
    };
  };

  return {
    specs: SPECS,

    async call(name, args) {
      try {
        const spec = SPECS.find((s) => s.name === name);
        if (spec === undefined) {
          return fail(`Unknown tool ${JSON.stringify(String(name).slice(0, 40))}. The tools are menu, read and search.`);
        }
        const checked = check(spec, args);
        if (!checked.ok) return fail(checked.error);

        let selector = checked.selector.trim() === '' ? '' : checked.selector;
        if (/^https?:\/\//i.test(selector.trim())) {
          const served = gateway.toSelector(selector.trim());
          if (served === null) {
            return fail(`The gateway does not serve ${hostOf(selector.trim())}. Call menu without a target for the sites it serves.`);
          }
          selector = served;
        }
        const response = await gateway.resolve(selector, {
          ...(checked.search === undefined ? {} : { search: checked.search }),
          ...(checked.maxTokens === undefined ? {} : { maxTokens: checked.maxTokens }),
        });
        return format(response);
      } catch {
        return fail(INTERNAL_ERROR);
      }
    },
  };
}
