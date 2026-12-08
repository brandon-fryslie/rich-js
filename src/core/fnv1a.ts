/**
 * fnv1a — FNV-1a, 32-bit, over a string's UTF-8 bytes, as 8 lowercase hex
 * digits: the short deterministic name this library derives wherever output
 * needs an identifier that is a function of what it names — an OSC 8 link id,
 * an SVG's class prefix — rather than of a counter or a clock.
 *
 * UTF-8 rather than UTF-16 code units, so any other runtime computing standard
 * FNV-1a over the same text gets the same digits.
 */

const utf8 = new TextEncoder();

/** FNV-1a of `text`, as the unsigned 32-bit integer. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of utf8.encode(text)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

export function fnv1a(text: string): string {
  return hashOf(text).toString(16).padStart(8, "0");
}

/**
 * FNV-1a of `text` scaled into [0, 1): a number picked by what it names — an
 * effect's seed, a separator's glyph — the same in every engine. Scaled rather
 * than taken modulo, so the pick reads the high bits, which FNV-1a mixes best.
 */
export function fnv1aUnit(text: string): number {
  return hashOf(text) / 0x1_0000_0000;
}
