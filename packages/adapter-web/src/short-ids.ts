/**
 * Short ids for targets whose selector would pass `LIMITS.selectorBytes`.
 *
 * The id is a hash of the target, so the same target always gets the same id, even
 * after the table forgot it or the process restarted (the link works again as soon as
 * the page that holds it is rendered once more). The table is bounded and evicts the
 * least recently used entry.
 */
import { createHash } from 'node:crypto';
import { isWireSafe } from './selectors';

export interface ShortIdTable {
  /** Returns the id for `target`, remembering the mapping. */
  register(target: string): string;
  /** The target behind an id, or `undefined` when it is unknown or was evicted. */
  lookup(id: string): string | undefined;
  readonly size: number;
}

/** 16 hex digits: 64 bits of SHA-256. */
export function shortIdFor(target: string): string {
  return createHash('sha256').update(target, 'utf8').digest('hex').slice(0, 16);
}

export function createShortIdTable(maxEntries: number): ShortIdTable {
  const entries = new Map<string, string>();
  return {
    register(target) {
      const id = shortIdFor(target);
      entries.delete(id);
      entries.set(id, target);
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next();
        if (oldest.done) break;
        entries.delete(oldest.value);
      }
      return id;
    },
    lookup(id) {
      const target = entries.get(id);
      if (target !== undefined) {
        entries.delete(id);
        entries.set(id, target);
      }
      return target;
    },
    get size() {
      return entries.size;
    },
  };
}

/**
 * The selector to put on the wire for a long-form selector: itself when it fits the
 * limits, otherwise `~<id>`. Anything not wire-safe goes through the table, so a
 * forbidden character can never reach a client.
 */
export function fitSelector(longForm: string, table: ShortIdTable): string {
  return isWireSafe(longForm) ? longForm : `~${table.register(longForm)}`;
}
