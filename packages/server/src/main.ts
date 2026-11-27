/**
 * Entry point: `npm start` (the bundle in dist/) or `npm run dev` (tsx, watch mode).
 * Reads the configuration from the environment, starts the Gopher and HTTP listeners,
 * and shuts both down cleanly on SIGTERM or SIGINT.
 */
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { startServer } from './app';
import { loadConfig } from './config';

const GRACE_MS = 5_000;

/**
 * Loads `.env` from the repository root when there is one. Both src/main.ts and the
 * bundle in dist/ sit three levels below the root. Variables already set in the
 * environment win, and a missing file is not an error.
 */
function loadDotEnv(): void {
  try {
    process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
  } catch {
    // No .env: the environment is used as it is.
  }
}

function where(address: AddressInfo): string {
  return address.family === 'IPv6' ? `[${address.address}]:${address.port}` : `${address.address}:${address.port}`;
}

async function main(): Promise<void> {
  loadDotEnv();
  const loaded = loadConfig(process.env);
  if (!loaded.ok) {
    console.error('gopherhole: invalid configuration (see .env.example):');
    for (const error of loaded.errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  const { config } = loaded;

  let running: Awaited<ReturnType<typeof startServer>>;
  try {
    running = await startServer(config);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === 'EADDRINUSE' || code === 'EACCES') {
      console.error(`gopherhole: could not listen: ${(error as Error).message}. Set GOPHER_PORT or PORT to a free port.`);
    } else if (error instanceof TypeError || error instanceof RangeError) {
      // createGateway rejects a configuration it cannot use, with a readable message.
      console.error(`gopherhole: invalid configuration: ${error.message}`);
    } else {
      console.error('gopherhole: could not start:', error);
    }
    process.exit(1);
  }

  const { publicHost, publicPort } = config.gopher;
  const sites = running.gateway.config.sites.map((s) => s.host);
  console.log(
    `gopherhole: gopher listening on ${where(running.gopher)}, menus point to ${publicHost}:${publicPort}` +
      `${config.gopher.proxyProtocol ? ', expecting PROXY protocol v1' : ''}`,
  );
  console.log(
    `gopherhole: http listening on ${where(running.http)} (web client, /api, /mcp, /demo/), ` +
      `sites: demo${sites.length > 0 ? `, ${sites.join(', ')}` : ''}`,
  );

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) {
      console.error(`gopherhole: ${signal} again, exiting now`);
      process.exit(1);
    }
    stopping = true;
    console.log(`gopherhole: ${signal} received, closing (up to ${GRACE_MS / 1000} s for open requests)`);
    running.close(GRACE_MS).then(
      () => process.exit(0),
      (error: unknown) => {
        console.error('gopherhole: error while closing:', error);
        process.exit(1);
      },
    );
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  // Logged, not fatal: a stray rejection in one request must not take the service down.
  console.error('gopherhole: unhandled rejection:', reason);
});

void main();
