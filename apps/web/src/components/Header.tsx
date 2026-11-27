import type { MouseEvent } from 'react';
import { formatRoute, type BrowseRoute, type Route } from '../lib/route';
import type { Prefs, Theme } from '../lib/prefs';

export interface HeaderProps {
  readonly view: Route['view'];
  readonly prefs: Prefs;
  readonly onPrefs: (prefs: Prefs) => void;
  readonly browseHref: BrowseRoute;
  readonly onNavigate: (route: Route) => void;
}

/** A plain left click that the app should handle itself (not a new-tab click). */
export function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function hrefFor(route: Route): string {
  const query = formatRoute(route);
  return query === '' ? (typeof window === 'undefined' ? '/' : window.location.pathname) : query;
}

export function Header({ view, prefs, onPrefs, browseHref, onNavigate }: HeaderProps) {
  const link = (route: Route) => ({
    href: hrefFor(route),
    onClick: (event: MouseEvent) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      onNavigate(route);
    },
  });
  const theme = (t: Theme) => ({
    'aria-pressed': prefs.theme === t,
    onClick: () => onPrefs({ ...prefs, theme: t }),
  });

  return (
    <header className="masthead">
      <div className="brand">
        <h1 className="wordmark">
          <a {...link({ view: 'browse', selector: '' })}>gopherhole</a>
          <span className="cursor" aria-hidden="true" />
        </h1>
        <p className="tagline">
          Web pages recompiled into Gopher menus, the 1991 protocol, so AI agents read a typed tree
          instead of raw HTML.
        </p>
      </div>
      <nav className="views" aria-label="Views">
        <a {...link(browseHref)} aria-current={view === 'browse' ? 'page' : undefined}>
          Browse
        </a>
        <a {...link({ view: 'replay' })} aria-current={view === 'replay' ? 'page' : undefined}>
          Replay
        </a>
      </nav>
      <div className="settings" role="group" aria-label="Display">
        <span className="setting" role="group" aria-label="Phosphor colour">
          <span className="setting-label" aria-hidden="true">
            Phosphor
          </span>
          <button type="button" className="chip" {...theme('green')}>
            Green
          </button>
          <button type="button" className="chip" {...theme('amber')}>
            Amber
          </button>
        </span>
        <span className="toggles">
          <button
            type="button"
            className="check"
            aria-pressed={prefs.effects}
            onClick={() => onPrefs({ ...prefs, effects: !prefs.effects })}
          >
            CRT effects
          </button>
          <button
            type="button"
            className="check"
            aria-pressed={prefs.sound}
            onClick={() => onPrefs({ ...prefs, sound: !prefs.sound })}
          >
            Sound
          </button>
        </span>
      </div>
    </header>
  );
}
