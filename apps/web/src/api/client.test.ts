import { describe, expect, it } from 'vitest';
import { MOCK_INFO, mockInspect, mockResolve } from '../mock/data';
import { ApiFailure, createHttpApi } from './client';

function fakeFetch(routes: Record<string, { status: number; body: unknown }>) {
  const calls: string[] = [];
  const fetchImpl = (input: string) => {
    calls.push(input);
    const path = input.split('?')[0] ?? '';
    const route = routes[path];
    if (!route) return Promise.reject(new TypeError('network down'));
    return Promise.resolve(
      new Response(typeof route.body === 'string' ? route.body : JSON.stringify(route.body), {
        status: route.status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  };
  return { calls, fetchImpl };
}

describe('createHttpApi', () => {
  it('encodes the selector and search string as query parameters', async () => {
    const { calls, fetchImpl } = fakeFetch({ '/api/resolve': { status: 200, body: mockResolve('demo', undefined) } });
    const api = createHttpApi('', fetchImpl);
    await api.resolve('demo#?q', 'a&b=c #1', undefined);
    const url = new URL(calls[0] ?? '', 'http://x/');
    expect(url.pathname).toBe('/api/resolve');
    expect(url.searchParams.get('selector')).toBe('demo#?q');
    expect(url.searchParams.get('search')).toBe('a&b=c #1');
    expect(url.hash).toBe('');
  });

  it('omits the search parameter for a plain request', async () => {
    const { calls, fetchImpl } = fakeFetch({ '/api/resolve': { status: 200, body: mockResolve('', undefined) } });
    await createHttpApi('', fetchImpl).resolve('', undefined);
    expect(calls[0]).toBe('/api/resolve?selector=');
  });

  it('returns null for a selector that is not a page, and for missing replay data', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/inspect': { status: 404, body: { error: 'not a page' } },
      '/api/replay': { status: 404, body: { error: 'no runs' } },
    });
    const api = createHttpApi('', fetchImpl);
    expect(await api.inspect('about')).toBeNull();
    expect(await api.replay()).toBeNull();
  });

  it('passes server data through', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/info': { status: 200, body: MOCK_INFO },
      '/api/inspect': { status: 200, body: mockInspect('demo') },
    });
    const api = createHttpApi('', fetchImpl);
    expect((await api.info()).gopherPort).toBe(MOCK_INFO.gopherPort);
    expect((await api.inspect('demo'))?.parts.code).toBe(mockInspect('demo')?.parts.code);
  });

  it('reports the ApiError message for a bad request', async () => {
    const { fetchImpl } = fakeFetch({ '/api/resolve': { status: 400, body: { error: 'Selector is longer than 255 bytes.' } } });
    await expect(createHttpApi('', fetchImpl).resolve('x', undefined)).rejects.toThrow('Selector is longer than 255 bytes.');
  });

  it('reports the status when an error response is not JSON (a proxy with no server behind it)', async () => {
    const { fetchImpl } = fakeFetch({
      '/api/info': { status: 502, body: 'Bad Gateway' },
      '/api/resolve': { status: 500, body: 'oops' },
    });
    const api = createHttpApi('', fetchImpl);
    await expect(api.info()).rejects.toThrow('The gateway did not answer (status 502). Check that the server is running.');
    await expect(api.resolve('', undefined)).rejects.toThrow('The gateway answered with status 500.');
  });

  it('turns network failures and malformed bodies into ApiFailure', async () => {
    const down = createHttpApi('', fakeFetch({}).fetchImpl);
    await expect(down.info()).rejects.toBeInstanceOf(ApiFailure);
    const { fetchImpl } = fakeFetch({
      '/api/resolve': { status: 200, body: { kind: 'menu', selector: '', wire: '', items: [{ nope: 1 }] } },
      '/api/info': { status: 200, body: '<html>' },
    });
    const api = createHttpApi('', fetchImpl);
    await expect(api.resolve('', undefined)).rejects.toThrow(/unexpected shape/);
    await expect(api.info()).rejects.toThrow(/not valid JSON/);
  });
});
