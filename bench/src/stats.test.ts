import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { closestToMedian, median, spread } from './stats';

describe('median', () => {
  it('takes the middle value of an odd count', () => {
    expect(median([3])).toBe(3);
    expect(median([9, 1, 5])).toBe(5);
  });

  it('takes the mean of the two middle values of an even count, unrounded', () => {
    expect(median([1, 2])).toBe(1.5);
    expect(median([10, 1, 4, 7])).toBe(5.5);
  });

  it('does not change its input', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });

  it('refuses no values', () => {
    expect(() => median([])).toThrow(RangeError);
  });

  it('lies between the minimum and the maximum', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 10_000_000 }), { minLength: 1, maxLength: 20 }), (values) => {
        const s = spread(values);
        return s.min <= s.median && s.median <= s.max && s.n === values.length;
      }),
    );
  });
});

describe('spread', () => {
  it('reports median, min, max and count', () => {
    expect(spread([4, 8, 6])).toEqual({ median: 6, min: 4, max: 8, n: 3 });
  });

  it('refuses a value that is not finite', () => {
    expect(() => spread([1, Number.NaN])).toThrow(RangeError);
  });
});

describe('closestToMedian', () => {
  it('picks the run closest to the median, the first on a tie', () => {
    expect(closestToMedian([100, 300, 200])).toBe(2);
    expect(closestToMedian([10, 20])).toBe(0);
    expect(closestToMedian([5])).toBe(0);
  });
});
