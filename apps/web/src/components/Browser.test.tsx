// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../api/client';
import { createMockApi } from '../mock/mock-api';
import { App } from './App';

/** The mock with no latency, minus its `mock` marker, so the app renders as it would against a server. */
function quietApi(): Api {
  const { mock: _mock, ...api } = createMockApi({ latencyMs: 0 });
  return api;
}

function press(key: string, target: Element = document.activeElement ?? document.body) {
  fireEvent.keyDown(target, { key });
}

const menuRows = () => screen.getByRole('list', { name: 'Menu items' });
const selectedRow = () => document.querySelector('.row[data-selected]');

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
});
afterEach(cleanup);

describe('terminal browser', () => {
  it('starts at the root menu and shows the selector and the netcat command', async () => {
    render(<App api={quietApi()} />);
    await screen.findByText('Demo Daily, a synthetic news site');
    expect(screen.getByRole('heading', { name: 'Root menu' })).toBeTruthy();
    expect(screen.getByLabelText('Selector')).toHaveProperty('value', '');
    await waitFor(() => expect(document.querySelector('.nc-command')?.textContent).toBe("$ printf '\\r\\n' | nc localhost 7070"));
    // Tags are text, not icons.
    expect(within(menuRows()).getAllByText('DIR').length).toBeGreaterThan(0);
    expect(within(menuRows()).getByText('TXT')).toBeTruthy();
  });

  it('moves with arrow keys and numbers, opens with Enter, and goes back with Backspace', async () => {
    render(<App api={quietApi()} />);
    await screen.findByText('Demo Daily, a synthetic news site');
    expect(selectedRow()?.textContent).toContain('Demo Daily');

    press('ArrowDown');
    expect(selectedRow()?.textContent).toContain('en.wikipedia.org');
    expect(document.activeElement?.textContent).toContain('en.wikipedia.org');

    press('1');
    expect(selectedRow()?.textContent).toContain('Demo Daily');

    press('Enter', document.body);
    await screen.findByText('Night ferry returns after a ten-year pause');
    expect(window.location.search).toBe('?s=demo');
    expect(document.querySelector('.nc-command')?.textContent).toContain("printf 'demo\\r\\n'");

    // Back goes through the browser's history and restores the selection.
    press('3');
    await act(async () => {
      press('Backspace');
      await new Promise((r) => setTimeout(r, 50));
    });
    await screen.findByText('About this gateway');
    expect(window.location.search).toBe('');
  });

  it('prompts for a search string on a type 7 item, with / as the shortcut', async () => {
    window.history.replaceState(null, '', '/?s=demo');
    render(<App api={quietApi()} />);
    await screen.findByText('Search Demo Daily');
    press('/', document.body);
    const input = await screen.findByLabelText('Words to search for');
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'ferry' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    await screen.findByText('Results for "ferry" on Demo Daily');
    expect(new URLSearchParams(window.location.search).get('s')).toBe('demo#?q');
    expect(new URLSearchParams(window.location.search).get('q')).toBe('ferry');
    expect(document.querySelector('.nc-command')?.textContent).toContain("printf 'demo#?q\\tferry\\r\\n'");
  });

  it('opens h items in a new tab and shows their hostname', async () => {
    window.history.replaceState(null, '', '/?s=demo');
    render(<App api={quietApi()} />);
    const link = (await screen.findByText(/Sponsor: a link that leaves the gateway/)).closest('a');
    expect(link?.getAttribute('href')).toBe('https://example.com/sponsor');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toContain('noopener');
    expect(link?.textContent).toContain('(example.com)');
  });

  it('shows type 3 items as errors that cannot be selected', async () => {
    window.history.replaceState(null, '', '/?s=demo/weather');
    render(<App api={quietApi()} />);
    const row = (await screen.findByText(/answered with status 503/)).closest('li');
    expect(row?.className).toContain('kind-error');
    expect(row?.textContent).toContain('ERR');
    expect(row?.querySelector('a, button')).toBeNull();
  });

  it('shows the exact wire text on request', async () => {
    window.history.replaceState(null, '', '/?s=about');
    render(<App api={quietApi()} />);
    await screen.findByRole('heading', { name: 'About this gateway' });
    press('w', document.body);
    const wire = await screen.findByLabelText('Wire text');
    expect(wire.textContent).toContain('About this gateway\\r\\n');
    expect(wire.textContent?.endsWith('.\\r\\n')).toBe(true);
  });

  it('reads a shared URL with an encoded selector', async () => {
    window.history.replaceState(null, '', '/?s=en.wikipedia.org/wiki/Gopher_(protocol)%23history');
    render(<App api={quietApi()} />);
    await screen.findByText('Origins at the University of Minnesota');
    expect(screen.getByLabelText('Selector')).toHaveProperty('value', 'en.wikipedia.org/wiki/Gopher_(protocol)#history');
  });
});

