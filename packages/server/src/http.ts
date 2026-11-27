/**
 * The HTTP server: the JSON API for the web client, the MCP endpoint, the demo site's
 * original pages, the benchmark files, and the built web client. Routes are listed in
 * .kiro/steering/api.md; JSON shapes are in api-types.ts.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { errorMenu, MIN_BUDGET_TOKENS } from '@gopherhole/core';
import type { Gateway, LocalSite } from '@gopherhole/adapter-web';
import type { ApiError, ResolveView } from './api-types';
import type { AgentTools } from './agent-tools';
import { clientKey, requestAddress } from './client-address';
import { handleMcp } from './mcp';
import type { RateLimiter } from './rate-limit';
import { BASE_HEADERS, clientCsp, DEMO_CSP, inlineScriptHashes, LOCKED_CSP, SANDBOX_CSP, setHeaders } from './security';
import { contentTypeOf, openInside, readTextInside, safeSegments } from './static-files';
import { DEMO_PREFIX, infoView, inspectView, resolveView } from './views';

export interface HttpOptions {
  readonly gateway: Gateway;
  readonly tools: AgentTools;
  readonly limiter: RateLimiter;
  readonly trustProxy: boolean;
  /** The bundled demo site, served at `/demo/`. */
  readonly demo: LocalSite;
  /** Built web client (`apps/web/dist`). */
  readonly webRoot: string;
  /** `bench/results`. */
  readonly benchRoot: string;
  readonly logError?: (message: string, error: unknown) => void;
}

/** Longest request target accepted, in bytes. */
export const MAX_URL_BYTES = 8192;
/** Longest `selector` parameter, in UTF-8 bytes. Longer targets than a person would type. */
export const MAX_SELECTOR_BYTES = 2048;
/** Longest `search` parameter, in UTF-8 bytes. The gateway itself stops at 256 characters. */
export const MAX_SEARCH_BYTES = 1024;
/** Largest replay file served. */
const MAX_REPLAY_BYTES = 32 * 1024 * 1024;

const NOT_BUILT =
  'The Gopherhole web client has not been built.\n\n' +
  'Run `npm run build` at the repository root, then reload this page.\n' +
  'During development, `npm run dev` serves the client on the Vite port instead.\n\n' +
  'The API (/api/info), the MCP endpoint (/mcp), the demo site (/demo/) and the Gopher port work without it.\n';

class BadRequest extends Error {}

function sendJson(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(json)),
    'Cache-Control': 'no-store',
    'Content-Security-Policy': LOCKED_CSP,
    ...extra,
  });
  res.end(json);
}

function sendError(res: ServerResponse, status: number, error: string, extra: Record<string, string> = {}): void {
  const body: ApiError = { error };
  sendJson(res, status, body, extra);
}

function sendText(res: ServerResponse, status: number, text: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(text)),
    'Cache-Control': 'no-store',
    'Content-Security-Policy': LOCKED_CSP,
    ...extra,
  });
  res.end(text);
}

/** One query parameter; a repeated one is bad input. */
function param(query: URLSearchParams, name: string): string | undefined {
  const all = query.getAll(name);
  if (all.length > 1) throw new BadRequest(`The ${name} parameter is given more than once.`);
  return all[0];
}

function selectorParam(query: URLSearchParams): string {
  const selector = param(query, 'selector') ?? '';
  if (Buffer.byteLength(selector) > MAX_SELECTOR_BYTES) {
    throw new BadRequest(`The selector is longer than ${MAX_SELECTOR_BYTES} bytes.`);
  }
  return selector;
}

function maxTokensParam(query: URLSearchParams): number | undefined {
  const raw = param(query, 'max_tokens');
  if (raw === undefined || raw === '') return undefined;
  if (!/^\d{1,9}$/.test(raw) || Number(raw) < MIN_BUDGET_TOKENS) {
    throw new BadRequest(`max_tokens must be an integer of at least ${MIN_BUDGET_TOKENS}.`);
  }
  return Number(raw);
}

export interface HttpServer {
  readonly server: Server;
  close(graceMs?: number): Promise<void>;
}

