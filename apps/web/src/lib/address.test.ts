import { describe, expect, it } from 'vitest';
import { MOCK_INFO } from '../mock/data';
import { describeServed, readAddress, servedHosts } from './address';

const served = servedHosts(MOCK_INFO);
const origin = 'http://localhost:8080';

describe('readAddress', () => {
  it('passes selectors through untouched', () => {
    expect(readAddress('demo#?q', served)).toEqual({ kind: 'selector', selector: 'demo#?q' });
    expect(readAddress('  en.wikipedia.org/wiki/Special:Search  ', served)).toEqual({
      kind: 'selector',
      selector: 'en.wikipedia.org/wiki/Special:Search',
    });
    expect(readAddress('', served)).toEqual({ kind: 'selector', selector: '' });
  });

  it('sends an https address of a served site to the gateway', () => {
    expect(readAddress('https://en.wikipedia.org/wiki/Gopher_(protocol)#History', served)).toEqual({
      kind: 'selector',
      selector: 'https://en.wikipedia.org/wiki/Gopher_(protocol)#History',
    });
  });

  it('upgrades http to https, since the gateway fetches over HTTPS only', () => {
    expect(readAddress('http://www.rfc-editor.org/rfc/rfc1436', served)).toEqual({
      kind: 'selector',
      selector: 'https://www.rfc-editor.org/rfc/rfc1436',
    });
  });

  it('refuses a host the gateway does not serve, without asking it', () => {
    expect(readAddress('https://example.com/page', served)).toEqual({ kind: 'not-served', host: 'example.com' });
  });

  it('leaves the decision to the gateway when the served list is unknown', () => {
    expect(readAddress('https://example.com/page', null)).toEqual({ kind: 'selector', selector: 'https://example.com/page' });
  });

  it('accepts links copied from this client and from the original demo pages', () => {
    expect(readAddress(`${origin}/?s=demo%23n1`, served, origin)).toEqual({ kind: 'selector', selector: 'demo#n1' });
    expect(readAddress(`${origin}/demo/news/night-ferry`, served, origin)).toEqual({
      kind: 'selector',
      selector: 'demo/news/night-ferry',
    });
  });

  it('explains what it cannot open', () => {
    expect(readAddress('ftp://example.com/x', served)).toMatchObject({ kind: 'invalid' });
    expect(readAddress('URL:https://example.org/', served)).toMatchObject({ kind: 'invalid' });
  });
});

describe('describeServed', () => {
  it('names the bundled site as synthetic', () => {
    expect(describeServed(MOCK_INFO)).toBe(
      'demo (a synthetic site bundled with the gateway), en.wikipedia.org and www.rfc-editor.org',
    );
  });
});
