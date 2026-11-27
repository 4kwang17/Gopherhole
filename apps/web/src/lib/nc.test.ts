import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { ncCommand, printfEscape, requestLine, shellQuote } from './nc';

describe('ncCommand', () => {
  it('matches the documented form for a plain selector', () => {
    expect(ncCommand('en.wikipedia.org/wiki/Gopher_(protocol)', undefined, 'localhost', 70)).toBe(
      "printf 'en.wikipedia.org/wiki/Gopher_(protocol)\\r\\n' | nc localhost 70",
    );
  });

  it('sends the root request as a bare CRLF', () => {
    expect(ncCommand('', undefined, 'gopher.example', 7070)).toBe("printf '\\r\\n' | nc gopher.example 7070");
  });

  it('separates a search string with a TAB', () => {
    expect(ncCommand('demo#?q', 'night ferry', 'localhost', 70)).toBe(
      "printf 'demo#?q\\tnight ferry\\r\\n' | nc localhost 70",
    );
  });

  it('escapes printf and shell metacharacters', () => {
    expect(printfEscape('Caf%C3%A9\\x')).toBe('Caf%%C3%%A9\\\\x');
    expect(shellQuote("it's")).toBe("'it'\\''s'");
    expect(ncCommand('a', undefined, 'host name', 70)).toContain("nc 'host name' 70");
  });
});

// Run the generated command through real shells, with `nc` replaced by `od`, and compare the bytes.
const shells = ['/bin/sh', '/bin/bash'].filter((shell) => existsSync(shell));

describe.skipIf(shells.length === 0)('ncCommand in a real shell', () => {
  const text = fc.string({
    unit: fc.oneof(
      fc.constantFrom('%', '\\', "'", '"', '$', '`', '!', '#', '?', '&', ' ', '-', '*', '~', '%s', '\\n', 'é', '猫'),
      fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 1 }),
    ),
    maxLength: 24,
  });

  const bytesOf = (shell: string, command: string) => {
    const piped = command.replace(/ \| nc .*$/, ' | od -An -tx1 -v');
    return execFileSync(shell, ['-c', piped], { encoding: 'utf8' }).replace(/\s+/g, '');
  };
  const hex = (value: string) => Buffer.from(value, 'utf8').toString('hex');

  for (const shell of shells) {
    it(`sends exactly the request line plus CRLF (${shell})`, () => {
      fc.assert(
        fc.property(text, fc.option(text, { nil: undefined }), (selector, search) => {
          const command = ncCommand(selector, search, 'localhost', 70);
          expect(bytesOf(shell, command)).toBe(hex(`${requestLine(selector, search)}\r\n`));
        }),
        { numRuns: 60 },
      );
    });
  }
});