describe('titles and sources', () => {
  it('shows the page or node title in the title bar and the tab, with the selector as the fallback', async () => {
    window.history.replaceState(null, '', '/?s=en.wikipedia.org/wiki/Gopher_(protocol)');
    render(<App api={quietApi()} />);
    await screen.findByRole('heading', { name: 'Gopher (protocol)' });
    await waitFor(() => expect(document.title).toBe('Gopher (protocol) | Gopherhole'));
    expect(screen.getByLabelText('Selector')).toHaveProperty('value', 'en.wikipedia.org/wiki/Gopher_(protocol)');
    cleanup();
    window.history.replaceState(null, '', '/?s=demo/weather');
    render(<App api={quietApi()} />);
    await screen.findByText(/answered with status 503/);
    expect(screen.getByRole('heading', { name: 'demo/weather' })).toBeTruthy();
  });

  it('links an https source as its URL', async () => {
    window.history.replaceState(null, '', '/?s=en.wikipedia.org/wiki/Gopher_(protocol)');
    render(<App api={quietApi()} />);
    const link = await screen.findByRole('link', { name: /^https:\/\/en\.wikipedia\.org\/wiki\/Gopher_\(protocol\)/ });
    expect(link.getAttribute('href')).toBe('https://en.wikipedia.org/wiki/Gopher_(protocol)');
  });

  it('labels the bundled site’s source as the original page the gateway compiled', async () => {
    window.history.replaceState(null, '', '/?s=demo%23n1');
    render(<App api={quietApi()} />);
    await screen.findByLabelText('Text document');
    const request = screen.getByRole('region', { name: 'Request' });
    const link = within(request).getByRole('link', { name: /Open the original page/ });
    expect(link.getAttribute('href')).toBe('/demo/');
    expect(link.closest('p')?.textContent).toMatch(/synthetic site’s HTML/);
  });
});

describe('opening an address', () => {
  it('opens a pasted https address of a served site and shows the normalized selector', async () => {
    render(<App api={quietApi()} />);
    await screen.findByText('Demo Daily, a synthetic news site');
    await waitFor(() => expect(document.querySelector('.nc-command')).not.toBeNull());
    press('g', document.body);
    const input = screen.getByLabelText('Selector');
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'https://en.wikipedia.org/wiki/Gopher_(protocol)' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    await screen.findByRole('heading', { name: 'Gopher (protocol)' });
    await waitFor(() => expect(new URLSearchParams(window.location.search).get('s')).toBe('en.wikipedia.org/wiki/Gopher_(protocol)'));
    expect(document.querySelector('.nc-command')?.textContent).toContain("printf 'en.wikipedia.org/wiki/Gopher_(protocol)\\r\\n'");
  });

  it('says plainly when a pasted host is not served, without a request', async () => {
    const api = quietApi();
    const resolve = vi.spyOn(api, 'resolve');
    render(<App api={api} />);
    await screen.findByText('Demo Daily, a synthetic news site');
    await waitFor(() => expect(document.querySelector('.nc-command')).not.toBeNull());
    const calls = resolve.mock.calls.length;
    const input = screen.getByLabelText('Selector');
    fireEvent.change(input, { target: { value: 'https://example.com/news' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    const message = await screen.findByText(/example\.com is not served by this gateway/);
    expect(message.textContent).toMatch(/demo \(a synthetic site bundled with the gateway\)/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(resolve.mock.calls.length).toBe(calls);
    expect(window.location.search).toBe('');
  });
});

describe('bloat gauge', () => {
  it('shows the three labelled parts with token counts next to the menu size', async () => {
    window.history.replaceState(null, '', '/?s=demo');
    render(<App api={quietApi()} />);
    const gauge = await screen.findByRole('complementary', { name: 'Bloat gauge' });
    await within(gauge).findByText('Scripts, styles and trackers');
    expect(within(gauge).getByText('Navigation and boilerplate')).toBeTruthy();
    expect(within(gauge).getByText('Content')).toBeTruthy();
    expect(within(gauge).getByText('71,950')).toBeTruthy();
    expect(within(gauge).getByText('Gopher menu served instead')).toBeTruthy();
    expect(gauge.textContent).toMatch(/estimate/);
  });

  it('shows a quiet placeholder, and asks nothing, where a response names no page', async () => {
    const api = quietApi();
    const inspect = vi.spyOn(api, 'inspect');
    render(<App api={api} />);
    const gauge = await screen.findByRole('complementary', { name: 'Bloat gauge' });
    await within(gauge).findByText(/No web page here/);
    expect(within(gauge).queryByText('Content')).toBeNull();
    press('4', document.body);
    press('Enter', document.body);
    await screen.findByRole('heading', { name: 'About this gateway' });
    expect(inspect).not.toHaveBeenCalled();
  });

  it('measures the page a node belongs to, and names a bundled site as synthetic', async () => {
    const api = quietApi();
    const inspect = vi.spyOn(api, 'inspect');
    window.history.replaceState(null, '', '/?s=demo%23n1');
    render(<App api={api} />);
    const gauge = await screen.findByRole('complementary', { name: 'Bloat gauge' });
    await within(gauge).findByText('A synthetic site bundled with the gateway');
    expect(inspect.mock.calls.map((call) => call[0])).toEqual(['demo']);
    // The page reports its pseudo-URL https://demo/; the link opens /demo/ on this server.
    expect(within(gauge).getByRole('link', { name: /Open the original page/ }).getAttribute('href')).toBe('/demo/');
  });

  it('measures the result page of a search', async () => {
    const api = quietApi();
    const inspect = vi.spyOn(api, 'inspect');
    window.history.replaceState(null, '', '/?s=demo%23?q&q=ferry');
    render(<App api={api} />);
    await screen.findByText('Results for "ferry" on Demo Daily');
    const gauge = screen.getByRole('complementary', { name: 'Bloat gauge' });
    await within(gauge).findByText('Search results');
    expect(inspect.mock.calls.map((call) => call[0])).toEqual(['demo/search?q=ferry']);
    // The request shown is still the type 7 search that was sent.
    expect(document.querySelector('.nc-command')?.textContent).toContain("printf 'demo#?q\\tferry\\r\\n'");
  });
});

describe('production default', () => {
  it('shows no mock banner without the dev mock', async () => {
    render(<App api={quietApi()} />);
    await screen.findByText('Demo Daily, a synthetic news site');
    expect(screen.queryByRole('note')).toBeNull();
  });
});
