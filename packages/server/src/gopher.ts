/**
 * The Gopher daemon: RFC 1436 over raw TCP, as described in .kiro/steering/gopher-protocol.md.
 * One request per connection: read one line, answer, close.
 *
 * Everything a client sends is treated as hostile. Each connection is bounded in the size
 * of its request line, the time to send it, the time to take the answer, and its total
 * lifetime; connections are capped overall and per client, and each client is rate limited.
 * A request that breaks a bound gets a type 3 item where the socket still allows it.
 */
import { createServer, isIP, type Server, type Socket } from 'node:net';
import { errorMenu, parseRequest, serializeMenu } from '@gopherhole/core';
import type { Gateway } from '@gopherhole/adapter-web';
import { clientKey } from './client-address';
import type { RateLimiter } from './rate-limit';
import { wireOf } from './views';

export interface GopherLimits {
  /** Longest request line, in bytes, line ending excluded. */
  readonly maxLineBytes: number;
  /** Time from connecting to the end of the request line. */
  readonly requestTimeoutMs: number;
  /** Time to hand the whole response to a client once it is ready. */
  readonly writeTimeoutMs: number;
  /** Hard cap on a connection's life, whatever it is doing. */
  readonly lifetimeMs: number;
  /** After the response is sent, how long to wait for the client to close before dropping it. */
  readonly lingerMs: number;
  /** Bytes a client may send after its request line before it is dropped. */
  readonly maxTrailingBytes: number;
  readonly maxConnections: number;
  readonly maxConnectionsPerClient: number;
}

export const DEFAULT_GOPHER_LIMITS: GopherLimits = {
  maxLineBytes: 4096,
  requestTimeoutMs: 10_000,
  writeTimeoutMs: 30_000,
  lifetimeMs: 60_000,
  lingerMs: 2_000,
  maxTrailingBytes: 64 * 1024,
  maxConnections: 256,
  maxConnectionsPerClient: 8,
};

export interface GopherOptions {
  readonly gateway: Gateway;
  readonly limiter: RateLimiter;
  /** Expect a PROXY protocol v1 header before the request line. */
  readonly proxyProtocol: boolean;
  readonly limits?: Partial<GopherLimits>;
  /** For unexpected internal errors. Never for anything a client merely sent. */
  readonly logError?: (message: string, error: unknown) => void;
}

export interface GopherDaemon {
  readonly server: Server;
  /** Stops accepting, waits up to `graceMs` for open connections, then drops the rest. */
  close(graceMs?: number): Promise<void>;
}

/** Longest PROXY protocol v1 header, CRLF included (from the specification). */
const PROXY_HEADER_MAX = 107;

const MESSAGES = {
  busy: 'The server is busy. Try again in a minute.',
  perClient: 'Too many open connections from your address.',
  rate: 'Too many requests. Wait a little and try again.',
  timeout: 'Request timed out: send a selector and CRLF.',
  tooLong: 'Request line too long.',
  control: 'Bad request: control characters in the selector.',
  proxy: 'Bad request: expected a PROXY protocol header.',
  internal: 'The gateway could not answer this request.',
} as const;

/** C0 controls other than TAB, and DEL. CR and LF end the line before this check. */
function hasControlBytes(line: Buffer): boolean {
  for (const byte of line) if ((byte < 0x20 && byte !== 0x09) || byte === 0x7f) return true;
  return false;
}

/** A Gopher+ client adds `+`, `+<representation>`, `$` or `!` as a field after the selector. */
const GOPHER_PLUS = /^(?:\+\S*|\$|!)$/;

/** Parses `PROXY TCP4|TCP6 <src> <dst> <srcport> <dstport>` or `PROXY UNKNOWN ...`. */
function parseProxyHeader(line: string): { ok: true; address: string | undefined } | { ok: false } {
  const parts = line.split(' ');
  if (parts[0] !== 'PROXY') return { ok: false };
  if (parts[1] === 'UNKNOWN') return { ok: true, address: undefined };
  if (parts.length !== 6 || (parts[1] !== 'TCP4' && parts[1] !== 'TCP6')) return { ok: false };
  const source = parts[2] ?? '';
  if (isIP(source) !== (parts[1] === 'TCP4' ? 4 : 6)) return { ok: false };
  return { ok: true, address: source };
}

