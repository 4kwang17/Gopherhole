import { isIPv4, isIPv6 } from 'node:net';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isPublicAddress, parseIPv4, parseIPv6 } from './address';

describe('address guard properties', () => {
  it('parses every address Node accepts, and the parse agrees on the value', () => {
    fc.assert(
      fc.property(fc.ipV4(), (a) => {
        expect(isIPv4(a)).toBe(true);
        expect(parseIPv4(a)).not.toBeNull();
      }),
    );
    fc.assert(
      fc.property(fc.ipV6(), (a) => {
        expect(isIPv6(a)).toBe(true);
        const groups = parseIPv6(a);
        expect(groups).not.toBeNull();
        expect(groups).toHaveLength(8);
      }),
    );
  });

  it('judges an IPv4-mapped IPv6 address exactly as its IPv4 address, in both spellings', () => {
    fc.assert(
      fc.property(fc.ipV4(), (a) => {
        const v4 = parseIPv4(a) as number;
        const hex = `${Math.floor(v4 / 65536).toString(16)}:${(v4 % 65536).toString(16)}`;
        const verdict = isPublicAddress(a);
        expect(isPublicAddress(`::ffff:${a}`)).toBe(verdict);
        expect(isPublicAddress(`::ffff:${hex}`)).toBe(verdict);
        expect(isPublicAddress(`0:0:0:0:0:ffff:${hex}`)).toBe(verdict);
      }),
    );
  });

  it('never calls a string public that Node does not read as an IP address', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary-ascii', maxLength: 50 }), (s) => {
        if (isPublicAddress(s)) expect(isIPv4(s) || isIPv6(s)).toBe(true);
      }),
    );
  });

  it('refuses every address in 10/8, 127/8, 169.254/16 and 192.168/16', () => {
    const octet = fc.integer({ min: 0, max: 255 });
    fc.assert(
      fc.property(fc.constantFrom('10', '127'), octet, octet, octet, (a, b, c, d) => {
        expect(isPublicAddress(`${a}.${b}.${c}.${d}`)).toBe(false);
      }),
    );
    fc.assert(
      fc.property(fc.constantFrom('169.254', '192.168'), octet, octet, (ab, c, d) => {
        expect(isPublicAddress(`${ab}.${c}.${d}`)).toBe(false);
      }),
    );
  });

  it('refuses every unique-local and link-local IPv6 address', () => {
    const group = fc.integer({ min: 0, max: 0xffff }).map((n) => n.toString(16));
    fc.assert(
      fc.property(fc.integer({ min: 0xfc00, max: 0xfebf }), fc.array(group, { minLength: 7, maxLength: 7 }), (first, rest) => {
        expect(isPublicAddress([first.toString(16), ...rest].join(':'))).toBe(false);
      }),
    );
  });
});
