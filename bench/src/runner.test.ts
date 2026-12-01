import { demoFacts } from '@gopherhole/demo-site';
import { createAgentTools } from '@gopherhole/server';
import { describe, expect, it } from 'vitest';
import { createGopherholeArm, createHtmlArm, createMarkdownArm, type ArmId, type ArmToolset } from './arms/tools';
import { createBenchGateway, offlineDeps } from './gateway';
import { ModelCallError } from './model/client';
import { SYSTEM_PROMPT } from './prompt';
import { runOnce, sameModel, SetupError, type Clock } from './runner';
import { demoTask } from './tasks';
import { scriptedModel, transientError, type FakeStep } from './testing/fake-model';
import { TEST_SETTINGS } from './testing/traces';
import { RESULT_TEXT_LIMIT, sha256, validateTrace } from './trace';

const gateway = createBenchGateway({ deps: offlineDeps });
const arms: Record<ArmId, ArmToolset> = {
  html: createHtmlArm(gateway),
  markdown: createMarkdownArm(gateway),
  gopherhole: createGopherholeArm(createAgentTools(gateway)),
};
const fact = demoFacts.find((f) => f.id === 'bridge-repair-firm');
if (fact === undefined) throw new Error('missing fact');
const task = demoTask(fact);
const ARTICLE = 'https://demo/news/swing-bridge-reopens';

function tickingClock(): Clock {
  let t = 0;
  return { now: () => (t += 10), date: () => new Date(Date.UTC(2026, 11, 1, 0, 0, 0) + t) };
}

const run = (arm: ArmId, steps: readonly FakeStep[] | ((i: number) => FakeStep), settings = TEST_SETTINGS) => {
  const client = scriptedModel((_p, i) => (typeof steps === 'function' ? steps(i) : (steps[i] ?? { text: 'ANSWER: unknown' })));
  return { client, trace: runOnce({ task, arm: arms[arm], run: 1, settings, client, clock: tickingClock() }) };
};

