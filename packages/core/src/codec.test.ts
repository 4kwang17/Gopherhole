import { describe, expect, it } from 'vitest';
import {
  clampDisplay,
  estimateTokens,
  formatMenuCompact,
  parseMenu,
  parseRequest,
  parseText,
  sanitizeField,
  serializeMenu,
  serializeText,
  LIMITS,
  type Menu,
} from './index';
import { codePointLength } from './sanitize';

const item = (type: string, display: string, selector = '', host = 'h.example', port = 70) => ({
  type,
  display,
  selector,
  host,
  port,
});

describe('sanitizeField and clampDisplay', () => {
  it('removes TAB, CR, LF and NUL and nothing else', () => {
    expect(sanitizeField('a\tb\rc\nd\0e f.\u{1F600}')).toBe('abcde f.\u{1F600}');
  });

  it('keeps a short display as it is', () => {
    expect(clampDisplay('x'.repeat(69))).toBe('x'.repeat(69));
  });

  it('cuts a long display to 69 code points ending in an ellipsis', () => {
    const out = clampDisplay('word '.repeat(30));
    expect(codePointLength(out)).toBeLessThan(LIMITS.displayCodePoints);
    expect(out.endsWith('\u{2026}')).toBe(true);
    expect(out.endsWith(' \u{2026}')).toBe(false);
  });

  it('never splits a surrogate pair', () => {
    const out = clampDisplay('\u{1F600}'.repeat(100));
    expect(codePointLength(out)).toBe(69);
    expect(out.slice(0, -1)).toBe('\u{1F600}'.repeat(68));
  });
});

describe('estimateTokens', () => {
  it('is ceil(utf8 bytes / 4)', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
    expect(estimateTokens('\u{E9}')).toBe(1); // 2 bytes
    expect(estimateTokens('漢字')).toBe(2); // 6 bytes
    expect(estimateTokens('\u{1F600}\u{1F600}')).toBe(2); // 8 bytes
    expect(estimateTokens('\uD800')).toBe(1); // a lone surrogate is written as U+FFFD, 3 bytes
  });
});

describe('serializeMenu and parseMenu', () => {
  it('writes the RFC 1436 line format and the terminator', () => {
    const menu: Menu = { items: [item('0', 'About internet Gopher', 'Stuff:About us', 'rawBits.micro.umn.edu', 70)] };
    expect(serializeMenu(menu)).toBe('0About internet Gopher\tStuff:About us\trawBits.micro.umn.edu\t70\r\n.\r\n');
  });

  it('parses the example menu from RFC 1436 section 3', () => {
    const wire =
      '0About internet Gopher\tStuff:About us\trawBits.micro.umn.edu\t70\r\n' +
      '1Around University of Minnesota\tZ,5692,AUM\tunderdog.micro.umn.edu\t70\r\n' +
      '1Courses, Schedules, Calendars\t\tevents.ais.umn.edu\t9120\r\n' +
      '.\r\n';
    const menu = parseMenu(wire);
    expect(menu.items).toHaveLength(3);
    expect(menu.items[2]).toEqual(item('1', 'Courses, Schedules, Calendars', '', 'events.ais.umn.edu', 9120));
  });

  it('an empty menu is just the terminator', () => {
    expect(serializeMenu({ items: [] })).toBe('.\r\n');
    expect(parseMenu('.\r\n')).toEqual({ items: [] });
  });

  it('strips forbidden characters on the way out, so page text cannot add lines', () => {
    const wire = serializeMenu({ items: [item('i', 'evil\r\n1Forged\tsel\thost\t70', 'a\tb', 'h\0st')] });
    expect(wire.split('\r\n')).toHaveLength(3);
    expect(parseMenu(wire).items).toEqual([item('i', 'evil1Forgedselhost70', 'ab', 'hst')]);
  });

  it('writes exactly one type character and a valid port', () => {
    const wire = serializeMenu({ items: [item('', 'x', 's', 'h', -1), item('17', 'y', 's', 'h', 70000), item('1', 'z', 's', 'h', Number.NaN)] });
    expect(wire).toBe('ix\ts\th\t0\r\n1y\ts\th\t0\r\n1z\ts\th\t0\r\n.\r\n');
  });

  it('is tolerant: bare LF, extra fields, missing fields, no terminator', () => {
    const wire = '1Dir\t/d\thost.example\t70\t+\nhLink\tURL:https://x.example/\thost.example\t70\niJust text\n\n0Doc\t/doc';
    expect(parseMenu(wire).items).toEqual([
      item('1', 'Dir', '/d', 'host.example', 70),
      item('h', 'Link', 'URL:https://x.example/', 'host.example', 70),
      item('i', 'Just text', '', '', 0),
      item('0', 'Doc', '/doc', '', 0),
    ]);
  });

  it('stops at the terminator and ignores what follows', () => {
    expect(parseMenu('1A\ta\th\t70\r\n.\r\n1B\tb\th\t70\r\n').items).toHaveLength(1);
  });

  it('keeps an astral type character whole', () => {
    expect(parseMenu(serializeMenu({ items: [item('\u{1F600}', 'd')] })).items[0]?.type).toBe('\u{1F600}');
  });

  it('reads a bad port as 0', () => {
    expect(parseMenu('1A\ta\th\tseventy\r\n1B\tb\th\t99999\r\n').items.map((i) => i.port)).toEqual([0, 0]);
  });
});

