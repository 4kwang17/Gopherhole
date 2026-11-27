/**
 * UTF-8 byte length of `text[start, end)`, computed without `Buffer` or `TextEncoder`
 * so core also runs in a browser. A lone surrogate counts as 3 bytes, the length of
 * the U+FFFD that an encoder writes in its place.
 */
export function utf8Length(text: string, start = 0, end = text.length): number {
  let bytes = 0;
  for (let i = start; i < end; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < end) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * The project's one token estimator: `Math.ceil(utf8ByteLength(text) / 4)`.
 *
 * It is an estimate for budgets and for the bloat gauge. It is not a model
 * tokenizer, and benchmark figures never use it (they use the token counts the
 * model API reports).
 */
export function estimateTokens(text: string): number {
  return Math.ceil(utf8Length(text) / 4);
}
