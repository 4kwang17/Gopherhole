/**
 * Address classification for the request-forgery guard.
 *
 * The gateway connects only to addresses this module calls public. The rule is an
 * allowlist in spirit: for IPv6 only global unicast (2000::/3) is considered, minus the
 * special-purpose blocks inside it; for IPv4 every special-purpose block in the IANA
 * registry that is not globally reachable is refused. IPv4 addresses embedded in IPv6
 * (IPv4-mapped `::ffff:a.b.c.d` and NAT64 `64:ff9b::a.b.c.d`) are judged by the
 * embedded IPv4 address. Anything that does not parse is refused.
 *
 * Pure: no DNS, no network.
 */

/** [network, prefix length]. Network as an unsigned 32-bit integer. */
const BLOCKED_V4: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // shared address space (carrier-grade NAT)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, including cloud metadata at 169.254.169.254
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation (TEST-NET-1)
  ['192.88.99.0', 24], // 6to4 relay anycast (deprecated)
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation (TEST-NET-2)
  ['203.0.113.0', 24], // documentation (TEST-NET-3)
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, including the limited broadcast address
];

/** Blocks inside 2000::/3 that are not globally reachable unicast. Hextets + prefix length. */
const BLOCKED_V6_IN_GLOBAL: readonly (readonly [string, number])[] = [
  ['2001::', 23], // IETF protocol assignments, including Teredo 2001::/32 and ORCHID
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4: tunnels to an embedded IPv4 address
  ['3fff::', 20], // documentation (RFC 9637)
];

export function parseIPv4(text: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (!m) return null;
  let value = 0;
  for (let i = 1; i <= 4; i++) {
    const part = m[i] as string;
    // Leading zeros are refused: some parsers read them as octal.
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

/** Parses an IPv6 address into eight 16-bit groups. Refuses zone ids (`%eth0`). */
export function parseIPv6(text: string): number[] | null {
  if (text.includes('%')) return null;
  let s = text.toLowerCase();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  if (!/^[0-9a-f:.]+$/.test(s)) return null;

  // A trailing dotted IPv4 address fills the last two groups.
  let tail: number[] = [];
  const lastColon = s.lastIndexOf(':');
  if (s.includes('.')) {
    const v4 = parseIPv4(s.slice(lastColon + 1));
    if (v4 === null || lastColon < 0) return null;
    tail = [Math.floor(v4 / 65536), v4 % 65536];
    s = s.slice(0, lastColon + 1);
    // `::1.2.3.4` leaves `::`; `::ffff:1.2.3.4` leaves `::ffff:`. Close a dangling colon.
    if (s.endsWith(':') && !s.endsWith('::')) s = s.slice(0, -1);
  }

  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parseGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const groups: number[] = [];
    for (const g of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      groups.push(parseInt(g, 16));
    }
    return groups;
  };
  const head = parseGroups(halves[0] as string);
  if (head === null) return null;
  if (halves.length === 1) {
    const all = [...head, ...tail];
    return all.length === 8 ? all : null;
  }
  const rest = parseGroups(halves[1] as string);
  if (rest === null) return null;
  const known = head.length + rest.length + tail.length;
  if (known > 7) return null; // `::` stands for at least one group
  return [...head, ...new Array<number>(8 - known).fill(0), ...rest, ...tail];
}

function inV4(ip: number, network: string, prefix: number): boolean {
  const net = parseIPv4(network) as number;
  const size = 2 ** (32 - prefix);
  return Math.floor(ip / size) === Math.floor(net / size);
}

function inV6(groups: readonly number[], network: string, prefix: number): boolean {
  const net = parseIPv6(network) as number[];
  let bits = prefix;
  for (let i = 0; i < 8 && bits > 0; i++) {
    const take = Math.min(16, bits);
    const shift = 16 - take;
    if ((groups[i] as number) >> shift !== (net[i] as number) >> shift) return false;
    bits -= take;
  }
  return true;
}

export function isPublicIPv4(text: string): boolean {
  const ip = parseIPv4(text);
  return ip !== null && isPublicV4Number(ip);
}

function isPublicV4Number(ip: number): boolean {
  return !BLOCKED_V4.some(([network, prefix]) => inV4(ip, network, prefix));
}

export function isPublicIPv6(text: string): boolean {
  const g = parseIPv6(text);
  if (g === null) return false;
  const embeddedV4 = (g[6] as number) * 65536 + (g[7] as number);
  // IPv4-mapped ::ffff:0:0/96 and the NAT64 well-known prefix 64:ff9b::/96 reach IPv4.
  if (inV6(g, '::ffff:0:0', 96) || inV6(g, '64:ff9b::', 96)) return isPublicV4Number(embeddedV4);
  // Only global unicast is public; this refuses ::, ::1, ::/96, fc00::/7, fe80::/10,
  // ff00::/8, 100::/64, 64:ff9b:1::/48, 5f00::/16 and every unassigned block.
  if (!inV6(g, '2000::', 3)) return false;
  return !BLOCKED_V6_IN_GLOBAL.some(([network, prefix]) => inV6(g, network, prefix));
}

/** True when the gateway may connect to this literal address. */
export function isPublicAddress(text: string): boolean {
  if (typeof text !== 'string') return false;
  if (text.includes(':')) return isPublicIPv6(text);
  return isPublicIPv4(text);
}
