/**
 * DEVELOPMENT ONLY. Invented replay data for working on the replay view.
 * It is NOT a benchmark result. It is reachable only through the dev mock
 * (`npm run dev:mock`, then open `/?view=replay&mock-replay=sample`) and in tests,
 * and the view labels it "Sample data" whenever it is shown.
 */
import type { ReplayArm, ReplayData, ReplayStep } from '@gopherhole/server/api-types';

function arm(
  traceFile: string,
  steps: readonly [tool: string, input: string, atMs: number, inSoFar: number, outSoFar: number][],
  final: { inputTokens: number; outputTokens: number; durationMs: number; answer: string; correct: boolean },
  spread: { runs: number; correctRuns: number; minIn: number; maxIn: number },
): ReplayArm {
  const replaySteps: ReplayStep[] = steps.map(([tool, input, atMs, inputTokensSoFar, outputTokensSoFar]) => ({
    tool,
    input,
    atMs,
    inputTokensSoFar,
    outputTokensSoFar,
  }));
  const median = {
    inputTokens: final.inputTokens,
    outputTokens: final.outputTokens,
    toolCalls: steps.length,
    durationMs: final.durationMs,
  };
  return {
    runs: spread.runs,
    correctRuns: spread.correctRuns,
    median,
    min: { ...median, inputTokens: spread.minIn, toolCalls: Math.max(1, steps.length - 1) },
    max: { ...median, inputTokens: spread.maxIn, toolCalls: steps.length + 1 },
    representative: { ...median, traceFile, steps: replaySteps, answer: final.answer, correct: final.correct },
  };
}

export const SAMPLE_REPLAY: ReplayData = {
  generatedAt: '2026-11-28T00:00:00Z',
  ranAt: '2026-11-27T22:15:00Z',
  model: 'sample-model (invented, not a real run)',
  runsPerArm: 3,
  runsPerArmDetail: { html: 1, markdown: 3, gopherhole: 3 },
  tasks: [
    {
      id: 'demo-ferry',
      question: 'On Demo Daily, in which year did the night ferry last run before it returned?',
      startUrl: 'demo',
      arms: {
        html: arm(
          'bench/results/sample/demo-ferry.html.1.json',
          [
            ['fetch_html', 'demo', 2_100, 104_310, 120],
            ['fetch_html', 'demo/news/night-ferry', 5_900, 201_844, 260],
          ],
          { inputTokens: 202_301, outputTokens: 318, durationMs: 7_420, answer: '2016', correct: true },
          { runs: 3, correctRuns: 3, minIn: 198_002, maxIn: 207_919 },
        ),
        markdown: arm(
          'bench/results/sample/demo-ferry.markdown.1.json',
          [
            ['fetch_markdown', 'demo', 1_800, 9_870, 110],
            ['fetch_markdown', 'demo/news/night-ferry', 4_100, 16_402, 240],
          ],
          { inputTokens: 16_811, outputTokens: 301, durationMs: 5_230, answer: '2016', correct: true },
          { runs: 3, correctRuns: 2, minIn: 15_990, maxIn: 24_300 },
        ),
        gopherhole: arm(
          'bench/results/sample/demo-ferry.gopherhole.1.json',
          [
            ['menu', 'demo', 1_200, 1_904, 96],
            ['read', 'demo#n1', 2_900, 3_118, 188],
          ],
          { inputTokens: 3_412, outputTokens: 262, durationMs: 3_960, answer: '2016', correct: true },
          { runs: 3, correctRuns: 3, minIn: 3_201, maxIn: 4_877 },
        ),
      },
    },
    {
      id: 'wiki-rfc',
      question: 'Which RFC specifies the Gopher protocol, and in which month and year was it published?',
      startUrl: 'https://en.wikipedia.org/wiki/Gopher_(protocol)',
      arms: {
        html: arm(
          'bench/results/sample/wiki-rfc.html.1.json',
          [
            ['fetch_html', 'en.wikipedia.org/wiki/Gopher_(protocol)', 2_600, 97_950, 140],
            ['fetch_html', 'www.rfc-editor.org/rfc/rfc1436', 6_700, 117_120, 300],
          ],
          { inputTokens: 117_588, outputTokens: 352, durationMs: 8_810, answer: 'RFC 1436, March 1993', correct: true },
          { runs: 3, correctRuns: 2, minIn: 99_480, maxIn: 121_007 },
        ),
        markdown: arm(
          'bench/results/sample/wiki-rfc.markdown.1.json',
          [
            ['fetch_markdown', 'en.wikipedia.org/wiki/Gopher_(protocol)', 2_200, 14_300, 130],
            ['fetch_markdown', 'www.rfc-editor.org/rfc/rfc1436', 5_100, 29_640, 270],
          ],
          { inputTokens: 30_012, outputTokens: 330, durationMs: 6_480, answer: 'RFC 1436, March 1993', correct: true },
          { runs: 3, correctRuns: 3, minIn: 28_870, maxIn: 31_455 },
        ),
        gopherhole: arm(
          'bench/results/sample/wiki-rfc.gopherhole.1.json',
          [
            ['menu', 'en.wikipedia.org/wiki/Gopher_(protocol)', 1_300, 2_010, 90],
            ['menu', 'www.rfc-editor.org/rfc/rfc1436', 2_800, 3_390, 170],
            ['read', 'www.rfc-editor.org/rfc/rfc1436#status', 4_200, 4_105, 240],
          ],
          { inputTokens: 4_498, outputTokens: 305, durationMs: 5_120, answer: 'RFC 1436, published in 1993', correct: false },
          { runs: 3, correctRuns: 2, minIn: 4_120, maxIn: 6_930 },
        ),
      },
    },
  ],
};
