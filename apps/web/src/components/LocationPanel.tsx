import { useRef, useState, type FormEvent, type Ref } from 'react';
import type { InfoView } from '@gopherhole/server/api-types';
import { describeServed, readAddress, servedHosts } from '../lib/address';
import { ncCommand } from '../lib/nc';
import { localHosts, sourceLink } from '../lib/source';

export interface LocationPanelProps {
  readonly selector: string;
  readonly search: string | undefined;
  readonly sourceUrl: string | undefined;
  readonly info: InfoView | null;
  readonly infoFailed: boolean;
  readonly onGo: (selector: string) => void;
  readonly onNotice: (text: string) => void;
  readonly inputRef: Ref<HTMLInputElement>;
}

/**
 * The request: the Gopher selector (editable like an address bar, and it also
 * takes a pasted https:// address of a served site), the netcat command that
 * sends the same request over the real protocol, and the page it came from.
 */
export function LocationPanel({
  selector,
  search,
  sourceUrl,
  info,
  infoFailed,
  onGo,
  onNotice,
  inputRef,
}: LocationPanelProps) {
  const command = info ? ncCommand(selector, search, info.gopherHost, info.gopherPort) : null;
  const [draft, setDraft] = useState<{ for: string; value: string } | null>(null);
  const [problem, setProblem] = useState<{ for: string; text: string } | null>(null);
  const value = draft !== null && draft.for === selector ? draft.value : selector;
  const error = problem !== null && problem.for === selector ? problem.text : null;
  const codeRef = useRef<HTMLElement>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = readAddress(value, servedHosts(info), window.location.origin);
    if (address.kind === 'selector') {
      setDraft(null);
      setProblem(null);
      onGo(address.selector);
      return;
    }
    const text =
      address.kind === 'not-served'
        ? `${address.host} is not served by this gateway. It serves ${info ? describeServed(info) : 'a fixed list of sites'}.`
        : address.message;
    setProblem({ for: selector, text });
  };

  const copy = async () => {
    if (command === null) return;
    try {
      await navigator.clipboard.writeText(command);
      onNotice('Copied the netcat command.');
    } catch {
      const range = document.createRange();
      if (codeRef.current) {
        range.selectNodeContents(codeRef.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      onNotice('Copying is blocked here. The command is selected; press Ctrl+C or Cmd+C.');
    }
  };

  const source = sourceLink(sourceUrl, localHosts(info));

  return (
    <section className="request" aria-label="Request">
      <form className="req-row" onSubmit={submit}>
        <label htmlFor="selector-input" className="req-label">
          Selector
        </label>
        <span className="req-value goto">
          <input
            id="selector-input"
            ref={inputRef}
            className="selector-input"
            type="text"
            value={value}
            placeholder="(empty: the root menu)"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-describedby={error === null ? 'selector-help' : 'selector-error selector-help'}
            aria-invalid={error !== null}
            onChange={(event) => {
              setDraft({ for: selector, value: event.target.value });
              setProblem(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setDraft(null);
                setProblem(null);
                event.currentTarget.blur();
              }
            }}
          />
          <button type="submit" className="btn">
            Go
          </button>
        </span>
        {error !== null ? (
          <span id="selector-error" className="req-error" role="alert">
            <span className="tag tag-err" aria-hidden="true">
              ERR
            </span>{' '}
            {error}
          </span>
        ) : null}
        <span id="selector-help" className="req-help">
          Type a selector, such as <code>demo</code>, or paste an https:// address of a served site, and press Enter.
        </span>
      </form>
      {search !== undefined ? (
        <p className="req-row">
          <span className="req-label">Search</span>
          <code className="req-value selector-text">{search}</code>
        </p>
      ) : null}
      <div className="req-row">
        <span className="req-label" id="nc-label">
          Netcat
        </span>
        <span className="req-value nc-line">
          {command !== null ? (
            <>
              <code className="nc-command" ref={codeRef} aria-labelledby="nc-label">
                <span className="prompt-sign" aria-hidden="true">
                  ${' '}
                </span>
                {command}
              </code>
              <button type="button" className="btn" onClick={() => void copy()}>
                Copy
              </button>
            </>
          ) : (
            <span className="dim">
              {infoFailed ? 'Server address unavailable: /api/info did not answer.' : 'Reading the server address…'}
            </span>
          )}
        </span>
      </div>
      {source !== null ? (
        <p className="req-row">
          <span className="req-label">Source</span>
          <span className="req-value">
            {source.local ? (
              <>
                <a href={source.href} target="_blank" rel="noopener noreferrer">
                  Open the original page
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>{' '}
                <span className="dim">
                  (the bundled synthetic site’s HTML before the gateway compiled it, at <code>{source.href}</code>)
                </span>
              </>
            ) : (
              <a href={source.href} target="_blank" rel="noopener noreferrer">
                {source.href}
                <span className="sr-only"> (the page this was compiled from, opens in a new tab)</span>
              </a>
            )}
          </span>
        </p>
      ) : null}
    </section>
  );
}
