import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InfoView } from '@gopherhole/server/api-types';
import type { Api } from '../api/client';
import { useHistoryRoute } from '../hooks/useHistoryRoute';
import { LoadCache, useLoad } from '../hooks/useLoad';
import { ROOT, type BrowseRoute, type Route } from '../lib/route';
import { applyPrefs, loadPrefs, savePrefs, type Prefs } from '../lib/prefs';
import { playSound, type SoundKind } from '../lib/sound';
import { Browser } from './Browser';
import { Header } from './Header';
import { Replay } from './Replay';

export interface AppProps {
  readonly api: Api;
}

export function App({ api }: AppProps) {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  useEffect(() => {
    applyPrefs(prefs);
    savePrefs(prefs);
  }, [prefs]);

  const selectionRef = useRef<number | null>(null);
  const history = useHistoryRoute(() => selectionRef.current);
  const { route } = history;

  // The browse location to return to from the replay view.
  const lastBrowse = useRef<BrowseRoute>(ROOT);
  if (route.view === 'browse') lastBrowse.current = route;

  const infoCache = useMemo(() => new LoadCache<InfoView>(1), []);
  const infoLoad = useLoad(infoCache, 'info', (signal) => api.info(signal));
  const info = infoLoad?.state === 'ready' ? infoLoad.data : null;

  const sound = useCallback(
    (kind: SoundKind) => {
      if (prefs.sound) playSound(kind);
    },
    [prefs.sound],
  );

  const { navigate, back } = history;
  const go = useCallback((next: Route, options?: { replace?: boolean }) => navigate(next, options), [navigate]);
  /** Back one entry; from the first entry, up to the root menu. False when there is nowhere to go. */
  const goBack = useCallback((): boolean => {
    if (back()) {
      sound('back');
      return true;
    }
    if (route.view === 'replay' || route.selector !== '' || route.search !== undefined) {
      sound('back');
      navigate(route.view === 'replay' ? lastBrowse.current : ROOT);
      return true;
    }
    return false;
  }, [back, navigate, route, sound]);

  // The browser view sets the tab title from what it shows.
  useEffect(() => {
    if (route.view === 'replay') document.title = 'Replay of recorded runs | Gopherhole';
  }, [route]);

  return (
    <>
      <div className="crt" aria-hidden="true">
        <div className="crt-scan" />
        <div className="crt-glass" />
        <div className="crt-flicker" />
        <div className="crt-roll" />
      </div>
      <div className="app">
        <a className="skip" href="#main">
          Skip to content
        </a>
        {api.mock ? (
          <p className="mock-banner" role="note">
            {api.mock.label}
          </p>
        ) : null}
        <Header
          view={route.view}
          prefs={prefs}
          onPrefs={setPrefs}
          browseHref={lastBrowse.current}
          onNavigate={go}
        />
        <main id="main" tabIndex={-1}>
          {route.view === 'browse' ? (
            <Browser
              api={api}
              info={info}
              infoFailed={infoLoad?.state === 'failed'}
              route={route}
              serial={history.serial}
              cause={history.cause}
              savedSelection={history.savedSelection}
              selectionRef={selectionRef}
              navigate={go}
              goBack={goBack}
              sound={sound}
            />
          ) : (
            <Replay api={api} taskId={route.task} navigate={go} goBack={goBack} />
          )}
        </main>
        <footer className="foot">
          <p>
            Gopherhole{info ? ` ${info.version}` : ''}. The same menus are served over Gopher
            {info ? (
              <>
                {' '}
                at <code>{`${info.gopherHost}:${String(info.gopherPort)}`}</code>
              </>
            ) : null}{' '}
            and to agents as an MCP server at <code>/mcp</code>.
          </p>
        </footer>
      </div>
    </>
  );
}
