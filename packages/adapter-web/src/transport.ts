/**
 * The real network: the system resolver and an undici transport pinned to the
 * addresses the guard checked.
 *
 * Pinning: each request gets its own undici `Client` whose socket `lookup` returns only
 * the checked addresses. Node calls that `lookup` instead of DNS when it opens the
 * socket, so the address connected to is always one that passed the guard, and a DNS
 * answer that changes between check and connect cannot matter. TLS still verifies the
 * certificate against the URL's hostname, which is also sent as SNI and `Host`.
 */
import { promises as dns } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { Client } from 'undici';
import type { LookupFn, ResolvedAddress, Transport } from './upstream';

export const systemLookup: LookupFn = async (hostname) => {
  const found = await dns.lookup(hostname, { all: true, order: 'ipv4first' });
  return found.map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));
};

/** A socket `lookup` that answers with the given addresses only, whatever it is asked. */
export function pinnedLookup(addresses: readonly ResolvedAddress[]): LookupFunction {
  return (_hostname, options, callback) => {
    const wanted = options.family === 4 || options.family === 'IPv4' ? 4 : options.family === 6 || options.family === 'IPv6' ? 6 : 0;
    const usable = addresses.filter((a) => wanted === 0 || a.family === wanted);
    const first = usable[0];
    if (first === undefined) {
      const error: NodeJS.ErrnoException = new Error('no checked address for this family');
      error.code = 'ENOTFOUND';
      callback(error, '', undefined);
      return;
    }
    if (options.all) callback(null, usable.map((a) => ({ address: a.address, family: a.family })));
    else callback(null, first.address, first.family);
  };
}

export interface UndiciTransportOptions {
  /** Applies to connecting, to the headers and to each gap between body chunks. */
  readonly timeoutMs: number;
  /**
   * Certificate authority to trust instead of the system's. For tests against a local
   * server only; leave it unset in production.
   */
  readonly ca?: string;
}

export function createUndiciTransport(options: UndiciTransportOptions): Transport {
  return async (request) => {
    const url = new URL(request.url);
    if (url.protocol !== 'https:') throw new Error('HTTPS only');
    const client = new Client(url.origin, {
      connect: {
        lookup: pinnedLookup(request.addresses),
        rejectUnauthorized: true,
        timeout: options.timeoutMs,
        ...(options.ca === undefined ? {} : { ca: options.ca }),
      },
      allowH2: false,
      headersTimeout: options.timeoutMs,
      bodyTimeout: options.timeoutMs,
      pipelining: 1,
    });
    const destroy = () => {
      client.destroy().catch(() => {});
    };
    try {
      const response = await client.request({
        path: url.pathname + url.search,
        method: 'GET',
        headers: { ...request.headers },
        signal: request.signal,
      });
      return {
        status: response.statusCode,
        headers: response.headers,
        body: response.body,
        close() {
          response.body.destroy();
          destroy();
        },
      };
    } catch (error) {
      destroy();
      throw error;
    }
  };
}