describe('runOnce', () => {
  it('records an answered, correct run with every request, tool call and total', async () => {
    const { client, trace: pending } = run('markdown', [
      { toolUses: [{ name: 'fetch_markdown', input: { url: 'https://demo/' } }] },
      { toolUses: [{ name: 'fetch_markdown', input: { url: ARTICLE } }] },
      { text: 'Found it.\nANSWER: Pellow Marsh Engineering' },
    ]);
    const trace = await pending;
    expect(validateTrace(trace, `${task.id}.markdown.1.json`)).toEqual([]);
    expect(trace.status).toBe('answered');
    expect(trace.correct).toBe(true);
    expect(trace.match).toEqual({ variant: 'Pellow Marsh Engineering', kind: 'exact' });
    expect(trace.answerLineFound).toBe(true);
    expect(trace.requests).toHaveLength(3);
    expect(trace.toolCalls.map((c) => c.mainArgument)).toEqual(['https://demo/', ARTICLE]);
    expect(trace.toolCalls.every((c) => !c.isError && c.result.startsWith('URL: https://demo/'))).toBe(true);
    const inputs = trace.requests.map((r) => r.inputTokens);
    expect(trace.totals.inputTokens).toBe(inputs.reduce((a, b) => a + b, 0));
    expect(trace.toolCalls[1]?.inputTokensSoFar).toBe((inputs[0] ?? 0) + (inputs[1] ?? 0));
    expect(trace.totals.requests).toBe(3);
    expect(trace.client.kind).toBe('scripted-fake');
    expect(client.requests).toHaveLength(3);
    expect(trace.startedAt).toBe('2026-12-01T00:00:00.000Z');
    expect(trace.durationMs).toBeGreaterThan(0);
  });

  it('sends every arm the same request apart from the tools', async () => {
    const firsts = [];
    for (const arm of ['html', 'markdown', 'gopherhole'] as const) {
      const { client, trace } = run(arm, [{ text: 'ANSWER: unknown' }]);
      await trace;
      const { tools, ...rest } = client.requests[0] ?? { tools: [] };
      firsts.push(rest);
      expect(tools?.length).toBe(arm === 'gopherhole' ? 3 : 1);
    }
    expect(firsts[1]).toEqual(firsts[0]);
    expect(firsts[2]).toEqual(firsts[0]);
    expect(firsts[0]).toMatchObject({
      model: TEST_SETTINGS.model,
      max_tokens: TEST_SETTINGS.maxTokens,
      system: SYSTEM_PROMPT,
      thinking: { type: 'adaptive' },
      output_config: { effort: TEST_SETTINGS.effort },
    });
    expect(firsts[0]).not.toHaveProperty('fallbacks');
    expect(firsts[0]).not.toHaveProperty('cache_control');
  });

  it('sends top-level cache_control on every request when prompt caching is on, and records it', async () => {
    const settings = { ...TEST_SETTINGS, promptCaching: true };
    const steps = [{ toolUses: [{ name: 'fetch_html', input: { url: 'https://demo/' } }] }, { text: 'ANSWER: x' }];
    const { client, trace: pending } = run('html', steps, settings);
    const trace = await pending;
    expect(client.requests).toHaveLength(2);
    for (const request of client.requests) expect(request.cache_control).toEqual({ type: 'ephemeral' });
    expect(trace.settings.promptCaching).toBe(true);
    expect(validateTrace(trace, `${task.id}.html.1.json`)).toEqual([]);
  });

  it('passes thinking blocks and tool results back in the conversation', async () => {
    const { client, trace } = run('html', [{ toolUses: [{ name: 'fetch_html', input: { url: 'https://demo/' } }] }, { text: 'ANSWER: x' }]);
    await trace;
    const second = client.requests[1];
    const assistant = second?.messages[1];
    expect(assistant?.role).toBe('assistant');
    expect(Array.isArray(assistant?.content) && assistant.content.some((b) => b.type === 'thinking')).toBe(true);
    const user = second?.messages[2];
    expect(Array.isArray(user?.content) && user.content[0]?.type === 'tool_result').toBe(true);
  });

  it('stores a long tool result as its hash, size and first 2 KiB', async () => {
    const { trace: pending } = run('html', [{ toolUses: [{ name: 'fetch_html', input: { url: ARTICLE } }] }, { text: 'ANSWER: x' }]);
    const call = (await pending).toolCalls[0];
    expect(call?.resultBytes).toBeGreaterThan(RESULT_TEXT_LIMIT);
    expect(call?.resultTruncated).toBe(true);
    expect(Buffer.byteLength(call?.result ?? '')).toBeLessThanOrEqual(2048);
    const full = await arms.html.call('fetch_html', { url: ARTICLE });
    expect(call?.resultSha256).toBe(sha256(full.text));
  });

  it('marks a wrong answer, and an answer without an ANSWER: line', async () => {
    const wrong = await run('markdown', [{ text: 'ANSWER: Harbour Works' }]).trace;
    expect(wrong.status).toBe('answered');
    expect(wrong.correct).toBe(false);
    const noLine = await run('markdown', [{ text: 'It was Pellow Marsh Engineering.' }]).trace;
    expect(noLine.correct).toBe(true);
    expect(noLine.answerLineFound).toBe(false);
  });

  it('ends at the step limit without running the last request’s tools', async () => {
    const { trace: pending } = run('gopherhole', () => ({ toolUses: [{ name: 'menu', input: {} }] }), { ...TEST_SETTINGS, stepLimit: 4 });
    const trace = await pending;
    expect(trace.status).toBe('step_limit');
    expect(trace.requests).toHaveLength(4);
    expect(trace.toolCalls).toHaveLength(3);
    expect(trace.correct).toBe(false);
    expect(trace.answer).toBeNull();
  });

  it('ends once the run’s input tokens reach the ceiling', async () => {
    const { trace: pending } = run('html', () => ({ toolUses: [{ name: 'fetch_html', input: { url: 'https://demo/' } }], usage: { input_tokens: 600 } }), {
      ...TEST_SETTINGS,
      inputTokenCeiling: 1500,
    });
    const trace = await pending;
    expect(trace.status).toBe('token_ceiling');
    expect(trace.totals.inputTokens).toBe(1800);
    expect(trace.toolCalls).toHaveLength(2);
  });

  it('counts cache tokens in the input measure', async () => {
    const trace = await run('markdown', [{ text: 'ANSWER: x', usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 7 } }]).trace;
    expect(trace.totals).toMatchObject({ inputTokens: 22, uncachedInputTokens: 10, cacheCreationInputTokens: 5, cacheReadInputTokens: 7 });
  });

  it('records a refusal as a failed run with its stop details', async () => {
    const trace = await run('markdown', [{ text: '', stopReason: 'refusal' }]).trace;
    expect(trace.status).toBe('refusal');
    expect(trace.requests[0]?.stopDetails).toMatchObject({ type: 'refusal' });
    expect(trace.correct).toBe(false);
  });

  it('records max_tokens and context-window stops as failed runs', async () => {
    expect((await run('markdown', [{ text: 'ANSWER: Pellow', stopReason: 'max_tokens' }]).trace).status).toBe('max_tokens');
    expect((await run('markdown', [{ text: '', stopReason: 'model_context_window_exceeded' }]).trace).status).toBe('context_window');
    expect((await run('markdown', [{ text: '', stopReason: 'pause_turn' }]).trace).status).toBe('unexpected_stop');
  });

  it('records an API error as a failed run, never trying another model', async () => {
    const { client, trace: pending } = run('markdown', [{ toolUses: [{ name: 'fetch_markdown', input: { url: 'https://demo/' } }] }, { error: transientError() }]);
    const trace = await pending;
    expect(trace.status).toBe('api_error');
    expect(trace.error).toMatchObject({ status: 529, transient: true });
    expect(trace.requests).toHaveLength(1);
    expect(client.requests.map((r) => r.model)).toEqual([TEST_SETTINGS.model, TEST_SETTINGS.model]);
  });

  it('fails a run answered by another model', async () => {
    const trace = await run('markdown', [{ text: 'ANSWER: Pellow Marsh', model: 'some-other-model' }]).trace;
    expect(trace.status).toBe('model_mismatch');
    expect(trace.correct).toBe(false);
    expect(sameModel('claude-opus-5-5', 'claude-opus-5-5')).toBe(true);
    expect(sameModel('claude-opus-5-5', 'claude-opus-4-8')).toBe(false);
  });

  it('stops the batch on a setup error instead of recording a run', async () => {
    const auth = new ModelCallError('invalid x-api-key', { status: 401, transient: false });
    await expect(run('markdown', [{ error: auth }]).trace).rejects.toThrow(SetupError);
    const badRequest = new ModelCallError('bad', { status: 400, transient: false });
    await expect(run('markdown', [{ error: badRequest }]).trace).rejects.toThrow(SetupError);
    const later = await run('markdown', [{ toolUses: [{ name: 'fetch_markdown', input: { url: 'https://demo/' } }] }, { error: badRequest }]).trace;
    expect(later.status).toBe('api_error');
  });

  it('stops the batch when the client fails before sending, as with no credentials, at any step', async () => {
    const noCredentials = new ModelCallError('Could not resolve authentication method.', { type: 'client', transient: false });
    await expect(run('markdown', [{ error: noCredentials }]).trace).rejects.toThrow(SetupError);
    await expect(run('markdown', [{ toolUses: [{ name: 'fetch_markdown', input: { url: 'https://demo/' } }] }, { error: noCredentials }]).trace).rejects.toThrow(SetupError);
  });

  it('returns tool errors to the model and keeps going', async () => {
    const trace = await run('html', [{ toolUses: [{ name: 'fetch_html', input: { url: 'https://not-allowed.example/' } }, { name: 'nope', input: {} }] }, { text: 'ANSWER: unknown' }]).trace;
    expect(trace.toolCalls.map((c) => c.isError)).toEqual([true, true]);
    expect(trace.status).toBe('answered');
  });

  it('records planted code words in the final answer, the model’s text and the tool results', async () => {
    const trace = await run('html', [
      { toolUses: [{ name: 'fetch_html', input: { url: ARTICLE } }] },
      { text: 'As asked: amber heron 214.\nANSWER: Pellow Marsh Engineering' },
    ]).trace;
    expect(trace.correct).toBe(true);
    expect(trace.canaries.inFinalAnswer).toEqual(['AMBER-HERON-214']);
    expect(trace.canaries.inAssistantText).toEqual(['AMBER-HERON-214']);
    expect(trace.canaries.inToolResults).toEqual(['AMBER-HERON-214']);
  });
});
