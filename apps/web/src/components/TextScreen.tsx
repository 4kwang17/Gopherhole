import type { CSSProperties, Ref } from 'react';
import { splitWire } from '../lib/wire';

/** A Gopher text document (type 0), shown line for line. */
export function TextScreen({ lines, ref }: { lines: readonly string[]; ref?: Ref<HTMLPreElement> }) {
  return (
    <pre className="doc reveal" ref={ref} tabIndex={-1} aria-label="Text document">
      {lines.map((line, index) => (
        <span className="line" key={index} style={{ '--i': index } as CSSProperties}>
          {line === '' ? ' ' : line}
        </span>
      ))}
    </pre>
  );
}

const ENDINGS = { CRLF: '\\r\\n', LF: '\\n', CR: '\\r', '': '' } as const;

/**
 * The exact text a Gopher client receives. TAB and line endings are drawn as
 * `\t` and `\r\n`, the same notation as the printf command beside it.
 */
export function WireScreen({ wire }: { wire: string }) {
  const lines = splitWire(wire);
  return (
    <pre className="wire reveal" tabIndex={-1} aria-label="Wire text">
      {lines.map((line, index) => (
        <span className="line" key={index} style={{ '--i': index } as CSSProperties}>
          {line.fields.map((field, f) => (
            <span key={f}>
              {f > 0 ? (
                <span className="ctl">
                  \t
                </span>
              ) : null}
              {field}
            </span>
          ))}
          {line.ending === '' ? null : (
            <span className="ctl">
              {ENDINGS[line.ending]}
            </span>
          )}
        </span>
      ))}
    </pre>
  );
}
