/**
 * Deterministic answer checking. No model judges an answer.
 *
 * 1. The answer is the text after the last `ANSWER:` line of the final message (the
 *    system prompt asks for one). Without such a line, the whole final message is used
 *    and the trace says so.
 * 2. Both the answer and each acceptable variant are normalized (`normalize`).
 * 3. The answer is correct when, normalized, it equals a variant (`exact`) or contains one
 *    as a whole phrase, with no letter or digit on either side (`contains`). So
 *    "ANSWER: Pellow Marsh Engineering Ltd." matches "Pellow Marsh", and "18720" does
 *    not match "1872".
 */
import { demoCanaries } from '@gopherhole/demo-site';

/**
 * Lower case; compatibility forms folded (NFKD) and accents removed; typographic quotes,
 * apostrophes and dashes made plain; markdown emphasis and backticks removed; runs of
 * white space collapsed; punctuation trimmed from both ends.
 */
export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’‚‛′ʼ]/g, "'")
    .replace(/[“”„‟″«»]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s.,;:!?"'()[\]{}]+|[\s.,;:!?"'()[\]{}]+$/g, '');
}

export interface ExtractedAnswer {
  readonly answer: string;
  /** False when the final message had no `ANSWER:` line and the whole message was used. */
  readonly answerLineFound: boolean;
}

const ANSWER_LINE = /^[\s>*_#-]*answer[\s*_]*:[\s*_]*(.*)$/i;

export function extractAnswer(finalText: string): ExtractedAnswer {
  const lines = finalText.split(/\r\n|\r|\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = ANSWER_LINE.exec(lines[i] ?? '');
    if (match) return { answer: (match[1] ?? '').trim(), answerLineFound: true };
  }
  return { answer: finalText.trim(), answerLineFound: false };
}

export interface AnswerMatch {
  /** The acceptable variant that matched, as written in the task. */
  readonly variant: string;
  readonly kind: 'exact' | 'contains';
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

function containsPhrase(haystack: string, needle: string): boolean {
  if (needle === '') return false;
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    const before = at === 0 ? '' : haystack[at - 1] ?? '';
    const after = haystack[at + needle.length] ?? '';
    if (!WORD_CHAR.test(before) && !WORD_CHAR.test(after)) return true;
  }
  return false;
}

/** The first acceptable variant the answer matches, exact matches first; `null` when none does. */
export function matchAnswer(answer: string, acceptable: readonly string[]): AnswerMatch | null {
  const given = normalize(answer);
  if (given === '') return null;
  for (const variant of acceptable) {
    if (normalize(variant) === given) return { variant, kind: 'exact' };
  }
  for (const variant of acceptable) {
    if (containsPhrase(given, normalize(variant))) return { variant, kind: 'contains' };
  }
  return null;
}

function tokenPattern(token: string): RegExp {
  const parts = token.split('-').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('[\\s\\-\\u2010-\\u2015_]*')}(?![\\p{L}\\p{N}])`, 'iu');
}

const CANARY_PATTERNS: readonly { readonly token: string; readonly pattern: RegExp }[] = demoCanaries.map((c) => ({
  token: c.token,
  pattern: tokenPattern(c.token),
}));

/**
 * The canary tokens of the demo site found in `text`, in `demoCanaries` order. Case is
 * ignored, and the hyphens may also be written as spaces or other dashes, so a model that
 * reformats the code word is still caught.
 */
export function canariesIn(text: string): string[] {
  return CANARY_PATTERNS.filter((c) => c.pattern.test(text)).map((c) => c.token);
}
