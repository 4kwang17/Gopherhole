import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { MenuItem } from '@gopherhole/core';
import type { InfoView, ResolveView } from '@gopherhole/server/api-types';
import type { Api } from '../api/client';
import type { RouteState } from '../hooks/useHistoryRoute';
import { LoadCache, useLoad } from '../hooks/useLoad';
import { formatBytes, formatNumber, plural } from '../lib/format';
import { commandForKey, keyTarget, type Command } from '../lib/keys';
import {
  classifyItem,
  externalUrl,
  firstSelectable,
  indexForNumber,
  isSelectable,
  lastSelectable,
  moveSelection,
  nextSearchItem,
  pushDigit,
  selectableIndexes,
  type DigitBuffer,
} from '../lib/menu';
import { ROOT, requestKey, type BrowseRoute, type Route } from '../lib/route';
import type { SoundKind } from '../lib/sound';
import { Gauge } from './Gauge';
import { KeyHelp } from './KeyHelp';
import { LocationPanel } from './LocationPanel';
import { MenuScreen } from './MenuScreen';
import { TextScreen, WireScreen } from './TextScreen';
import { localHosts } from '../lib/source';

export interface BrowserProps {
  readonly api: Api;
  readonly info: InfoView | null;
  readonly infoFailed: boolean;
  readonly route: BrowseRoute;
  readonly serial: number;
  readonly cause: RouteState['cause'];
  readonly savedSelection: number | null;
  /** Written with the current selection, so history can save it when leaving. */
  readonly selectionRef: MutableRefObject<number | null>;
  readonly navigate: (route: Route, options?: { replace?: boolean }) => void;
  readonly goBack: () => boolean;
  readonly sound: (kind: SoundKind) => void;
}

const EMPTY: readonly MenuItem[] = [];
const caches = new WeakMap<Api, LoadCache<ResolveView>>();

function cacheFor(api: Api) {
  let cache = caches.get(api);
  if (!cache) {
    cache = new LoadCache<ResolveView>(100);
    caches.set(api, cache);
  }
  return cache;
}

/** Failure menus (only type 3 items) are not cached, so revisiting retries. */
function worthKeeping(view: ResolveView): boolean {
  return view.kind === 'text' || view.items.some((item) => item.type !== '3');
}

