/**
 * Starts the real server in-process for integration tests: 127.0.0.1, ephemeral ports,
 * the demo site as the only site, so nothing leaves the machine.
 */
import { connect } from 'node:net';
import { startServer, type RunningServer, type StartOptions } from '../app';
import type { ServerConfig } from '../config';

/** The public Gopher port written into menus in tests. Deliberately not the listening port. */
export const PUBLIC_PORT = 7070;

export interface ConfigOverrides {
  readonly gopher?: Partial<ServerConfig['gopher']>;
  readonly http?: Partial<ServerConfig['http']>;
}

export function testConfig(overrides: ConfigOverrides = {}): ServerConfig {
  return {
    bindAddress: '127.0.0.1',
    gopher: { port: 0, publicHost: 'localhost', publicPort: PUBLIC_PORT, rateLimit: 0, proxyProtocol: false, ...overrides.gopher },
    http: { port: 0, rateLimit: 0, trustProxy: false, ...overrides.http },
    sites: [],
    userAgent: 'Gopherhole/test',
  };
}

export interface TestServer extends RunningServer {
  readonly gopherPort: number;
  readonly base: string;
}

/** Collects what `logError` receives so a test can assert that nothing unexpected was logged. */
export function errorLog() {
  const entries: { message: string; error: unknown }[] = [];
  return { entries, logError: (message: string, error: unknown) => void entries.push({ message, error }) };
}

export async function startTestServer(overrides: ConfigOverrides = {}, options: StartOptions = {}): Promise<TestServer> {
  const running = await startServer(testConfig(overrides), options);
  return { ...running, close: running.close, gopherPort: running.gopher.port, base: `http://127.0.0.1:${running.http.port}` };
}

export interface GopherExchange {
  /** Everything the server sent before the connection closed. */
  readonly text: string;
  readonly bytes: Buffer;
}

export interface ExchangeOptions {
  /** Half-close after sending, as `nc -N` does. */
  readonly end?: boolean;
  /** Give up after this long. Default 5 s. */
  readonly timeoutMs?: number;
}

/** Connects, sends `payload` (nothing for `null`), and collects the answer until the server closes. */
export function gopherExchange(port: number, payload: string | Buffer | readonly (string | Buffer)[] | null, options: ExchangeOptions = {}): Promise<GopherExchange> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`no close within ${options.timeoutMs ?? 5000} ms; got ${JSON.stringify(Buffer.concat(chunks).toString('utf8').slice(0, 200))}`));
    }, options.timeoutMs ?? 5000);
    socket.on('connect', () => {
      const parts = payload === null ? [] : Array.isArray(payload) ? payload : [payload];
      for (const part of parts) socket.write(part as string | Buffer);
      if (options.end) socket.end();
    });
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(timer);
      const bytes = Buffer.concat(chunks);
      resolve({ bytes, text: bytes.toString('utf8') });
    });
  });
}

/** Shorthand: one request line, CRLF added. */
export async function gopherGet(port: number, selector: string, search?: string): Promise<string> {
  const line = search === undefined ? selector : `${selector}\t${search}`;
  return (await gopherExchange(port, `${line}\r\n`)).text;
}