describe('serializeText and parseText', () => {
  it('dot-stuffs lines that start with a dot, including a lone dot', () => {
    expect(serializeText({ lines: ['.', '..', '.env', 'a.'] })).toBe('..\r\n...\r\n..env\r\na.\r\n.\r\n');
    expect(parseText('..\r\n...\r\n..env\r\na.\r\n.\r\n')).toEqual({ lines: ['.', '..', '.env', 'a.'] });
  });

  it('keeps an empty document and a document of one empty line apart', () => {
    expect(serializeText({ lines: [] })).toBe('.\r\n');
    expect(serializeText({ lines: [''] })).toBe('\r\n.\r\n');
    expect(parseText('.\r\n')).toEqual({ lines: [] });
    expect(parseText('\r\n.\r\n')).toEqual({ lines: [''] });
  });

  it('splits a line holding CR or LF instead of letting it end the document', () => {
    const wire = serializeText({ lines: ['a\r\n.\r\nb', 'c\rd'] });
    expect(wire).toBe('a\r\n..\r\nb\r\nc\r\nd\r\n.\r\n');
  });

  it('is tolerant: bare LF, no terminator, a single leading dot left by a server that did not stuff', () => {
    expect(parseText('one\ntwo\n.hidden\n')).toEqual({ lines: ['one', 'two', '.hidden'] });
    expect(parseText('partial line')).toEqual({ lines: ['partial line'] });
    expect(parseText('')).toEqual({ lines: [] });
  });
});

describe('parseRequest', () => {
  it('reads the selector up to the first TAB or line end', () => {
    expect(parseRequest('\r\n')).toEqual({ selector: '' });
    expect(parseRequest('')).toEqual({ selector: '' });
    expect(parseRequest('en.wiki.example/wiki/Gopher\r\n')).toEqual({ selector: 'en.wiki.example/wiki/Gopher' });
    expect(parseRequest('page#?q\tlighthouse keepers\r\n')).toEqual({ selector: 'page#?q', search: 'lighthouse keepers' });
    expect(parseRequest('sel\t\r\n')).toEqual({ selector: 'sel', search: '' });
    expect(parseRequest('sel\tterms\t+\r\n')).toEqual({ selector: 'sel', search: 'terms' });
    expect(parseRequest('sel\nextra')).toEqual({ selector: 'sel' });
  });
});

describe('formatMenuCompact', () => {
  const home = { host: 'gw.example', port: 70 };
  const menu: Menu = {
    items: [
      { type: 'i', display: 'Title', selector: 'fake', host: '(NULL)', port: 0 },
      { type: '1', display: 'Section', selector: 'p#s', host: 'gw.example', port: 70 },
      { type: '1', display: 'Elsewhere', selector: '/x', host: 'other.example', port: 70 },
      { type: 'h', display: 'Out', selector: 'URL:https://o.example/', host: 'gw.example', port: 70 },
    ],
  };

  it('drops the constant fields', () => {
    expect(formatMenuCompact(menu, home)).toBe(
      'iTitle\n1Section\tp#s\n1Elsewhere\t/x\tother.example\t70\nhOut\tURL:https://o.example/',
    );
  });

  it('is never longer than the wire form', () => {
    expect(formatMenuCompact(menu, home).length).toBeLessThan(serializeMenu(menu).length);
    expect(formatMenuCompact({ items: [] }, home)).toBe('');
  });
});
