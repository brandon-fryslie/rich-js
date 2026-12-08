/**
 * fnv1a — FNV-1a, 32-bit, over a string's UTF-8 bytes, as 8 lowercase hex
 * digits: the short deterministic name this library derives wherever output
 * needs an identifier that is a function of what it names — an OSC 8 link id,
 * an SVG's class prefix — rather than of a counter or a clock.
 *
 * UTF-8 rather than UTF-16 code units, so any other runtime computing standard
 * FNV-1a over the same text gets the same digits.
 */

/**
 * Where a hash stands after some text: FNV-1a reads its input byte by byte,
 * so the state after a string's first part, carried on through the rest, is
 * the hash of the whole. A caller hashing many strings that share a prefix —
 * every cell of one element is `[key,row,col]` — hashes the prefix once.
 */
export type Fnv1aState = number & { readonly __fnv1aState: unique symbol };

/** The state before any text: FNV-1a's 32-bit offset basis. */
export const FNV1A_START = 0x811c9dc5 as Fnv1aState;

/**
 * The state after `text` from `from`. Its bytes are `text`'s UTF-8, as
 * `TextEncoder` writes them — a surrogate with no partner is U+FFFD — read
 * off the code units in place rather than encoded into a buffer first.
 */
export function fnv1aAfter(text: string, from: Fnv1aState = FNV1A_START): Fnv1aState {
  let hash: number = from;
  const byte = (b: number): void => {
    hash = Math.imul(hash ^ b, 0x01000193);
  };
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdfff) {
      const low = text.charCodeAt(i + 1);
      // A high surrogate and the low one after it are one code point; anything else is U+FFFD.
      if (code <= 0xdbff && low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i++;
      } else {
        code = 0xfffd;
      }
    }
    if (code < 0x80) byte(code);
    else if (code < 0x800) {
      byte(0xc0 | (code >> 6));
      byte(0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      byte(0xe0 | (code >> 12));
      byte(0x80 | ((code >> 6) & 0x3f));
      byte(0x80 | (code & 0x3f));
    } else {
      byte(0xf0 | (code >> 18));
      byte(0x80 | ((code >> 12) & 0x3f));
      byte(0x80 | ((code >> 6) & 0x3f));
      byte(0x80 | (code & 0x3f));
    }
  }
  return hash as Fnv1aState;
}

export function fnv1a(text: string): string {
  return (fnv1aAfter(text) >>> 0).toString(16).padStart(8, "0");
}

/**
 * FNV-1a of `text` scaled into [0, 1): a number picked by what it names — an
 * effect's seed, a separator's glyph — the same in every engine. Scaled rather
 * than taken modulo, so the pick reads the high bits, which FNV-1a mixes best.
 * `from` is the state after a prefix the text continues (`fnv1aAfter`).
 */
export function fnv1aUnit(text: string, from: Fnv1aState = FNV1A_START): number {
  return (fnv1aAfter(text, from) >>> 0) / 0x1_0000_0000;
}
