/**
 * Keeps the client's location in the browser's history: every navigation is a
 * history entry with a shareable URL, and back and forward restore the location
 * and the item that was selected there.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatRoute, parseRoute, sameRoute, type Route } from '../lib/route';

interface Entry {
  readonly gopherhole: 1;
  /** In-app entries behind this one. 0 for the entry the visitor arrived on. */
  readonly depth: number;
  /** Item index selected when the visitor left this entry. */
  readonly selected: number | null;
}

function readEntry(state: unknown): Entry | null {
  if (typeof state !== 'object' || state === null) return null;
  const s = state as Partial<Entry>;
  if (s.gopherhole !== 1 || typeof s.depth !== 'number') return null;
  return { gopherhole: 1, depth: s.depth, selected: typeof s.selected === 'number' ? s.selected : null };
}

export interface RouteState {
  readonly route: Route;
  /** The selection saved in this entry, restored on back and forward. */
  readonly savedSelection: number | null;
  readonly depth: number;
  /** Increases on every change of location, including back and forward. */
  readonly serial: number;
  /** `load` for the page the visitor arrived on; anything else came from the visitor's action. */
  readonly cause: 'load' | 'push' | 'replace' | 'pop';
}

export interface HistoryRoute extends RouteState {
  navigate(route: Route, options?: { replace?: boolean }): void;
  /** Goes back one in-app entry. Returns false when there is none. */
  back(): boolean;
}

function currentState(serial: number, cause: RouteState['cause']): RouteState {
  const entry = readEntry(window.history.state);
  return {
    route: parseRoute(window.location.search),
    savedSelection: entry?.selected ?? null,
    depth: entry?.depth ?? 0,
    serial,
    cause,
  };
}

/** `getSelection` reports the selection to save when leaving the current entry. */
export function useHistoryRoute(getSelection: () => number | null): HistoryRoute {
  const [state, setState] = useState<RouteState>(() => currentState(0, 'load'));
  const stateRef = useRef(state);
  stateRef.current = state;
  const selectionRef = useRef(getSelection);
  selectionRef.current = getSelection;

  useEffect(() => {
    if (readEntry(window.history.state) === null) {
      window.history.replaceState({ gopherhole: 1, depth: 0, selected: null } satisfies Entry, '');
    }
    const onPop = () => setState((s) => currentState(s.serial + 1, 'pop'));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((route: Route, options?: { replace?: boolean }) => {
    const current = stateRef.current;
    const url = `${window.location.pathname}${formatRoute(route)}`;
    if (options?.replace === true) {
      window.history.replaceState({ gopherhole: 1, depth: current.depth, selected: null } satisfies Entry, '', url);
      setState({ route, savedSelection: null, depth: current.depth, serial: current.serial + 1, cause: 'replace' });
      return;
    }
    if (sameRoute(route, current.route)) return;
    window.history.replaceState(
      { gopherhole: 1, depth: current.depth, selected: selectionRef.current() } satisfies Entry,
      '',
    );
    const depth = current.depth + 1;
    window.history.pushState({ gopherhole: 1, depth, selected: null } satisfies Entry, '', url);
    setState({ route, savedSelection: null, depth, serial: current.serial + 1, cause: 'push' });
  }, []);

  const back = useCallback(() => {
    if (stateRef.current.depth <= 0) return false;
    window.history.replaceState(
      { gopherhole: 1, depth: stateRef.current.depth, selected: selectionRef.current() } satisfies Entry,
      '',
    );
    window.history.back();
    return true;
  }, []);

  return { ...state, navigate, back };
}
