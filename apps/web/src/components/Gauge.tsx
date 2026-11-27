import { useMemo, useRef, type CSSProperties } from 'react';
import type { InspectView } from '@gopherhole/server/api-types';
import type { Api } from '../api/client';
import { LoadCache, useLoad } from '../hooks/useLoad';
import { formatBytes, formatNumber } from '../lib/format';
import { gaugeParts, menuShare, percent, rawTotal } from '../lib/gauge';
import { hostname } from '../lib/menu';
import { sourceLink } from '../lib/source';

const caches = new WeakMap<Api, LoadCache<InspectView | null>>();

function cacheFor(api: Api) {
  let cache = caches.get(api);
  if (!cache) {
    cache = new LoadCache<InspectView | null>(100);
    caches.set(api, cache);
  }
  return cache;
}

type Shown =
  | { readonly kind: 'none' }
  | { readonly kind: 'reading'; readonly view: InspectView }
  | { readonly kind: 'missing' }
  | { readonly kind: 'failed'; readonly message: string };

export interface GaugeProps {
  readonly api: Api;
  /** `ResolveView.page`: the page to measure, or null when the response is not part of a page. */
  readonly page: string | null;
  /** True while the browser is loading; the last reading stays until the next one arrives. */
  readonly pending: boolean;
  /** Pseudo-hostnames of bundled sites, from /api/info. */
  readonly locals: readonly string[];
}

/**
 * The bloat gauge: where the raw HTML's tokens went, next to the size of the
 * Gopher menu served instead. It asks `/api/inspect` only for responses that
 * name their page, so built-ins and failures cost no request.
 */
export function Gauge({ api, page, pending, locals }: GaugeProps) {
  const cache = useMemo(() => cacheFor(api), [api]);
  const load = useLoad(cache, pending ? null : page, (signal) => api.inspect(page ?? '', signal));
  const last = useRef<Shown | null>(null);
  if (!pending && page === null) last.current = { kind: 'none' };
  else if (load?.state === 'ready') last.current = load.data === null ? { kind: 'missing' } : { kind: 'reading', view: load.data };
  else if (load?.state === 'failed') last.current = { kind: 'failed', message: load.message };
  const shown = last.current;
  const updating = pending || load?.state === 'loading';

  let body;
  if (shown === null) {
    body = <p className="quiet">{pending ? 'Waiting for a page to measure.' : 'Measuring the page…'}</p>;
  } else if (shown.kind === 'none') {
    body = (
      <p className="quiet">
        No web page here. Open a site from the menu to see how its HTML splits into code, page chrome and content,
        and how small the Gopher menu is.
      </p>
    );
  } else if (shown.kind === 'missing') {
    body = <p className="quiet">The gateway has no measurements for this page.</p>;
  } else if (shown.kind === 'failed') {
    body = <p className="quiet">The page could not be measured. {shown.message}</p>;
  } else {
    body = <GaugeReading view={shown.view} locals={locals} />;
  }

  return (
    <aside className="gauge" aria-labelledby="gauge-title" aria-busy={updating}>
      <h2 id="gauge-title" className="panel-title">
        Bloat gauge
      </h2>
      {body}
    </aside>
  );
}

export function GaugeReading({ view, locals }: { view: InspectView; locals: readonly string[] }) {
  const parts = gaugeParts(view);
  const total = rawTotal(view);
  const link = sourceLink(view.url, locals);
  const rawLabel =
    `Raw HTML, estimated ${formatNumber(total)} tokens: ` +
    parts.map((p) => `${p.label.toLowerCase()} ${formatNumber(p.tokens)}`).join(', ');
  const menuLabel = `Gopher menu, estimated ${formatNumber(view.menu.tokens)} tokens, on the same scale`;

  return (
    <div className="reading">
      <p className="page-id">
        <span className="page-title">{view.title}</span>
        {link?.local === true ? (
          <>
            <span className="page-host">A synthetic site bundled with the gateway</span>
            <a className="page-original" href={link.href} target="_blank" rel="noopener noreferrer">
              Open the original page
              <span className="sr-only"> (the HTML measured here, opens in a new tab)</span>
            </a>
          </>
        ) : link !== null ? (
          <a className="page-host" href={link.href} target="_blank" rel="noopener noreferrer">
            {hostname(link.href) || link.href}
            <span className="sr-only"> (original page, opens in a new tab)</span>
          </a>
        ) : (
          <span className="page-host">{view.url}</span>
        )}
      </p>

      <div className="meter">
        <p className="meter-head">
          <span className="meter-name">Raw HTML</span>
          <span className="meter-size">{formatBytes(view.raw.bytes)}</span>
        </p>
        <div className="bar" role="img" aria-label={rawLabel}>
          {parts.map((p) =>
            p.tokens > 0 ? (
              <span key={p.key} className={`seg seg-${p.key}`} style={{ '--grow': p.tokens } as CSSProperties} />
            ) : null,
          )}
        </div>
        <p className="meter-total">
          <span className="big">{formatNumber(total)}</span> tokens, estimated
        </p>
        <dl className="legend">
          {parts.map((p) => (
            <div key={p.key} className="legend-row">
              <dt>
                <span className={`swatch seg-${p.key}`} aria-hidden="true" />
                {p.label}
              </dt>
              <dd>{formatNumber(p.tokens)}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="meter meter-menu">
        <p className="meter-head">
          <span className="meter-name">Gopher menu served instead</span>
          <span className="meter-size">{formatBytes(view.menu.bytes)}</span>
        </p>
        <div className="bar" role="img" aria-label={menuLabel}>
          <span className="seg seg-menu" style={{ '--share': percent(menuShare(view)) } as CSSProperties} />
        </div>
        <p className="meter-total">
          <span className="big">{formatNumber(view.menu.tokens)}</span> tokens, estimated
        </p>
      </div>

      <p className="note">
        Token figures are estimates from the project’s estimator (UTF-8 bytes divided by 4), not a model’s
        tokenizer. The menu is the page’s root menu; its sections open as further menus and documents.
      </p>
    </div>
  );
}
