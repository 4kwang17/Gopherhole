/**
 * The shell command that sends the same Gopher request with netcat, so what the
 * client shows can be checked against the real protocol:
 *
 *   printf 'en.wikipedia.org/wiki/Gopher_(protocol)\r\n' | nc localhost 70
 *
 * A type 7 search sends the selector, a TAB and the search string.
 */

/** Wraps a value in single quotes for a POSIX shell. `'` becomes `'\''`. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** A shell word: left bare when it only holds characters no shell treats specially. */
export function shellWord(value: string): string {
  return /^[A-Za-z0-9._:[\]-]+$/.test(value) ? value : shellQuote(value);
}

/**
 * Escapes text for a printf format string. `%` and `\` are the special characters;
 * a leading `-` is written as the octal escape `\055` so printf cannot read it as an option.
 */
export function printfEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '%%');
}

/** The request line a Gopher client sends, before CRLF. */
export function requestLine(selector: string, search: string | undefined): string {
  return search === undefined ? selector : `${selector}\t${search}`;
}

export function ncCommand(
  selector: string,
  search: string | undefined,
  host: string,
  port: number,
): string {
  let format =
    printfEscape(selector) + (search === undefined ? '' : `\\t${printfEscape(search)}`) + '\\r\\n';
  if (format.startsWith('-')) format = `\\055${format.slice(1)}`;
  return `printf ${shellQuote(format)} | nc ${shellWord(host)} ${String(port)}`;
}
