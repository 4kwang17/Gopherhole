/** Builds a gateway on fakes, and checks the shape of failures. */
import { expect } from 'vitest';
import { createGateway, type GatewayTuning } from '../gateway';
import type { GatewayConfig, GatewayResponse } from '../types';
import type { Transport } from '../upstream';
import { fakeClock, fakeCore, fakeNet, TEST_CONFIG } from './fakes';

export interface SetupOptions {
  readonly config?: Partial<GatewayConfig>;
  readonly tuning?: Partial<GatewayTuning>;
  /** Wraps the fake transport, to delay or observe requests. */
  readonly transport?: (base: Transport) => Transport;
}

export function setup(options: SetupOptions = {}) {
  const net = fakeNet();
  const clock = fakeClock();
  const gateway = createGateway(
    { ...TEST_CONFIG, ...options.config },
    {
      now: clock.now,
      setTimer: clock.setTimer,
      lookup: net.lookup,
      transport: options.transport ? options.transport(net.transport) : net.transport,
      core: fakeCore,
      ...(options.tuning === undefined ? {} : { tuning: options.tuning }),
    },
  );
  return { net, clock, gateway };
}

/**
 * Asserts a failure as the contract wants it: a menu holding a type 3 item with a short,
 * readable reason and no internal detail. Returns the reason.
 */
export function expectFailure(response: GatewayResponse, reason?: RegExp): string {
  expect(response.kind).toBe('menu');
  if (response.kind !== 'menu') return '';
  const errors = response.menu.items.filter((i) => i.type === '3');
  expect(errors.length).toBeGreaterThanOrEqual(1);
  const display = errors[0]?.display ?? '';
  expect(Array.from(display).length).toBeLessThan(70);
  expect(display).not.toMatch(/[\t\r\n\0]/);
  expect(display).not.toMatch(/\bat \S+ \(|Error:|ECONN|ENOTFOUND|UND_ERR|undefined|\[object/);
  expect(display.length).toBeGreaterThan(5);
  if (reason) expect(display).toMatch(reason);
  return display;
}

export function pageUrls(net: { requests: { url: string }[] }): string[] {
  return net.requests.map((r) => r.url).filter((u) => !u.endsWith('/robots.txt'));
}