export function createGopherDaemon(options: GopherOptions): GopherDaemon {
  const limits: GopherLimits = { ...DEFAULT_GOPHER_LIMITS, ...options.limits };
  const { gateway, limiter, proxyProtocol } = options;
  const logError = options.logError ?? ((message, error) => console.error(`gopher: ${message}`, error));
  const home = { host: gateway.config.gopherHost, port: gateway.config.gopherPort };
  const sockets = new Set<Socket>();
  const perClient = new Map<string, number>();

  const handle = (socket: Socket): void => {
    sockets.add(socket);
    socket.setNoDelay(true);
    // Errors (resets, broken pipes) end in 'close', which does the clean-up.
    socket.on('error', () => {});

    let phase: 'proxy' | 'request' | 'answering' | 'done' = proxyProtocol ? 'proxy' : 'request';
    let buffer: Buffer = Buffer.alloc(0);
    /** Bytes of `buffer` already searched for a line ending. */
    let scanned = 0;
    let trailing = 0;
    let counted: string | null = null;
    const timers: NodeJS.Timeout[] = [];
    const after = (ms: number, fn: () => void) => {
      const t = setTimeout(fn, ms);
      t.unref();
      timers.push(t);
    };

    socket.once('close', () => {
      phase = 'done';
      for (const t of timers) clearTimeout(t);
      sockets.delete(socket);
      if (counted !== null) {
        const n = (perClient.get(counted) ?? 1) - 1;
        if (n <= 0) perClient.delete(counted);
        else perClient.set(counted, n);
      }
    });

    /** Sends `wire` and closes our side, bounded in time; then waits briefly for the client to close. */
    const send = (wire: string) => {
      phase = 'done';
      if (socket.destroyed || !socket.writable) {
        socket.destroy();
        return;
      }
      after(limits.writeTimeoutMs, () => socket.destroy());
      socket.end(wire, 'utf8', () => after(limits.lingerMs, () => socket.destroy()));
      // Keep reading so the client's extra bytes are drained instead of answered with a reset.
      socket.resume();
    };

    const refuse = (message: string) => send(serializeMenu(errorMenu(message, home)));

    /** Admits a client: per-client cap and rate limit. Returns false when it was refused. */
    const admit = (address: string | undefined): boolean => {
      const key = clientKey(address);
      const open = perClient.get(key) ?? 0;
      if (open >= limits.maxConnectionsPerClient) {
        refuse(MESSAGES.perClient);
        return false;
      }
      perClient.set(key, open + 1);
      counted = key;
      if (limiter.take(key) > 0) {
        refuse(MESSAGES.rate);
        return false;
      }
      return true;
    };

    const answer = async (lineBytes: Buffer) => {
      phase = 'answering';
      if (hasControlBytes(lineBytes)) {
        refuse(MESSAGES.control);
        return;
      }
      const request = parseRequest(lineBytes.toString('utf8'));
      const search = request.search !== undefined && !GOPHER_PLUS.test(request.search) ? request.search : undefined;
      let wire: string;
      try {
        const response = await gateway.resolve(request.selector, search === undefined ? {} : { search });
        wire = wireOf(response);
      } catch (error) {
        logError('resolve failed', error);
        wire = serializeMenu(errorMenu(MESSAGES.internal, home));
      }
      if (phase === 'answering') send(wire);
    };

    /** Takes complete lines off the buffer for as long as the phase wants them. */
    const consume = (atEnd: boolean) => {
      while (phase === 'proxy' || phase === 'request') {
        let end = -1;
        for (let i = scanned; i < buffer.length; i++) {
          const b = buffer[i];
          if (b === 0x0a || b === 0x0d) {
            end = i;
            break;
          }
        }
        scanned = end < 0 ? buffer.length : end;
        const max = phase === 'proxy' ? PROXY_HEADER_MAX - 2 : limits.maxLineBytes;
        if ((end < 0 && buffer.length > max) || end > max) {
          refuse(phase === 'proxy' ? MESSAGES.proxy : MESSAGES.tooLong);
          return;
        }
        // The PROXY header ends in CRLF; wait for the LF so it is not taken for an empty request.
        if (phase === 'proxy' && end >= 0 && buffer[end] === 0x0d && end + 1 >= buffer.length && !atEnd) return;
        if (end < 0) {
          if (!atEnd) return;
          // The client closed its side without a line ending: what it sent is the request.
          if (phase === 'proxy' || buffer.length === 0) {
            send('');
            return;
          }
          end = buffer.length;
        }
        const line = buffer.subarray(0, end);
        let next = end;
        if (buffer[next] === 0x0d) next++;
        if (buffer[next] === 0x0a) next++;
        buffer = buffer.subarray(next);
        scanned = 0;

        if (phase === 'proxy') {
          const header = parseProxyHeader(line.toString('latin1'));
          if (!header.ok) {
            refuse(MESSAGES.proxy);
            return;
          }
          if (!admit(header.address ?? socket.remoteAddress)) return;
          phase = 'request';
          continue;
        }
        answer(Buffer.from(line)).catch((error: unknown) => {
          logError('answer failed', error);
          socket.destroy();
        });
        return;
      }
    };

    socket.on('data', (chunk: Buffer) => {
      if (phase === 'proxy' || phase === 'request') {
        buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
        consume(false);
      } else {
        trailing += chunk.length;
        if (trailing > limits.maxTrailingBytes) socket.destroy();
      }
    });
    socket.on('end', () => {
      if (phase === 'proxy' || phase === 'request') consume(true);
    });

    after(limits.lifetimeMs, () => socket.destroy());
    after(limits.requestTimeoutMs, () => {
      if (phase === 'proxy' || phase === 'request') refuse(MESSAGES.timeout);
    });

    if (sockets.size > limits.maxConnections) {
      refuse(MESSAGES.busy);
      return;
    }
    if (!proxyProtocol) admit(socket.remoteAddress);
  };

  // allowHalfOpen: a client may close its side right after the request (`nc -N`) and
  // still receive the whole response.
  const server = createServer({ allowHalfOpen: true, pauseOnConnect: false }, (socket) => {
    try {
      handle(socket);
    } catch (error) {
      logError('connection handler failed', error);
      socket.destroy();
    }
  });
  // A backstop beyond the polite refusal above: past it the kernel connection is dropped.
  server.maxConnections = limits.maxConnections * 2;
  server.on('error', (error) => logError('server error', error));

  return {
    server,
    close(graceMs = 0) {
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
        const drop = () => {
          for (const s of sockets) s.destroy();
        };
        if (graceMs <= 0) drop();
        else setTimeout(drop, graceMs).unref();
        if (!server.listening) resolve();
      });
    },
  };
}
