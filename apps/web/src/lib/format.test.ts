import { describe, expect, it } from 'vitest';
import { formatMs, formatNumber } from './format';

describe('formatNumber', () => {
  it('formats integers with digit grouping', () => {
    expect(formatNumber(1000)).toBe('1,000');
    expect(formatNumber(1234567)).toBe('1,234,567');
  });

  it('returns an em-dash for non-finite values', () => {
    expect(formatNumber(Infinity)).toBe('–');
    expect(formatNumber(NaN)).toBe('–');
  });

  it('leaves small integers unchanged', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(42)).toBe('42');
  });
});

describe('formatMs', () => {
  it('shows whole milliseconds for durations under 1 second', () => {
    expect(formatMs(0)).toBe('0 ms');
    expect(formatMs(850)).toBe('850 ms');
    expect(formatMs(999)).toBe('999 ms');
    // rounds half up
    expect(formatMs(500.5)).toBe('501 ms');
  });

  it('shows seconds with one decimal for durations of 1000 ms or more', () => {
    expect(formatMs(1000)).toBe('1.0 s');
    expect(formatMs(1500)).toBe('1.5 s');
    expect(formatMs(41778.4672)).toBe('41.8 s');
    expect(formatMs(60000)).toBe('60.0 s');
  });

  it('rounds to one decimal place in seconds mode', () => {
    expect(formatMs(1049)).toBe('1.0 s');
    expect(formatMs(1050)).toBe('1.1 s');
    expect(formatMs(9999)).toBe('10.0 s');
  });

  it('returns an em-dash for non-finite values', () => {
    expect(formatMs(Infinity)).toBe('–');
    expect(formatMs(NaN)).toBe('–');
  });
});
