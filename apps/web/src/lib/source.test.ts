import { describe, expect, it } from 'vitest';
import { MOCK_INFO } from '../mock/data';
import { localHosts, sourceLink } from './source';

describe('sourceLink', () => {
  const locals = ['demo'];

  it('links https sources as they are', () => {
    expect(sourceLink('https://en.wikipedia.org/wiki/Gopher_(protocol)', locals)).toEqual({
      href: 'https://en.wikipedia.org/wiki/Gopher_(protocol)',
      local: false,
    });
  });

  it('links a bundled page given as a same-origin path', () => {
    expect(sourceLink('/demo/news/night-ferry', locals)).toEqual({ href: '/demo/news/night-ferry', local: true });
  });

  it('maps a bundled page pseudo-URL to /demo/<path> on this server', () => {
    expect(sourceLink('https://demo/', locals)).toEqual({ href: '/demo/', local: true });
    expect(sourceLink('https://demo/search?q=ferry', locals)).toEqual({ href: '/demo/search?q=ferry', local: true });
  });

  it('links nothing it cannot open safely', () => {
    expect(sourceLink(undefined, locals)).toBeNull();
    expect(sourceLink('', locals)).toBeNull();
    expect(sourceLink('//evil.example/x', locals)).toBeNull();
    expect(sourceLink('javascript:alert(1)', locals)).toBeNull();
  });

  it('reads the bundled hosts from /api/info, defaulting to demo', () => {
    expect(localHosts(null)).toEqual(['demo']);
    expect(localHosts(MOCK_INFO)).toEqual(['demo']);
  });
});