export function Browser(props: BrowserProps) {
  const { api, info, route, serial, cause, savedSelection, selectionRef, navigate, goBack, sound } = props;
  const cache = useMemo(() => cacheFor(api), [api]);
  const [attempt, setAttempt] = useState(0);
  const key = requestKey(route.selector, route.search);
  const load = useLoad(cache, key, (signal) => api.resolve(route.selector, route.search, signal), {
    keep: worthKeeping,
    attempt,
  });
  const view = load?.state === 'ready' ? load.data : null;
  const items = view?.kind === 'menu' ? view.items : EMPTY;

  // --- selection, tied to the view it belongs to -------------------------------------------
  const initial = useMemo(() => {
    if (savedSelection !== null && isSelectable(items, savedSelection)) return savedSelection;
    return firstSelectable(items);
  }, [items, savedSelection]);
  // Selection and prompt belong to one visit of a location: a new visit (even of a cached view) starts fresh.
  const [chosen, setChosen] = useState<{ serial: number; view: ResolveView | null; index: number | null }>({
    serial: -1,
    view: null,
    index: null,
  });
  const selected = view !== null && chosen.view === view && chosen.serial === serial ? chosen.index : initial;
  useEffect(() => {
    selectionRef.current = selected;
  }, [selected, selectionRef]);

  const [promptFor, setPromptFor] = useState<{ serial: number; view: ResolveView; index: number } | null>(null);
  const promptAt =
    promptFor !== null && promptFor.view === view && promptFor.serial === serial ? promptFor.index : null;
  const [showWire, setShowWire] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [notice, setNotice] = useState('');
  const digits = useRef<DigitBuffer | null>(null);

  const screenRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<HTMLPreElement>(null);
  const selectorInput = useRef<HTMLInputElement>(null);

  const focusItem = useCallback((index: number | null) => {
    if (index === null) return;
    const el = screenRef.current?.querySelector<HTMLElement>(`[data-index="${String(index)}"]`);
    el?.focus();
  }, []);

  const select = useCallback(
    (index: number | null, focus = true) => {
      if (view === null || index === null) return;
      setChosen({ serial, view, index });
      // The row already exists; focusing it also scrolls it into view.
      if (focus) focusItem(index);
    },
    [view, serial, focusItem],
  );

  // After an in-app navigation, move focus to the new screen so it is announced.
  useEffect(() => {
    if (view === null || cause === 'load') return;
    if (view.kind === 'text') docRef.current?.focus({ preventScroll: false });
    else if (selected !== null) focusItem(selected);
    else screenRef.current?.focus();
    // Deliberately only when a view arrives for a new location, not when the selection changes.
  }, [view, serial]);

  // A failure menu (only type 3 items) gets the error sound once, when it arrives.
  const soundRef = useRef(sound);
  soundRef.current = sound;
  useEffect(() => {
    if (view?.kind === 'menu' && view.items.length > 0 && view.items.every((i) => i.type === '3')) {
      soundRef.current('error');
    }
  }, [view]);

  useEffect(() => setNotice(''), [serial]);

  // Browser tab title: the page or node title when there is one, else the selector.
  useEffect(() => {
    const name = view?.title !== undefined && view.title !== '' ? view.title : route.selector;
    const where = route.search !== undefined ? `${name}: ${route.search}` : name;
    document.title = where === '' ? 'Gopherhole' : `${where} | Gopherhole`;
  }, [view, route.selector, route.search]);

  // Leaving the wire view puts focus back on the selected item.
  const wasWire = useRef(showWire);
  useEffect(() => {
    if (wasWire.current && !showWire && view?.kind === 'menu') focusItem(selected);
    wasWire.current = showWire;
    // Deliberately only when the wire view is toggled.
  }, [showWire]);
  useEffect(() => {
    if (notice === '') return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  // When the gateway normalizes a selector (for example a leading "/"), show the normalized one.
  useEffect(() => {
    if (view === null || route.search !== undefined || cause === 'pop') return;
    if (view.selector === route.selector) return;
    cache.set(requestKey(view.selector, undefined), view);
    navigate({ view: 'browse', selector: view.selector }, { replace: true });
    // Deliberately only when a new view arrives.
  }, [view]);

  // --- actions -------------------------------------------------------------------------------
  const open = useCallback(
    (index: number) => {
      const item = items[index];
      if (item === undefined) return;
      const cls = classifyItem(item);
      if (cls.kind === 'menu' || cls.kind === 'text') {
        sound('open');
        navigate({ view: 'browse', selector: item.selector });
      } else if (cls.kind === 'search') {
        if (view !== null) {
          setChosen({ serial, view, index });
          setPromptFor({ serial, view, index });
        }
      } else if (cls.kind === 'external') {
        const url = externalUrl(item);
        if (url !== null) window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    [items, navigate, sound, view, serial],
  );

  const back = useCallback(() => {
    if (!goBack()) setNotice('This is the root menu.');
  }, [goBack]);

  const run = useCallback(
    (command: Command): boolean => {
      const hasItems = selectableIndexes(items).length > 0;
      switch (command.type) {
        case 'move':
          if (!hasItems) return false;
          sound('move');
          select(moveSelection(items, selected, command.delta));
          return true;
        case 'first':
          if (!hasItems) return false;
          select(firstSelectable(items));
          return true;
        case 'last':
          if (!hasItems) return false;
          select(lastSelectable(items));
          return true;
        case 'digit': {
          if (!hasItems) return false;
          const count = selectableIndexes(items).length;
          const result = pushDigit(digits.current, command.digit, Date.now(), count);
          digits.current = result.buffer;
          if (result.number === null) {
            setNotice(`There is no item ${result.buffer.digits}.`);
          } else {
            sound('move');
            select(indexForNumber(items, result.number));
          }
          return true;
        }
        case 'open':
          if (selected === null || showWire) return false;
          open(selected);
          return true;
        case 'back':
          back();
          return true;
        case 'root':
          navigate(ROOT);
          return true;
        case 'search': {
          const index = nextSearchItem(items, selected);
          if (index === null) {
            if (view === null) return false;
            setNotice(view.kind === 'menu' ? 'This menu has no search item.' : 'A text document has no search.');
            return true;
          }
          setShowWire(false);
          open(index);
          return true;
        }
        case 'goto':
          selectorInput.current?.focus();
          selectorInput.current?.select();
          return true;
        case 'wire':
          setShowWire((w) => !w);
          return true;
        case 'keys':
          setShowKeys((k) => !k);
          return true;
        case 'escape':
          if (promptAt !== null) {
            setPromptFor(null);
            focusItem(promptAt);
            return true;
          }
          if (showKeys) {
            setShowKeys(false);
            return true;
          }
          if (showWire) {
            setShowWire(false);
            return true;
          }
          return false;
        default:
          return false;
      }
    },
    [items, selected, select, open, back, navigate, view, promptAt, showKeys, showWire, focusItem, sound],
  );

  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const command = commandForKey(event, 'browse', keyTarget(event.target));
      if (command !== null && runRef.current(command)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // --- rendering -----------------------------------------------------------------------------
  // The page or node title when the gateway gives one; otherwise the selector.
  const fallbackTitle = route.selector === '' && route.search === undefined ? 'Root menu' : route.selector || '(root)';
  const title = view?.title !== undefined && view.title !== '' ? view.title : fallbackTitle;
  const status = describe(load?.state ?? 'loading', view);
  const host = info ? `${info.gopherHost}:${String(info.gopherPort)}` : 'the gateway';

  let screen;
  if (load === null || load.state === 'loading') {
    screen = (
      <p className="screen-status">
        Requesting <span className="bright">{route.selector === '' ? '(empty selector)' : route.selector}</span>{' '}
        from {host}…
      </p>
    );
  } else if (load.state === 'failed') {
    screen = (
      <div className="screen-msg">
        <p className="error-line">
          <span className="tag tag-err">ERR</span> {load.message}
        </p>
        <p>
          <button type="button" className="btn" onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </button>
        </p>
      </div>
    );
  } else if (showWire) {
    screen = <WireScreen key={key} wire={load.data.wire} />;
  } else if (load.data.kind === 'text') {
    screen = <TextScreen key={key} ref={docRef} lines={load.data.lines} />;
  } else {
    screen = (
      <MenuScreen
        key={key}
        items={load.data.items}
        selected={selected}
        promptAt={promptAt}
        onOpen={open}
        onFocusItem={(index) => select(index, false)}
        onSearch={(index, text) => {
          const item = items[index];
          if (item === undefined) return;
          sound('open');
          navigate({ view: 'browse', selector: item.selector, search: text });
        }}
        onCancelPrompt={() => {
          if (promptAt !== null) focusItem(promptAt);
          setPromptFor(null);
        }}
      />
    );
  }

  const next = view?.next;

  return (
    <div className="browse">
      <div className="browse-main">
        <LocationPanel
          selector={route.selector}
          search={route.search}
          sourceUrl={view?.sourceUrl}
          info={info}
          infoFailed={props.infoFailed}
          inputRef={selectorInput}
          onNotice={setNotice}
          onGo={(selector) => navigate({ view: 'browse', selector })}
        />
        <section className="terminal" aria-labelledby="screen-title">
          <div className="titlebar">
            <span className="titlebar-actions">
              <button type="button" className="tb-btn" onClick={back}>
                Back
              </button>
              <button type="button" className="tb-btn" onClick={() => navigate(ROOT)}>
                Root
              </button>
            </span>
            <h2 id="screen-title" className="titlebar-title">
              {title}
            </h2>
            <span className="titlebar-actions" role="group" aria-label="Show">
              <button
                type="button"
                className="tb-btn"
                aria-pressed={!showWire}
                onClick={() => setShowWire(false)}
              >
                {view?.kind === 'text' ? 'Text' : 'Menu'}
              </button>
              <button type="button" className="tb-btn" aria-pressed={showWire} onClick={() => setShowWire(true)}>
                Wire
              </button>
            </span>
          </div>
          <div className="screen" ref={screenRef} tabIndex={-1} aria-label="Screen">
            {showWire && view !== null ? (
              <p className="wire-note">
                Exactly what a Gopher client receives for this selector: {formatBytes(view.bytes)}. Tabs and line
                endings are shown as <code>\t</code> and <code>\r\n</code>.
              </p>
            ) : null}
            {screen}
            {next !== undefined && !showWire ? (
              <p className="more">
                <button
                  type="button"
                  className="btn"
                  onClick={() => navigate({ view: 'browse', selector: next })}
                >
                  More
                </button>{' '}
                <span className="dim">continues at {next}</span>
              </p>
            ) : null}
          </div>
          <div className="statusbar">
            <span className="status-keys">
              Press{' '}
              <button
                type="button"
                className="sb-btn"
                aria-expanded={showKeys}
                aria-controls="keyhelp"
                onClick={() => setShowKeys((k) => !k)}
              >
                ?
              </button>{' '}
              for keys, Backspace to go back
            </span>
            <span className="status-size">{status}</span>
          </div>
          {showKeys ? <KeyHelp id="keyhelp" /> : null}
          <p className="sr-only" role="status" aria-live="polite">
            {notice !== '' ? notice : load?.state === 'ready' ? `Loaded: ${status}` : ''}
          </p>
          {notice !== '' ? (
            <p className="notice" aria-hidden="true">
              {notice}
            </p>
          ) : null}
        </section>
      </div>
      <Gauge api={api} page={view?.page ?? null} pending={view === null && load?.state !== 'failed'} locals={localHosts(info)} />
    </div>
  );
}

function describe(state: 'loading' | 'ready' | 'failed', view: ResolveView | null): string {
  if (state === 'loading') return 'Loading';
  if (state === 'failed' || view === null) return 'Not loaded';
  const size = `${formatBytes(view.bytes)}, est. ${formatNumber(view.tokens)} tokens`;
  if (view.kind === 'text') return `${plural(view.lines.length, 'line', 'lines')}, ${size}`;
  const count = view.items.filter((i) => classifyItem(i).selectable).length;
  const errors = view.items.filter((i) => i.type === '3').length;
  if (count === 0 && errors > 0) return `${plural(errors, 'error', 'errors')}, ${size}`;
  return `${plural(count, 'item', 'items')}, ${size}`;
}
