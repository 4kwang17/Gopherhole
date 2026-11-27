/**
 * Median and spread. The median of an even count is the mean of the two middle values,
 * so it can end in .5; it is reported as computed, never rounded.
 */
export interface Spread {
  readonly median: number;
  readonly min: number;
  readonly max: number;
  readonly n: number;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median of no values');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export function spread(values: readonly number[]): Spread {
  if (values.length === 0) throw new RangeError('spread of no values');
  for (const v of values) if (!Number.isFinite(v)) throw new RangeError(`not a finite number: ${v}`);
  return { median: median(values), min: Math.min(...values), max: Math.max(...values), n: values.length };
}

/** Index of the value closest to the median; the first one on a tie. */
export function closestToMedian(values: readonly number[]): number {
  const m = median(values);
  let best = 0;
  for (let i = 1; i < values.length; i++) {
    if (Math.abs((values[i] as number) - m) < Math.abs((values[best] as number) - m)) best = i;
  }
  return best;
}
