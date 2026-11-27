import { isIP } from 'node:net';

/**
 * The key a client is counted under for rate limits and connection caps. IPv4 addresses
 * (also when mapped into IPv6) count one by one. An IPv6 address counts by its /64
 * prefix, since one host can usually pick any address inside its /64.
 */
export function clientKey(address: string | undefined): string {
  if (address === undefined || address === '') return 'unknown';
  let a = address.trim().toLowerCase();
  const zone = a.indexOf('%');
  if (zone >= 0) a = a.slice(0, zone);
  if (a.startsWith('::ffff:') && isIP(a.slice(7)) === 4) return a.slice(7);
  if (isIP(a) === 4) return a;
  if (isIP(a) !== 6) return 'unknown';
  return `${expandIPv6(a).slice(0, 4).join(':')}::/64`;
}

/** The eight hextets of a valid IPv6 address, without leading zeros. */
function expandIPv6(address: string): string[] {
  let text = address;
  // A trailing dotted quad (::1.2.3.4) becomes two hextets.
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number) as [number, number, number, number];
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = '', tail] = text.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail === undefined || tail === '' ? [] : tail.split(':');
  const fill = tail === undefined ? [] : new Array<string>(8 - left.length - right.length).fill('0');
  return [...left, ...fill, ...right].map((h) => (h.replace(/^0+(?=.)/, '') || '0'));
}

/**
 * The client address of an HTTP request. With `trustProxy`, the last `X-Forwarded-For`
 * entry: the address the proxy in front of us saw. Entries before it were sent by the
 * client and are not trusted.
 */
export function requestAddress(
  remoteAddress: string | undefined,
  forwardedFor: string | string[] | undefined,
  trustProxy: boolean,
): string | undefined {
  if (trustProxy && forwardedFor !== undefined) {
    const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
    const last = header.split(',').pop()?.trim() ?? '';
    if (isIP(last) !== 0) return last;
  }
  return remoteAddress;
}
