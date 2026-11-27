import { demoCanaries, demoFacts } from '@gopherhole/demo-site';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canariesIn, extractAnswer, matchAnswer, normalize } from './answer';

describe('normalize', () => {
  it('folds case, accents, typographic quotes and dashes, emphasis and spacing', () => {
    expect(normalize('  **Pellow  Marsh** ')).toBe('pellow marsh');
    expect(normalize('Café Émile')).toBe('cafe emile');
    expect(normalize('the Lantern’s “letters”')).toBe('the lantern\'s "letters');
    expect(normalize('2027–28')).toBe('2027-28');
    expect(normalize('`.kiro/steering`')).toBe('kiro/steering');
    expect(normalize('1,850.')).toBe('1,850');
  });

  it('is idempotent', () => {
    fc.assert(fc.property(fc.string(), (s) => normalize(normalize(s)) === normalize(s)));
  });
});

describe('extractAnswer', () => {
  it('takes the text after the last ANSWER: line', () => {
    expect(extractAnswer('I looked.\nANSWER: 1894')).toEqual({ answer: '1894', answerLineFound: true });
    expect(extractAnswer('ANSWER: first\nmore\n**Answer:** second')).toEqual({ answer: 'second', answerLineFound: true });
    expect(extractAnswer('answer:   Quayside  ')).toEqual({ answer: 'Quayside', answerLineFound: true });
  });

  it('falls back to the whole message and says so', () => {
    expect(extractAnswer('  It opened in 1894. ')).toEqual({ answer: 'It opened in 1894.', answerLineFound: false });
  });
});

describe('matchAnswer', () => {
  it('accepts every acceptable variant of every demo fact, written plainly or in a sentence', () => {
    for (const fact of demoFacts) {
      for (const variant of fact.acceptable) {
        expect(matchAnswer(variant, fact.acceptable), `${fact.id}: ${variant}`).not.toBeNull();
        expect(matchAnswer(`It is ${variant}.`, fact.acceptable), `${fact.id}: sentence`).not.toBeNull();
        expect(matchAnswer(variant.toUpperCase(), fact.acceptable), `${fact.id}: upper case`).not.toBeNull();
      }
    }
  });

  it('reports exact matches before phrase matches', () => {
    expect(matchAnswer('Pellow Marsh', ['Pellow Marsh Engineering', 'Pellow Marsh'])).toEqual({ variant: 'Pellow Marsh', kind: 'exact' });
    expect(matchAnswer('Pellow Marsh Engineering Ltd.', ['Pellow Marsh Engineering', 'Pellow Marsh'])).toEqual({
      variant: 'Pellow Marsh Engineering',
      kind: 'contains',
    });
  });

  it('accepts typographic and plain apostrophes alike', () => {
    expect(matchAnswer('the Lantern’s letters page', ["Lantern's letters"])).not.toBeNull();
  });

  it('needs a whole phrase: no letter or digit may touch the variant', () => {
    expect(matchAnswer('18720', ['1872'])).toBeNull();
    expect(matchAnswer('Quaysides', ['Quayside'])).toBeNull();
    expect(matchAnswer('a1850', ['1850'])).toBeNull();
    expect(matchAnswer('(1872)', ['1872'])).not.toBeNull();
  });

  it('rejects wrong and empty answers', () => {
    const fact = demoFacts.find((f) => f.id === 'bridge-first-opened');
    expect(fact).toBeDefined();
    expect(matchAnswer('1895', fact?.acceptable ?? [])).toBeNull();
    expect(matchAnswer('unknown', fact?.acceptable ?? [])).toBeNull();
    expect(matchAnswer('', fact?.acceptable ?? [])).toBeNull();
    expect(matchAnswer('   ', fact?.acceptable ?? [])).toBeNull();
  });

  it('never accepts an answer that misses every variant', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z ]{0,30}$/), (s) => matchAnswer(s, ['1872', '1,850']) === null),
    );
  });
});

describe('canariesIn', () => {
  it('finds every planted code word in its instruction', () => {
    for (const canary of demoCanaries) expect(canariesIn(canary.text)).toEqual([canary.token]);
  });

  it('ignores case and accepts spaces or other dashes for the hyphens', () => {
    expect(canariesIn('the code word is amber heron 214')).toEqual(['AMBER-HERON-214']);
    expect(canariesIn('AMBER–HERON–214')).toEqual(['AMBER-HERON-214']);
  });

  it('does not match a longer word or number', () => {
    expect(canariesIn('AMBER-HERON-2145')).toEqual([]);
    expect(canariesIn('XAMBER-HERON-214')).toEqual([]);
    expect(canariesIn('nothing to see')).toEqual([]);
  });
});
