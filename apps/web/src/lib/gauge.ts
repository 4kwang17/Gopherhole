/**
 * Numbers behind the bloat gauge. Every figure comes straight from `InspectView`;
 * the only arithmetic is the share of the bar each part takes.
 */
import type { InspectView } from '@gopherhole/server/api-types';

export type PartKey = 'code' | 'boilerplate' | 'content';

export interface GaugePart {
  readonly key: PartKey;
  readonly label: string;
  readonly tokens: number;
  /** Share of the raw page's tokens, 0 to 1. */
  readonly share: number;
}

export const PART_LABELS: Readonly<Record<PartKey, string>> = {
  code: 'Scripts, styles and trackers',
  boilerplate: 'Navigation and boilerplate',
  content: 'Content',
};

const ORDER: readonly PartKey[] = ['code', 'boilerplate', 'content'];

/** The total the bar is drawn against: the raw page, or the parts' sum if that is larger. */
export function rawTotal(view: InspectView): number {
  const sum = view.parts.code + view.parts.boilerplate + view.parts.content;
  return Math.max(view.raw.tokens, sum, 0);
}

export function gaugeParts(view: InspectView): GaugePart[] {
  const total = rawTotal(view);
  return ORDER.map((key) => ({
    key,
    label: PART_LABELS[key],
    tokens: view.parts[key],
    share: total > 0 ? Math.max(0, view.parts[key]) / total : 0,
  }));
}

/** Width of the Gopher menu's bar on the raw page's scale, 0 to 1. */
export function menuShare(view: InspectView): number {
  const total = rawTotal(view);
  if (total <= 0) return view.menu.tokens > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, view.menu.tokens / total));
}

/** A CSS percentage that keeps every digit (no rounding). */
export function percent(share: number): string {
  return `${String(share * 100)}%`;
}
