import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { clientKey, requestAddress } from './client-address';
import { createRateLimiter } from './rate-limit';
import { inlineScriptHashes } from './security';
import { safeSegments } from './static-files';
import { publicUrl } from './views';

describe('createRateLimiter', () => {
  it('allows a minute of requests at once, then refills steadily', () => {
    let now = 0;
    const limiter = createRateLimiter({ perMinute: 6, now: () => now });
    for (let i = 0; i < 6; i++) expect(limiter.take('a')).toBe(0);
    expect(limiter.take('a')).toBe(10);
    expect(limiter.take('b')).toBe(0);
    now += 10_000;
    expect(limiter.take('a')).toBe(0);
    expect(limiter.take('a')).toBeGreaterThan(0);
    now += 10 * 60_000;
    for (let i = 0; i < 6; i++) expect(limiter.take('a')).toBe(0);
  });

  it('is off at 0, and bounded in the clients it remembers', () => {
    const off = createRateLimiter({ perMinute: 0 });
    for (let i = 0; i < 1000; i++) expect(off.take('a')).toBe(0);
    const small = createRateLimiter({ perMinute: 1, maxKeys: 2, now: () => 0 });
    expect(small.take('a')).toBe(0);
    expect(small.take('b')).toBe(0);
    expect(small.take('c')).toBe(0); // forgets a
    expect(small.take('c')).toBeGreaterThan(0);
  });
});

describe('clientKey and requestAddress', () => {
  it('counts IPv4 one by one and IPv6 by /64', () => {
    expect(clientKey('203.0.113.9')).toBe('203.0.113.9');
    expect(clientKey('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(clientKey('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(clientKey('2001:db8:1:2::99')).toBe('2001:db8:1:2::/64');
    expect(clientKey('2001:0db8:0001:0002::1')).toBe('2001:db8:1:2::/64');
    expect(clientKey('::1')).toBe('0:0:0:0::/64');
    expect(clientKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    expect(clientKey(undefined)).toBe('unknown');
    expect(clientKey('garbage')).toBe('unknown');
  });

  it('takes the last X-Forwarded-For entry only when the proxy is trusted', () => {
    expect(requestAddress('10.0.0.1', '1.1.1.1, 203.0.113.5', true)).toBe('203.0.113.5');
    expect(requestAddress('10.0.0.1', '1.1.1.1, 203.0.113.5', false)).toBe('10.0.0.1');
    expect(requestAddress('10.0.0.1', 'not-an-ip', true)).toBe('10.0.0.1');
    expect(requestAddress('10.0.0.1', undefined, true)).toBe('10.0.0.1');
  });
});

describe('inlineScriptHashes', () => {
  it('hashes inline scripts and skips external ones', () => {
    const body = "\n  try { x(); } catch (e) {}\n";
    const html = `<script>${body}</script><script type="module" crossorigin src="/a.js"></script><SCRIPT type="text/javascript">y()</SCRIPT >`;
    const sha = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
    expect(inlineScriptHashes(html)).toEqual([sha(body), sha('y()')]);
  });
});

describe('safeSegments', () => {
  it('decodes plain paths and refuses anything that could leave the folder', () => {
    expect(safeSegments('assets/index-1.js')).toEqual(['assets', 'index-1.js']);
    expect(safeSegments('sample//run%201%23a.json')).toEqual(['sample', 'run 1#a.json']);
    expect(safeSegments('')).toEqual([]);
    for (const bad of ['..', 'a/../b', '%2e%2e', 'a%2fb', 'a%5cb', '.env', '%00', '%zz', 'a\\b']) {
      expect(safeSegments(bad), bad).toBeNull();
    }
  });
});

describe('publicUrl', () => {
  it('maps the demo pseudo-URL to /demo/ and leaves real URLs alone', () => {
    expect(publicUrl('https://demo/')).toBe('/demo/');
    expect(publicUrl('https://demo/news/a?b=c')).toBe('/demo/news/a?b=c');
    expect(publicUrl('https://en.wikipedia.org/wiki/X')).toBe('https://en.wikipedia.org/wiki/X');
    expect(publicUrl('https://demo.example/')).toBe('https://demo.example/');
  });
});
