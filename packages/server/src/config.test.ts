import { describe, expect, it } from 'vitest';
import { DEFAULT_ALLOWED_HOSTS, loadConfig, parseAllowedHosts } from './config';

function ok(env: Record<string, string>) {
  const result = loadConfig(env);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.config;
}

function errors(env: Record<string, string>): string[] {
  const result = loadConfig(env);
  expect(result.ok).toBe(false);
  return result.ok ? [] : [...result.errors];
}

describe('loadConfig', () => {
  it('has working defaults', () => {
    const config = ok({});
    expect(config.gopher).toEqual({ port: 7070, publicHost: 'localhost', publicPort: 7070, rateLimit: 60, proxyProtocol: false });
    expect(config.http).toEqual({ port: 8080, rateLimit: 120, trustProxy: false });
    expect(config.bindAddress).toBeUndefined();
    expect(config.userAgent).toMatch(/^Gopherhole\/\d+\.\d+\.\d+$/);
    expect(config.sites.map((s) => s.host)).toEqual([
      'en.wikipedia.org',
      'developer.mozilla.org',
      'docs.python.org',
      'www.rfc-editor.org',
      'kiro.dev',
    ]);
    expect(config.sites.every((s) => s.startPath?.startsWith('/'))).toBe(true);
  });

  it('reads every variable', () => {
    const config = ok({
      GOPHER_PORT: '7000',
      PORT: '3000',
      GOPHER_PUBLIC_HOST: 'gopherhole.example.org',
      GOPHER_PUBLIC_PORT: '70',
      BIND_ADDRESS: '0.0.0.0',
      ALLOWED_HOSTS: ' en.wikipedia.org/wiki/Main_Page , Docs.Python.org ,',
      REPO_URL: 'https://github.com/example/gopherhole',
      GOPHER_RATE_LIMIT: '10',
      HTTP_RATE_LIMIT: '0',
      TRUST_PROXY: 'true',
      GOPHER_PROXY_PROTOCOL: 'yes',
    });
    expect(config.gopher).toEqual({ port: 7000, publicHost: 'gopherhole.example.org', publicPort: 70, rateLimit: 10, proxyProtocol: true });
    expect(config.http).toEqual({ port: 3000, rateLimit: 0, trustProxy: true });
    expect(config.bindAddress).toBe('0.0.0.0');
    expect(config.sites).toEqual([
      { host: 'en.wikipedia.org', startPath: '/wiki/Main_Page' },
      { host: 'docs.python.org', startPath: '/' },
    ]);
    expect(config.userAgent).toMatch(/^Gopherhole\/\S+ \(\+https:\/\/github\.com\/example\/gopherhole\)$/);
  });

  it('defaults the public port to the listening port, and treats blank values as unset', () => {
    expect(ok({ GOPHER_PORT: '7171' }).gopher.publicPort).toBe(7171);
    expect(ok({ GOPHER_PORT: '  ', PORT: '' }).gopher.port).toBe(7070);
  });

  it('serves only the demo site when ALLOWED_HOSTS is empty or none', () => {
    expect(ok({ ALLOWED_HOSTS: '' }).sites).toEqual([]);
    expect(ok({ ALLOWED_HOSTS: 'none' }).sites).toEqual([]);
  });

  it('reports every bad value at once, clearly', () => {
    const list = errors({
      GOPHER_PORT: 'seventy',
      PORT: '70000',
      GOPHER_PUBLIC_PORT: '0',
      GOPHER_PUBLIC_HOST: 'bad host\tname',
      BIND_ADDRESS: 'everywhere',
      TRUST_PROXY: 'maybe',
      HTTP_RATE_LIMIT: '-1',
    });
    expect(list).toHaveLength(7);
    expect(list.join('\n')).toMatch(/GOPHER_PORT must be an integer from 0 to 65535 \(got "seventy"\)/);
    expect(list.join('\n')).toMatch(/TRUST_PROXY must be true or false/);
    expect(list.join('\n')).not.toMatch(/\t/);
  });

  it('never puts an email address or credentials in the User-Agent', () => {
    expect(errors({ REPO_URL: 'mailto:someone@example.com' })[0]).toMatch(/REPO_URL/);
    expect(errors({ REPO_URL: 'https://someone@github.com/x' })[0]).toMatch(/must not contain "@"/);
    expect(errors({ REPO_URL: 'github.com/x' })[0]).toMatch(/absolute https:\/\/ URL/);
    expect(errors({ REPO_URL: 'https://github.com/x (me)' })[0]).toMatch(/parentheses/);
  });
});

describe('parseAllowedHosts', () => {
  const parse = (value: string) => {
    const errs: string[] = [];
    const sites = parseAllowedHosts(value, errs);
    return { sites, errs };
  };

  it('parses the default list', () => {
    const { sites, errs } = parse(DEFAULT_ALLOWED_HOSTS);
    expect(errs).toEqual([]);
    expect(sites[0]).toEqual({ host: 'en.wikipedia.org', startPath: '/wiki/Gopher_(protocol)' });
  });

  it('refuses entries it cannot use, naming each', () => {
    const { sites, errs } = parse('https://en.wikipedia.org/, demo, localhost, bad_host.org, a.org/has space, a.org/x#y, b.org, B.org/again');
    expect(sites).toEqual([{ host: 'b.org', startPath: '/' }]);
    expect(errs).toHaveLength(7);
    expect(errs[0]).toMatch(/without a scheme/);
    expect(errs[1]).toMatch(/bundled demo site/);
    expect(errs[2]).toMatch(/at least one dot/);
    expect(errs[6]).toMatch(/listed more than once/);
  });
});