export function createHttpServer(options: HttpOptions): HttpServer {
  const { gateway, tools, limiter, trustProxy, demo, webRoot, benchRoot } = options;
  const logError = options.logError ?? ((message, error) => console.error(`http: ${message}`, error));
  const home = { host: gateway.config.gopherHost, port: gateway.config.gopherPort };

  /** `selector` as the gateway should see it: a URL of a served site becomes its selector. */
  const toGatewaySelector = (selector: string): { selector: string } | { notServed: string } => {
    const trimmed = selector.trim();
    if (!/^https?:\/\//i.test(trimmed)) return { selector };
    const served = gateway.toSelector(trimmed);
    if (served !== null) return { selector: served };
    let host = 'that address';
    try {
      host = new URL(trimmed).hostname.slice(0, 60) || host;
    } catch {
      // keep the generic name
    }
    return { notServed: host };
  };

  const apiResolve = async (res: ServerResponse, query: URLSearchParams) => {
    const selector = selectorParam(query);
    const search = param(query, 'search');
    if (search !== undefined && Buffer.byteLength(search) > MAX_SEARCH_BYTES) {
      throw new BadRequest(`The search text is longer than ${MAX_SEARCH_BYTES} bytes.`);
    }
    const maxTokens = maxTokensParam(query);
    const target = toGatewaySelector(selector);
    if ('notServed' in target) {
      const view: ResolveView = resolveView({
        kind: 'menu',
        selector: selector.trim(),
        menu: errorMenu(`The gateway does not serve ${target.notServed}.`, home),
      });
      sendJson(res, 200, view);
      return;
    }
    const response = await gateway.resolve(target.selector, {
      ...(search === undefined ? {} : { search }),
      ...(maxTokens === undefined ? {} : { maxTokens }),
    });
    sendJson(res, 200, resolveView(response));
  };

  const apiInspect = async (res: ServerResponse, query: URLSearchParams) => {
    const target = toGatewaySelector(selectorParam(query));
    const inspection = 'selector' in target ? await gateway.inspect(target.selector) : null;
    if (inspection === null) {
      sendError(res, 404, 'That selector is not a page the gateway can fetch.');
      return;
    }
    sendJson(res, 200, inspectView(inspection));
  };

  const apiReplay = async (res: ServerResponse) => {
    const text = await readTextInside(benchRoot, ['replay.json'], MAX_REPLAY_BYTES);
    if (text === null) {
      sendError(res, 404, 'No benchmark runs are recorded yet.');
      return;
    }
    if (text === 'too-large') {
      sendError(res, 500, 'The replay file is too large to serve.');
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      sendError(res, 500, 'The replay file is not valid JSON.');
      return;
    }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      sendError(res, 500, 'The replay file does not hold a replay.');
      return;
    }
    sendJson(res, 200, data, { 'Cache-Control': 'no-cache' });
  };

  const serveDemo = (res: ServerResponse, pathAndQuery: string) => {
    let answer: { status: number; html: string };
    try {
      const result = demo.fetch(pathAndQuery);
      if (result instanceof Promise) throw new Error('the demo site answered asynchronously');
      answer = result;
    } catch (error) {
      logError('demo site failed', error);
      sendText(res, 500, 'The demo site could not render this page.\n');
      return;
    }
    const status = Number.isInteger(answer.status) && answer.status >= 200 && answer.status <= 599 ? answer.status : 500;
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(answer.html)),
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': DEMO_CSP,
      // A synthetic news site: keep it out of search engines.
      'X-Robots-Tag': 'noindex, nofollow',
    });
    res.end(answer.html);
  };

  const streamFile = async (
    res: ServerResponse,
    file: NonNullable<Awaited<ReturnType<typeof openInside>>>,
    headers: Record<string, string>,
    method: string,
  ) => {
    res.writeHead(200, { 'Content-Type': contentTypeOf(file.path), 'Content-Length': String(file.size), ...headers });
    if (method === 'HEAD') {
      await file.handle.close();
      res.end();
      return;
    }
    await pipeline(file.handle.createReadStream({ autoClose: true }), res);
  };

  const serveBench = async (res: ServerResponse, rest: string, method: string) => {
    const segments = safeSegments(rest);
    const file = segments === null || segments.length === 0 ? null : await openInside(benchRoot, segments);
    if (file === null) {
      sendText(res, 404, 'Not found.\n');
      return;
    }
    await streamFile(res, file, { 'Cache-Control': 'no-cache', 'Content-Security-Policy': SANDBOX_CSP }, method);
  };

  /** A page of the built client, with the policy that admits exactly its inline scripts. */
  const sendPage = async (res: ServerResponse, segments: readonly string[], method: string): Promise<boolean> => {
    const html = await readTextInside(webRoot, segments, 1024 * 1024);
    if (html === null || html === 'too-large') return false;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(html)),
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': clientCsp(inlineScriptHashes(html)),
    });
    res.end(method === 'HEAD' ? undefined : html);
    return true;
  };

  const serveClient = async (res: ServerResponse, path: string, method: string) => {
    const segments = safeSegments(path);
    if (segments === null) {
      sendText(res, 404, 'Not found.\n');
      return;
    }
    if (segments.length > 0) {
      const last = segments[segments.length - 1] ?? '';
      if (last.toLowerCase().endsWith('.html')) {
        if (await sendPage(res, segments, method)) return;
      } else {
        const file = await openInside(webRoot, segments);
        if (file !== null) {
          // Vite puts content-hashed files under assets/: they never change.
          const hashed = segments[0] === 'assets';
          await streamFile(
            res,
            file,
            {
              'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
              'Content-Security-Policy': SANDBOX_CSP,
            },
            method,
          );
          return;
        }
      }
      // A missing file with an extension is a 404 (a missing script must not get HTML);
      // anything else is a route of the client, which index.html handles.
      if (/\.[A-Za-z0-9]+$/.test(last) && last !== 'index.html') {
        sendText(res, 404, (await hasClient()) ? 'Not found.\n' : NOT_BUILT);
        return;
      }
    }
    if (!(await sendPage(res, ['index.html'], method))) sendText(res, 503, NOT_BUILT);
  };

  const hasClient = async (): Promise<boolean> => {
    const file = await openInside(webRoot, ['index.html']);
    await file?.handle.close();
    return file !== null;
  };

  const route = async (req: IncomingMessage, res: ServerResponse) => {
    const method = req.method ?? 'GET';
    const target = req.url ?? '/';
    if (Buffer.byteLength(target) > MAX_URL_BYTES) {
      sendText(res, 414, 'URI too long.\n');
      return;
    }
    if (!target.startsWith('/') || target.startsWith('//')) {
      sendText(res, 400, 'Bad request.\n');
      return;
    }
    const q = target.indexOf('?');
    const path = q < 0 ? target : target.slice(0, q);
    const rawQuery = q < 0 ? '' : target.slice(q + 1);
    // `#` never reaches a server from a browser; drop it if a client sent one anyway.
    const query = new URLSearchParams(rawQuery.split('#')[0]);

    if (path === '/healthz') {
      if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed(res, 'GET, HEAD');
      sendText(res, 200, 'ok\n');
      return;
    }

    const isMcp = path === '/mcp';
    const isApi = path.startsWith('/api/');
    const isDemo = path === '/demo' || path.startsWith(DEMO_PREFIX);
    const isBench = path.startsWith('/bench/');
    if (isMcp || isApi || isDemo || isBench) {
      const wait = limiter.take(clientKey(requestAddress(req.socket.remoteAddress, req.headers['x-forwarded-for'], trustProxy)));
      if (wait > 0) {
        sendError(res, 429, 'Too many requests. Wait a little and try again.', { 'Retry-After': String(wait) });
        return;
      }
    }

    if (isMcp) {
      await handleMcp(req, res, tools);
      return;
    }
    if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed(res, 'GET, HEAD');

    if (isApi) {
      switch (path) {
        case '/api/info':
          sendJson(res, 200, infoView(gateway));
          return;
        case '/api/resolve':
          await apiResolve(res, query);
          return;
        case '/api/inspect':
          await apiInspect(res, query);
          return;
        case '/api/replay':
          await apiReplay(res);
          return;
        default:
          sendError(res, 404, 'No such API route.');
          return;
      }
    }
    if (isDemo) {
      if (path === '/demo') {
        res.writeHead(301, { Location: `${DEMO_PREFIX}${rawQuery === '' ? '' : `?${rawQuery}`}`, 'Content-Length': '0' });
        res.end();
        return;
      }
      serveDemo(res, target.slice(DEMO_PREFIX.length - 1));
      return;
    }
    if (isBench) {
      if (!path.startsWith('/bench/results/')) {
        sendText(res, 404, 'Not found.\n');
        return;
      }
      await serveBench(res, path.slice('/bench/results/'.length), method);
      return;
    }
    await serveClient(res, path, method);
  };

  const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000, keepAliveTimeout: 5_000 }, (req, res) => {
    setHeaders(res, BASE_HEADERS);
    if (trustProxy && req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    route(req, res).catch((error: unknown) => {
      if (error instanceof BadRequest) {
        if (!res.headersSent) sendError(res, 400, error.message);
        else res.destroy();
        return;
      }
      // A client that went away mid-stream is not an error worth logging.
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== 'ERR_STREAM_PREMATURE_CLOSE' && code !== 'ECONNRESET' && code !== 'EPIPE') logError('request failed', error);
      if (!res.headersSent) sendError(res, 500, 'The server could not answer this request.');
      else res.destroy();
    });
  });
  server.maxHeadersCount = 64;
  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    else socket.destroy();
  });
  server.on('error', (error) => logError('server error', error));

  return {
    server,
    close(graceMs = 0) {
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
        if (graceMs <= 0) server.closeAllConnections();
        else setTimeout(() => server.closeAllConnections(), graceMs).unref();
        if (!server.listening) resolve();
      });
    },
  };
}

function methodNotAllowed(res: ServerResponse, allow: string): void {
  sendError(res, 405, 'Method not allowed.', { Allow: allow });
}
