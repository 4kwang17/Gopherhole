import { describe, expect, it } from 'vitest';
import type { InspectView } from '@gopherhole/server/api-types';
import { formatBytes, formatMs, formatNumber, formatUtc } from './format';
import { gaugeParts, menuShare, percent, rawTotal } from './gauge';

const view = (parts: InspectView['parts'], rawTokens: number, menuTokens: number): InspectView => ({
  selector: 'demo',
  url: '/demo/',
  title: 'Demo',
  raw: { bytes: rawTokens * 4, tokens: rawTokens },
  parts,
  menu: { bytes: menuTokens * 4, tokens: menuTokens },
});

describe('gauge', () => {
  it('splits the bar in the order and with the labels of ui-style.md', () => {
    const parts = gaugeParts(view({ code: 600, boilerplate: 300, content: 100 }, 1000, 20));
    expect(parts.map((p) => [p.label, p.tokens, p.share])).toEqual([
      ['Scripts, styles and trackers', 600, 0.6],
      ['Navigation and boilerplate', 300, 0.3],
      ['Content', 100, 0.1],
    ]);
  });

  it('draws the menu on the same scale as the raw page', () => {
    expect(menuShare(view({ code: 600, boilerplate: 300, content: 100 }, 1000, 20))).toBe(0.02);
  });

  it('copes with an empty page and with parts that exceed the raw total', () => {
    expect(gaugeParts(view({ code: 0, boilerplate: 0, content: 0 }, 0, 0)).every((p) => p.share === 0)).toBe(true);
    expect(menuShare(view({ code: 0, boilerplate: 0, content: 0 }, 0, 5))).toBe(1);
    expect(rawTotal(view({ code: 10, boilerplate: 10, content: 10 }, 20, 1))).toBe(30);
  });

  it('writes CSS percentages without rounding', () => {
    expect(percent(0.123456)).toBe('12.3456%');
  });
});

describe('format', () => {
  it('groups digits and never rounds integers', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(2410.5)).toBe('2,410.5');
    expect(formatBytes(1)).toBe('1 byte');
    expect(formatBytes(626)).toBe('626 bytes');
    expect(formatMs(850)).toBe('850 ms');
    expect(formatMs(7420)).toBe('7.4 s');
  });

  it('writes dates in UTC', () => {
    expect(formatUtc('2026-12-01T09:30:00+11:00')).toBe('2026-11-30 22:30 UTC');
    expect(formatUtc('not a date')).toBe('not a date');
  });
});
