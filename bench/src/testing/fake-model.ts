/**
 * TESTS ONLY. A scripted stand-in for the model API. Its token counts are invented
 * (derived from request sizes so they grow the way real ones do), and every trace it
 * produces says `client.kind: 'scripted-fake'`, which the report refuses to write into
 * bench/results. The CLI cannot select it.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { estimateTokens } from '@gopherhole/core';
import { ModelCallError, type ModelClient } from '../model/client';

export interface FakeTurn {
  readonly text?: string;
  readonly toolUses?: readonly { readonly name: string; readonly input: unknown }[];
  /** Default: `tool_use` when there are tool uses, else `end_turn`. */
  readonly stopReason?: Anthropic.StopReason;
  /** Default: the requested model. */
  readonly model?: string;
  readonly usage?: Partial<Pick<Anthropic.Usage, 'input_tokens' | 'output_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'>>;
  readonly thinkingTokens?: number;
}

export type FakeStep = FakeTurn | { readonly error: ModelCallError };

/** Decides the next turn from the request; `index` counts requests from 0 across the client's life. */
export type Script = (params: Anthropic.MessageCreateParamsNonStreaming, index: number) => FakeStep | Promise<FakeStep>;

export interface ScriptedModel extends ModelClient {
  readonly requests: Anthropic.MessageCreateParamsNonStreaming[];
}

let ids = 0;

/** Invented, deterministic input size: the estimator over the request's JSON. */
export function fakeInputTokens(params: Anthropic.MessageCreateParamsNonStreaming): number {
  return estimateTokens(JSON.stringify({ system: params.system, tools: params.tools, messages: params.messages }));
}

export function message(params: Anthropic.MessageCreateParamsNonStreaming, turn: FakeTurn): Anthropic.Message {
  const content: Anthropic.ContentBlock[] = [{ type: 'thinking', thinking: '', signature: 'fake-signature' }];
  if (turn.text !== undefined) content.push({ type: 'text', text: turn.text, citations: null });
  for (const use of turn.toolUses ?? []) {
    content.push({ type: 'tool_use', id: `toolu_fake_${++ids}`, name: use.name, input: use.input, caller: { type: 'direct' } });
  }
  const stop: Anthropic.StopReason = turn.stopReason ?? ((turn.toolUses?.length ?? 0) > 0 ? 'tool_use' : 'end_turn');
  const output = turn.usage?.output_tokens ?? 40 + estimateTokens(turn.text ?? '') + 20 * (turn.toolUses?.length ?? 0);
  return {
    id: `msg_fake_${++ids}`,
    type: 'message',
    role: 'assistant',
    model: turn.model ?? params.model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    stop_details: stop === 'refusal' ? { type: 'refusal', category: null, explanation: 'scripted refusal' } : null,
    container: null,
    diagnostics: null,
    usage: {
      input_tokens: turn.usage?.input_tokens ?? fakeInputTokens(params),
      output_tokens: output,
      cache_creation_input_tokens: turn.usage?.cache_creation_input_tokens ?? 0,
      cache_read_input_tokens: turn.usage?.cache_read_input_tokens ?? 0,
      cache_creation: null,
      inference_geo: null,
      output_tokens_details: { thinking_tokens: turn.thinkingTokens ?? Math.min(10, output) },
      server_tool_use: null,
      service_tier: 'standard',
      speed: 'standard',
    },
  } as Anthropic.Message;
}

export function scriptedModel(script: Script): ScriptedModel {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return {
    kind: 'scripted-fake',
    description: 'scripted fake model (tests only)',
    requests,
    async create(params) {
      // Keep a deep copy: the runner keeps appending to the same messages array.
      requests.push(structuredClone(params));
      const step = await script(params, requests.length - 1);
      if ('error' in step) throw step.error;
      return message(params, step);
    },
  };
}

/** The text of the latest tool results in the conversation, in order. */
export function lastToolResults(params: Anthropic.MessageCreateParamsNonStreaming): string[] {
  const last = params.messages[params.messages.length - 1];
  if (last === undefined || last.role !== 'user' || typeof last.content === 'string') return [];
  return last.content
    .filter((b): b is Anthropic.ToolResultBlockParam => b.type === 'tool_result')
    .map((b) => (typeof b.content === 'string' ? b.content : (b.content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('')));
}

export const transientError = (): ModelCallError =>
  new ModelCallError('Overloaded', { status: 529, type: 'overloaded_error', transient: true });
