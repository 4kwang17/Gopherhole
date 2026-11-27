/**
 * Builds the gateway and starts both listeners: Gopher over TCP and HTTP.
 * `main.ts` calls it with the configuration from the environment; tests call it with
 * port 0 on 127.0.0.1.
 */
import type { AddressInfo, Server as NetServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createGateway, type Gateway, type GatewayDeps } from '@gopherhole/adapter-web';
import { demoSite } from '@gopherhole/demo-site';
import { createAgentTools } from './agent-tools';
import type { ServerConfig } from './config';
import { DEMO_HOST } from './config';
import { createGopherDaemon, type GopherLimits } from './gopher';
import { createHttpServer } from './http';
import { createRateLimiter } from './rate-limit';

/** The repository root: this file sits in packages/server/src, and the bundle in packages/server/dist. */
const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export const DEFAULT_WEB_ROOT = `${REPO_ROOT}apps/web/dist`;
export const DEFAULT_BENCH_ROOT = `${REPO_ROOT}bench/results`;

export interface StartOptions {
  readonly webRoot?: string;
  readonly benchRoot?: string;
  readonly gopherLimits?: Partial<GopherLimits>;
  /** Clock for the rate limiters. Default `Date.now`. */
  readonly now?: () => number;
  /** Passed to `createGateway`. Tests use it to keep everything off the network. */
  readonly gatewayDeps?: GatewayDeps;
  readonly logError?: (message: string, error: unknown) => void;
}

export interface RunningServer {
  readonly gateway: Gateway;
  readonly gopher: AddressInfo;
  readonly http: AddressInfo;
  /** Stops both listeners. Open connections get `graceMs` to finish, then are dropped. */
  close(graceMs?: number): Promise<void>;
}

function listen(server: NetServer, port: number, host: string | undefined): Promise<AddressInfo> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once('error', onError);
    server.listen({ port, ...(host === undefined ? {} : { host }) }, () => {
      server.off('error', onError);
      resolve(server.address() as AddressInfo);
    });
  });
}

export async function startServer(config: ServerConfig, options: StartOptions = {}): Promise<RunningServer> {
  const gateway = createGateway(
    {
      sites: config.sites,
      localSites: { [DEMO_HOST]: demoSite },
      gopherHost: config.gopher.publicHost,
      gopherPort: config.gopher.publicPort,
      userAgent: config.userAgent,
    },
    options.gatewayDeps,
  );
  const tools = createAgentTools(gateway);
  const now = options.now ?? Date.now;

  const gopher = createGopherDaemon({
    gateway,
    limiter: createRateLimiter({ perMinute: config.gopher.rateLimit, now }),
    proxyProtocol: config.gopher.proxyProtocol,
    ...(options.gopherLimits === undefined ? {} : { limits: options.gopherLimits }),
    ...(options.logError === undefined ? {} : { logError: options.logError }),
  });
  const http = createHttpServer({
    gateway,
    tools,
    limiter: createRateLimiter({ perMinute: config.http.rateLimit, now }),
    trustProxy: config.http.trustProxy,
    demo: demoSite,
    webRoot: options.webRoot ?? DEFAULT_WEB_ROOT,
    benchRoot: options.benchRoot ?? DEFAULT_BENCH_ROOT,
    ...(options.logError === undefined ? {} : { logError: options.logError }),
  });

  let gopherAddress: AddressInfo;
  let httpAddress: AddressInfo;
  try {
    gopherAddress = await listen(gopher.server, config.gopher.port, config.bindAddress);
    httpAddress = await listen(http.server, config.http.port, config.bindAddress);
  } catch (error) {
    await Promise.all([gopher.close(), http.close()]);
    throw error;
  }

  return {
    gateway,
    gopher: gopherAddress,
    http: httpAddress,
    async close(graceMs = 0) {
      await Promise.all([gopher.close(graceMs), http.close(graceMs)]);
    },
  };
}
