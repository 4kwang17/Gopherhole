/**
 * Display preferences, remembered per browser. Storage can be missing or throw
 * (private windows, blocked site data), so every access is guarded and the
 * defaults always work.
 */

export type Theme = 'green' | 'amber';

export interface Prefs {
  readonly theme: Theme;
  /** Scanlines, glow and flicker. Flicker and animation also stop under prefers-reduced-motion. */
  readonly effects: boolean;
  /** Off by default. */
  readonly sound: boolean;
}

export const DEFAULT_PREFS: Prefs = { theme: 'green', effects: true, sound: false };

/** Also read by the inline script in index.html, which applies the theme before first paint. */
export const PREFS_KEY = 'gopherhole.prefs';

export function parsePrefs(text: string | null): Prefs {
  if (text === null) return DEFAULT_PREFS;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null) return DEFAULT_PREFS;
    const v = value as Record<string, unknown>;
    return {
      theme: v.theme === 'amber' ? 'amber' : 'green',
      effects: typeof v.effects === 'boolean' ? v.effects : DEFAULT_PREFS.effects,
      sound: typeof v.sound === 'boolean' ? v.sound : DEFAULT_PREFS.sound,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function loadPrefs(): Prefs {
  try {
    return parsePrefs(window.localStorage.getItem(PREFS_KEY));
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Not remembered; the setting still applies to this visit.
  }
}

export function applyPrefs(prefs: Prefs, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = prefs.theme;
  root.dataset.effects = prefs.effects ? 'on' : 'off';
}
