/**
 * ui-style.md: "Text contrast of at least 4.5 to 1 against the background,
 * measured with effects on." The CRT effects are layered behind the text, so the
 * worst case is the brightest background they can produce: a lit scanline row,
 * under the glass glow, with the flicker layer and the roll bar both at full
 * strength. Every text colour must clear 4.5:1 against that, in both themes.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseColor } from '../lib/contrast';

const css = readFileSync(new URL('./app.css', import.meta.url), 'utf8');

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`No block for ${selector}`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const match of body.matchAll(/--([a-z-]+):\s*([^;]+);/g)) {
    if (match[1] !== undefined && match[2] !== undefined) out[match[1]] = match[2].trim();
  }
  return out;
}

const THEMES = {
  green: tokens(":root[data-theme='green']"),
  amber: tokens(":root[data-theme='amber']"),
};

for (const [name, t] of Object.entries(THEMES)) {
  const get = (key: string) => {
    const value = t[key];
    if (value === undefined) throw new Error(`${name} theme lacks --${key}`);
    return parseColor(value);
  };

  describe(`${name} theme contrast with effects on`, () => {
    const bg = get('bg');
    // Lit scanline row, then glass glow, flicker and roll bar at full strength.
    const brightest = over(get('flicker'), over(get('flicker'), over(get('glass'), get('bg-scan'))));

    for (const text of ['bright', 'normal', 'dim'] as const) {
      it(`--${text} text is at least 4.5:1`, () => {
        expect(contrast(get(text), brightest)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(get(text), bg)).toBeGreaterThanOrEqual(4.5);
      });
    }

    it('reverse video (dark text on --normal and --bright) is at least 4.5:1', () => {
      expect(contrast(bg, get('normal'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(bg, get('bright'))).toBeGreaterThanOrEqual(4.5);
    });
  });
}

describe('contrast arithmetic', () => {
  it('matches known WCAG values', () => {
    expect(contrast(parseColor('#000'), parseColor('#fff'))).toBeCloseTo(21, 5);
    expect(contrast(parseColor('#777777'), parseColor('#ffffff'))).toBeCloseTo(4.48, 2);
    expect(parseColor('rgb(10 20 30 / 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
  });
});
