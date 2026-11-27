import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { joinWire, splitWire } from './wire';

describe('splitWire', () => {
  it('splits a menu into fields and CRLF endings', () => {
    const wire = '1History\tpage#h\tlocalhost\t70\r\niInfo\tfake\t(NULL)\t0\r\n.\r\n';
    expect(splitWire(wire)).toEqual([
      { fields: ['1History', 'page#h', 'localhost', '70'], ending: 'CRLF' },
      { fields: ['iInfo', 'fake', '(NULL)', '0'], ending: 'CRLF' },
      { fields: ['.'], ending: 'CRLF' },
    ]);
  });

  it('keeps empty lines and a missing final line ending', () => {
    expect(splitWire('a\r\n\r\nb')).toEqual([
      { fields: ['a'], ending: 'CRLF' },
      { fields: [''], ending: 'CRLF' },
      { fields: ['b'], ending: '' },
    ]);
    expect(splitWire('')).toEqual([]);
  });

  it('loses nothing: joining the split gives the exact wire text back', () => {
    const text = fc.string({ unit: fc.constantFrom('a', 'é', '\t', '\r', '\n', '\r\n', '.', ' '), maxLength: 60 });
    fc.assert(
      fc.property(text, (wire) => {
        expect(joinWire(splitWire(wire))).toBe(wire);
      }),
    );
  });
});
