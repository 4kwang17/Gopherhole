/**
 * JSON shapes of the HTTP API, shared by packages/server (which serves them),
 * apps/web (which reads them) and bench (which writes the replay file).
 * Types only: importing this file adds no runtime code.
 * The routes are listed in .kiro/steering/api.md.
 */
import type { MenuItem } from '@gopherhole/core';

/** `GET /api/info` */
export interface InfoView {
  readonly name: 'gopherhole';
  readonly version: string;
  /** Public Gopher address, for the "try it with nc" hint. */
  readonly gopherHost: string;
  readonly gopherPort: number;
  readonly sites: readonly SiteView[];
  /** Smallest value `max_tokens` accepts. */
  readonly minBudgetTokens: number;
}

export interface SiteView {
  /** A hostname, or the pseudo-hostname of a bundled site such as `demo`. */
  readonly host: string;
  readonly label: string;
  /** Selector of the site's start page. */
  readonly selector: string;
  /** True for a site bundled with the gateway. */
  readonly local: boolean;
}

interface ResolveViewBase {
  /** The selector that was resolved, normalized. May differ from the one requested (a URL, a search). */
  readonly selector: string;
  /**
   * Where the content came from: an `https://` URL, or a path on this server
   * (`/demo/...`) for a bundled site. Absent for built-ins and failures.
   */
  readonly sourceUrl?: string;
  /** Title of the page or node, when there is one. */
  readonly title?: string;
  /** Selector of the root menu of the page this response belongs to. Absent when it is not part of a page. */
  readonly page?: string;
  /** The exact text a Gopher client receives for this selector. */
  readonly wire: string;
  /** UTF-8 byte length of `wire`. */
  readonly bytes: number;
  /** `estimateTokens(wire)`. An estimate, not a model's count. */
  readonly tokens: number;
  /** Selector that continues a response cut by `max_tokens`. */
  readonly next?: string;
}

export interface MenuView extends ResolveViewBase {
  readonly kind: 'menu';
  readonly items: readonly MenuItem[];
}

export interface TextView extends ResolveViewBase {
  readonly kind: 'text';
  readonly lines: readonly string[];
}

/** `GET /api/resolve?selector=&search=&max_tokens=`. Failures are a menu with a type `3` item, status 200. */
export type ResolveView = MenuView | TextView;

/** `GET /api/inspect?selector=`. Status 404 with an `ApiError` when the selector is not a page. */
export interface InspectView {
  readonly selector: string;
  readonly url: string;
  readonly title: string;
  /** The raw HTML. */
  readonly raw: { readonly bytes: number; readonly tokens: number };
  /** Where the raw tokens went. The three sum to `raw.tokens`. */
  readonly parts: {
    /** Scripts, styles, trackers, hidden content. */
    readonly code: number;
    /** Navigation, markup overhead and page chrome. */
    readonly boilerplate: number;
    /** Visible text of the main content. */
    readonly content: number;
  };
  /** The page's root menu as served over Gopher. */
  readonly menu: { readonly bytes: number; readonly tokens: number };
}

export interface ApiError {
  readonly error: string;
}

// ---------------------------------------------------------------------------
// Replay of recorded benchmark runs. `GET /api/replay`, 404 when none exist.
// Written by bench from the raw traces in bench/results/. Never typed by hand.
// ---------------------------------------------------------------------------

export type ArmId = 'html' | 'markdown' | 'gopherhole';

export interface ReplayData {
  /** ISO 8601. When this file was generated from the traces. */
  readonly generatedAt: string;
  /** ISO 8601. When the first of the recorded runs started. */
  readonly ranAt?: string;
  /** The model id every arm ran on. */
  readonly model: string;
  /**
   * Maximum run count across all arms. Kept for backward compatibility with old replay files and
   * deployed clients. New code should prefer `runsPerArmDetail` when present.
   */
  readonly runsPerArm: number;
  /**
   * Actual run count for each arm. Present in replay files generated after this field was added.
   * When absent, fall back to `runsPerArm` for every arm.
   */
  readonly runsPerArmDetail?: Readonly<Record<ArmId, number>>;
  readonly tasks: readonly ReplayTask[];
}

export interface ReplayTask {
  readonly id: string;
  readonly question: string;
  readonly startUrl: string;
  readonly arms: Readonly<Record<ArmId, ReplayArm>>;
}

export interface ReplayArm {
  readonly runs: number;
  readonly correctRuns: number;
  readonly median: ReplayTotals;
  readonly min: ReplayTotals;
  readonly max: ReplayTotals;
  /** The run closest to the median input tokens, replayed step by step in the client. */
  readonly representative: ReplayRun;
}

/** Token counts are the ones the model API reported. */
export interface ReplayTotals {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly toolCalls: number;
  readonly durationMs: number;
}

export interface ReplayRun extends ReplayTotals {
  /**
   * Path of the raw trace, relative to the repository root, always under `bench/results/`.
   * The server serves that folder read-only at the same path (`GET /bench/results/...`).
   */
  readonly traceFile: string;
  readonly steps: readonly ReplayStep[];
  readonly answer: string;
  readonly correct: boolean;
}

export interface ReplayStep {
  /** Milliseconds since the run started. */
  readonly atMs: number;
  /** Tool name, for example `menu`, `read`, `search`, `fetch_html`, `fetch_markdown`. */
  readonly tool: string;
  /** The tool's main argument, shortened for display. */
  readonly input: string;
  /** Running totals after this step, as reported by the model API. */
  readonly inputTokensSoFar: number;
  readonly outputTokensSoFar: number;
}
