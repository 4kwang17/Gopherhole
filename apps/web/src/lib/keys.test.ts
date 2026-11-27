// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { commandForKey, keyTarget } from './keys';

const key = (k: string, extra: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
  key: k,
  ...extra,
});

describe('browse keys', () => {
  it('maps the keys in ui-style.md', () => {
    expect(commandForKey(key('ArrowDown'), 'browse', 'other')).toEqual({ type: 'move', delta: 1 });
    expect(commandForKey(key('ArrowUp'), 'browse', 'item')).toEqual({ type: 'move', delta: -1 });
    expect(commandForKey(key('7'), 'browse', 'other')).toEqual({ type: 'digit', digit: '7' });
    expect(commandForKey(key('Enter'), 'browse', 'other')).toEqual({ type: 'open' });
    expect(commandForKey(key('Backspace'), 'browse', 'item')).toEqual({ type: 'back' });
    expect(commandForKey(key('/'), 'browse', 'other')).toEqual({ type: 'search' });
  });

  it('leaves Enter on links and buttons to the browser', () => {
    expect(commandForKey(key('Enter'), 'browse', 'item')).toBeNull();
    expect(commandForKey(key('Enter'), 'browse', 'control')).toBeNull();
    expect(commandForKey(key('ArrowRight'), 'browse', 'control')).toBeNull();
  });

  it('leaves typing in fields alone, except Escape', () => {
    for (const k of ['a', '/', '1', 'Backspace', 'Enter', 'ArrowLeft']) {
      expect(commandForKey(key(k), 'browse', 'field')).toBeNull();
    }
    expect(commandForKey(key('Escape'), 'browse', 'field')).toEqual({ type: 'escape' });
  });

  it('leaves browser shortcuts alone', () => {
    expect(commandForKey(key('ArrowLeft', { altKey: true }), 'browse', 'other')).toBeNull();
    expect(commandForKey(key('r', { metaKey: true }), 'browse', 'other')).toBeNull();
    expect(commandForKey(key('1', { ctrlKey: true }), 'browse', 'other')).toBeNull();
  });
});

describe('replay keys', () => {
  it('plays, steps and jumps', () => {
    expect(commandForKey(key(' '), 'replay', 'other')).toEqual({ type: 'play' });
    expect(commandForKey(key('ArrowRight'), 'replay', 'control')).toEqual({ type: 'step', delta: 1 });
    expect(commandForKey(key('Home'), 'replay', 'other')).toEqual({ type: 'start' });
    expect(commandForKey(key('End'), 'replay', 'other')).toEqual({ type: 'end' });
  });

  it('lets Space press a focused button', () => {
    expect(commandForKey(key(' '), 'replay', 'control')).toBeNull();
  });
});

describe('keyTarget', () => {
  it('classifies focus targets', () => {
    document.body.innerHTML = `
      <input id="f" />
      <a id="i" href="?s=x" data-menu-item><span id="inner">x</span></a>
      <button id="c">c</button>
      <p id="o">text</p>`;
    expect(keyTarget(document.getElementById('f'))).toBe('field');
    expect(keyTarget(document.getElementById('inner'))).toBe('item');
    expect(keyTarget(document.getElementById('c'))).toBe('control');
    expect(keyTarget(document.getElementById('o'))).toBe('other');
    expect(keyTarget(null)).toBe('other');
  });
});
