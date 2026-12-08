/**
 * memo — a memo keyed by strings or numbers, with a size bound: the one cache shape for a
 * pure computation whose keys a long-running host derives without end. A
 * statusline daemon redrawing a time-varying color parses a new hex string,
 * matches a new RGB triple, measures a new cell, on every frame; a memo that
 * never evicts grows by one entry per frame for the life of the process.
 */

// [LAW:single-enforcer] The one size policy for every memo in the library.
// Clearing at the cap rather than evicting least-recently-used: a refill costs
// one recomputation per key, and a clear needs no bookkeeping on the hit path.
export const MEMO_MAX = 4096;

/**
 * `get(key, compute)` returns the value remembered for `key`, computing and
 * remembering it on a miss. Holds at most `MEMO_MAX` entries. `compute` must
 * be a pure function of `key`, so a value recomputed after a clear is the one
 * that was dropped.
 */
export class Memo<V extends NonNullable<unknown>, K extends string | number = string> {
  private readonly entries = new Map<K, V>();

  constructor(private readonly capacity = MEMO_MAX) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > MEMO_MAX) throw new RangeError(`memo capacity must be 1..${MEMO_MAX}, got ${capacity}`);
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: K, compute: (key: K) => V): V {
    const remembered = this.entries.get(key);
    if (remembered !== undefined) return remembered;
    // Computed before the clear, so a compute that throws costs no entries.
    const value = compute(key);
    if (this.entries.size >= this.capacity) this.entries.clear();
    this.entries.set(key, value);
    return value;
  }
}

/**
 * `Memo`'s contract for a key that is an object rather than a string: a
 * value held for as long as the key lives. When supplied, `answers` checks
 * the other inputs of the current call and a miss replaces the prior value.
 * A key a host stops holding takes its entry with it.
 */
export class WeakMemo<V extends NonNullable<unknown>, K extends object> {
  private readonly entries = new WeakMap<K, V>();

  get(key: K, compute: (key: K) => V, answers?: (value: V) => boolean): V {
    const remembered = this.entries.get(key);
    if (remembered !== undefined && (answers === undefined || answers(remembered))) return remembered;
    const value = compute(key);
    this.entries.set(key, value);
    return value;
  }
}
