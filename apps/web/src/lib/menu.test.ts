import { describe, expect, it } from 'vitest';
import type { MenuItem } from '@gopherhole/core';
import {
  classifyItem,
  externalUrl,
  firstSelectable,
  indexForNumber,
  itemNumbers,
  lastSelectable,
  moveSelection,
  nextSearchItem,
  pushDigit,
} from './menu';

const item = (type: string, display: string, selector = display): MenuItem => ({
  type,
  display,
  selector,
  host: 'localhost',
  port: 70,
});

const MENU: MenuItem[] = [
  item('i', 'Heading', 'fake'),
  item('1', 'Section'),
  item('0', 'Document'),
  item('i', '', 'fake'),
  item('7', 'Search', 'demo#?q'),
  item('3', 'Upstream failed', ''),
  item('h', 'Elsewhere', 'URL:https://example.org/a?b=1'),
  item('h', 'Bad scheme', 'URL:javascript:alert(1)'),
  item('9', 'Binary'),
];

describe('classifyItem', () => {
  it('tags every type we emit, as text', () => {
    expect(MENU.map((i) => classifyItem(i).tag)).toEqual(['', 'DIR', 'TXT', '', 'FIND', 'ERR', 'OUT', 'OUT', '(9)']);
  });

  it('makes errors, info lines, unknown types and non-http links unselectable', () => {
    expect(MENU.map((i) => classifyItem(i).selectable)).toEqual([
      false,
      true,
      true,
      false,
      true,
      false,
      true,
      false,
      false,
    ]);
  });

  it('only accepts http(s) URLs from h items', () => {
    expect(externalUrl(MENU[6] as MenuItem)).toBe('https://example.org/a?b=1');
    expect(externalUrl(MENU[7] as MenuItem)).toBeNull();
    expect(externalUrl(item('1', 'x', 'URL:https://example.org/'))).toBeNull();
  });
});

describe('selection', () => {
  it('numbers selectable items only', () => {
    expect(itemNumbers(MENU)).toEqual([null, 1, 2, null, 3, null, 4, null, null]);
  });

  it('steps over lines that cannot be selected and stops at the ends', () => {
    expect(firstSelectable(MENU)).toBe(1);
    expect(lastSelectable(MENU)).toBe(6);
    expect(moveSelection(MENU, 1, 1)).toBe(2);
    expect(moveSelection(MENU, 2, 1)).toBe(4);
    expect(moveSelection(MENU, 6, 1)).toBe(6);
    expect(moveSelection(MENU, 1, -1)).toBe(1);
    expect(moveSelection(MENU, 1, 10)).toBe(6);
    expect(moveSelection(MENU, null, 1)).toBe(1);
    expect(moveSelection(MENU, null, -1)).toBe(6);
    expect(moveSelection([item('i', 'only info')], null, 1)).toBeNull();
  });

  it('finds items by their shown number', () => {
    expect(indexForNumber(MENU, 3)).toBe(4);
    expect(indexForNumber(MENU, 5)).toBeNull();
    expect(indexForNumber(MENU, 0)).toBeNull();
  });

  it('cycles through search items', () => {
    const two = [...MENU, item('7', 'Second search', 'x#?q')];
    expect(nextSearchItem(two, null)).toBe(4);
    expect(nextSearchItem(two, 4)).toBe(9);
    expect(nextSearchItem(two, 9)).toBe(4);
    expect(nextSearchItem([item('1', 'x')], null)).toBeNull();
  });
});

describe('pushDigit', () => {
  it('builds multi-digit numbers within the timeout', () => {
    const first = pushDigit(null, '1', 0, 15);
    expect(first.number).toBe(1);
    const second = pushDigit(first.buffer, '2', 500, 15);
    expect(second).toEqual({ buffer: { digits: '12', at: 500 }, number: 12 });
  });

  it('starts over after the timeout', () => {
    const first = pushDigit(null, '1', 0, 15);
    expect(pushDigit(first.buffer, '2', 2000, 15).number).toBe(2);
  });

  it('starts over when the longer number names no item', () => {
    const first = pushDigit(null, '3', 0, 15);
    expect(pushDigit(first.buffer, '4', 100, 15)).toEqual({ buffer: { digits: '4', at: 100 }, number: 4 });
  });

  it('reports numbers that name no item', () => {
    expect(pushDigit(null, '0', 0, 5).number).toBeNull();
    expect(pushDigit(null, '9', 0, 5).number).toBeNull();
  });
});
