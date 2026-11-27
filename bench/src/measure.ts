/**
 * The token measure, defined once and used identically for every arm. Its wording is
 * copied into summary.md so the figures always travel with their definition.
 */
import type Anthropic from '@anthropic-ai/sdk';

export const MEASURE = {
  inputTokens:
    'Input tokens of a run = the sum, over every Messages API request the run made, of ' +
    'usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens, exactly as the API ' +
    'reported them. Every request re-sends the conversation so far, so a page read early in a run is counted again ' +
    'in each later request: the figure is what the model read, and what a run without prompt caching is billed for. ' +
    'The benchmark sets no cache_control, so the two cache fields are expected to be 0; they are kept separately in ' +
    'each trace and included in the sum whatever their value, so the figure does not depend on caching.',
  outputTokens:
    'Output tokens of a run = the sum of usage.output_tokens over its requests. It includes thinking tokens (adaptive ' +
    'thinking is on, the same for every arm); usage.output_tokens_details.thinking_tokens is kept separately in each trace.',
  toolCalls: 'Tool calls = the tool calls the benchmark executed and returned to the model.',
  durationMs:
    'Time = wall-clock milliseconds from the start of the first request to the end of the last, including tool execution ' +
    '(a gateway fetch, or a cache hit) and the model time; both parts are also kept separately in each trace.',
} as const;

export interface RequestTokens {
  /** input + cache creation + cache read. */
  readonly input: number;
  readonly uncachedInput: number;
  readonly cacheCreation: number;
  readonly cacheRead: number;
  readonly output: number;
  /** `null` when the API did not report it. */
  readonly thinking: number | null;
}

const count = (value: number | null | undefined): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export function requestTokens(usage: Anthropic.Usage): RequestTokens {
  const uncachedInput = count(usage.input_tokens);
  const cacheCreation = count(usage.cache_creation_input_tokens);
  const cacheRead = count(usage.cache_read_input_tokens);
  const thinking = usage.output_tokens_details?.thinking_tokens;
  return {
    input: uncachedInput + cacheCreation + cacheRead,
    uncachedInput,
    cacheCreation,
    cacheRead,
    output: count(usage.output_tokens),
    thinking: typeof thinking === 'number' ? thinking : null,
  };
}
