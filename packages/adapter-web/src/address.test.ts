import { describe, expect, it } from 'vitest';
import { isPublicAddress, parseIPv4, parseIPv6 } from './address';

/** Every one of these must be refused. Grouped by the range that refuses it. */
const BLOCKED: readonly (readonly [string, string])[] = [
  // IPv4
  ['0.0.0.0', 'this network'],
  ['0.255.255.255', 'this network'],
  ['10.0.0.1', 'private 10/8'],
  ['10.255.255.255', 'private 10/8'],
  ['100.64.0.1', 'shared 100.64/10'],
  ['100.127.255.255', 'shared 100.64/10'],
  ['127.0.0.1', 'loopback'],
  ['127.1.2.3', 'loopback'],
  ['169.254.0.1', 'link-local'],
  ['169.254.169.254', 'cloud metadata'],
  ['172.16.0.1', 'private 172.16/12'],
  ['172.31.255.255', 'private 172.16/12'],
  ['192.0.0.1', 'IETF protocol assignments'],
  ['192.0.2.1', 'TEST-NET-1'],
  ['192.88.99.1', '6to4 relay'],
  ['192.168.0.1', 'private 192.168/16'],
  ['192.168.255.255', 'private 192.168/16'],
  ['198.18.0.1', 'benchmarking'],
  ['198.19.255.255', 'benchmarking'],
  ['198.51.100.7', 'TEST-NET-2'],
  ['203.0.113.9', 'TEST-NET-3'],
  ['224.0.0.1', 'multicast'],
  ['239.255.255.250', 'multicast'],
  ['240.0.0.1', 'reserved'],
  ['255.255.255.255', 'broadcast'],
  // IPv6
  ['::', 'unspecified'],
  ['::1', 'loopback'],
  ['0:0:0:0:0:0:0:1', 'loopback, long form'],
  ['::127.0.0.1', 'IPv4-compatible (deprecated)'],
  ['::a00:1', 'IPv4-compatible, hex'],
  ['fe80::1', 'link-local'],
  ['febf:ffff::1', 'link-local, top of range'],
  ['fec0::1', 'site-local (deprecated)'],
  ['fc00::1', 'unique local'],
  ['fd12:3456:789a::1', 'unique local'],
  ['ff02::1', 'multicast'],
  ['ff05::2', 'multicast'],
  ['100::1', 'discard-only'],
  ['64:ff9b:1::1', 'local-use NAT64'],
  ['2001::1', 'Teredo'],
  ['2001:0:4136:e378::1', 'Teredo'],
  ['2001:10::1', 'ORCHID'],
  ['2001:db8::1', 'documentation'],
  ['2002:c0a8:101::1', '6to4 (embeds 192.168.1.1)'],
  ['2002:5db8:d822::1', '6to4 (even with a public IPv4)'],
  ['3fff::1', 'documentation (RFC 9637)'],
  ['5f00::1', 'SRv6 SIDs'],
  ['4000::1', 'unassigned'],
  ['::ffff:0:7f00:1', 'IPv4-translated'],
  // IPv4-mapped IPv6, in every spelling
  ['::ffff:127.0.0.1', 'mapped loopback'],
  ['::FFFF:127.0.0.1', 'mapped loopback, upper case'],
  ['::ffff:7f00:1', 'mapped loopback, hex'],
  ['0:0:0:0:0:ffff:7f00:1', 'mapped loopback, long form'],
  ['0000:0000:0000:0000:0000:ffff:127.0.0.1', 'mapped loopback, zero-padded'],
  ['::ffff:10.0.0.1', 'mapped private'],
  ['::ffff:169.254.169.254', 'mapped metadata'],
  ['::ffff:a9fe:a9fe', 'mapped metadata, hex'],
  ['::ffff:192.168.1.1', 'mapped private'],
  ['::ffff:0.0.0.0', 'mapped this-network'],
  ['64:ff9b::10.0.0.1', 'NAT64 to private'],
  ['64:ff9b::7f00:1', 'NAT64 to loopback'],
  // Forms that are not addresses at all
  ['', 'empty'],
  ['localhost', 'a name'],
  ['127.1', 'short IPv4'],
  ['0x7f.0.0.1', 'hex IPv4'],
  ['0177.0.0.1', 'octal IPv4'],
  ['2130706433', 'integer IPv4'],
  ['127.0.0.1.', 'trailing dot'],
  ['256.1.1.1', 'octet out of range'],
  ['fe80::1%eth0', 'zone id'],
  ['2606:4700::1%1', 'zone id on a global address'],
  [':::1', 'bad IPv6'],
  ['1::2::3', 'two ::'],
  ['2606:4700:4700:1111:1111:1111:1111:1111:1', 'nine groups'],
  ['[::1]', 'bracketed loopback'],
];

const PUBLIC: readonly string[] = [
  '1.1.1.1',
  '8.8.8.8',
  '93.184.216.34',
  '208.80.154.224', // a Wikimedia address
  '100.63.255.255', // just below 100.64/10
  '100.128.0.0', // just above
  '172.15.255.255', // just below 172.16/12
  '172.32.0.0', // just above
  '169.253.255.255',
  '192.169.0.0',
  '198.17.255.255',
  '198.20.0.0',
  '223.255.255.255', // just below multicast
  '2606:4700:4700::1111',
  '2a00:1450:4001:80b::200e',
  '2620:0:862:ed1a::1', // a Wikimedia address
  '2001:4860:4860::8888', // inside 2001::/16 but outside 2001::/23
  '::ffff:8.8.8.8', // mapped public
  '::ffff:808:808', // mapped public, hex
  '64:ff9b::8.8.8.8', // NAT64 to public
  '3ffe::1', // global unicast, outside 3fff::/20
];

describe('isPublicAddress', () => {
  it.each(BLOCKED)('refuses %s (%s)', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(PUBLIC)('allows %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it('refuses values that are not strings', () => {
    expect(isPublicAddress(undefined as unknown as string)).toBe(false);
    expect(isPublicAddress(2130706433 as unknown as string)).toBe(false);
  });
});

describe('parsers', () => {
  it('parses IPv4 strictly', () => {
    expect(parseIPv4('1.2.3.4')).toBe(0x01020304);
    expect(parseIPv4('255.255.255.255')).toBe(0xffffffff);
    expect(parseIPv4('01.2.3.4')).toBeNull();
    expect(parseIPv4('1.2.3')).toBeNull();
  });

  it('expands :: and embedded IPv4', () => {
    expect(parseIPv6('::')).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(parseIPv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6('1::')).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    expect(parseIPv6('::ffff:1.2.3.4')).toEqual([0, 0, 0, 0, 0, 0xffff, 0x0102, 0x0304]);
    expect(parseIPv6('1:2:3:4:5:6:1.2.3.4')).toEqual([1, 2, 3, 4, 5, 6, 0x0102, 0x0304]);
    expect(parseIPv6('1:2:3:4:5:6:7:8')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(parseIPv6('1:2:3:4:5:6:7:8:9')).toBeNull();
    expect(parseIPv6('1:2:3:4:5:6:7')).toBeNull();
    expect(parseIPv6('12345::')).toBeNull();
  });
});
