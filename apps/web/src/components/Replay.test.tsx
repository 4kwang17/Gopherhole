// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Api } from '../api/client';
import { createMockApi } from '../mock/mock-api';
import { SAMPLE_REPLAY } from '../mock/sample-replay';
import { App } from './App';
import { traceHref } from './Replay';

beforeEach(() => window.history.replaceState(null, '', '/?view=replay'));
afterEach(cleanup);

describe('replay view', () => {
  it('says plainly that no runs are recorded when the API returns 404', async () => {
    const { mock: _mock, ...api } = createMockApi({ latencyMs: 0 });
    render(<App api={api} />);
    expect(screen.getByRole('heading', { name: 'Replay of recorded runs' })).toBeTruthy();
    await screen.findByText('No runs are recorded yet.');
    expect(screen.queryByText(/Sample data/)).toBeNull();
    expect(document.querySelector('.arms')).toBeNull();
  });

  it('labels sample data from the dev mock as sample data', async () => {
    render(<App api={createMockApi({ latencyMs: 0, sampleReplay: true })} />);
    const label = await screen.findByText('Sample data.');
    expect(label.closest('[role="note"]')?.textContent).toMatch(/not benchmark results/);
  });

  it('replays the three arms step by step with running counters, medians, spread and links', async () => {
    // Real-shaped data served without the mock marker: no sample label.
    const api: Api = { ...createMockApi({ latencyMs: 0 }), mock: undefined, replay: () => Promise.resolve(SAMPLE_REPLAY) };
    render(<App api={api} />);
    await screen.findByText(SAMPLE_REPLAY.model);
    expect(screen.queryByText('Sample data.')).toBeNull();
    expect(screen.getByText('Runs per arm').nextElementSibling?.textContent).toContain('Raw HTML: 1');
    expect(screen.getByText('Runs per arm').nextElementSibling?.textContent).toContain('Markdown reader: 3');
    expect(screen.getByText('Runs per arm').nextElementSibling?.textContent).toContain('Gopherhole: 3');
    expect(screen.getByText('Runs started').nextElementSibling?.textContent).toBe('2026-11-27 22:15 UTC');
    expect(screen.queryByText('Generated')).toBeNull();

    const html = screen.getByRole('region', { name: 'Raw HTML' });
    const gopher = screen.getByRole('region', { name: 'Gopherhole' });
    const input = (arm: HTMLElement) => within(arm).getByText('Input tokens').nextElementSibling?.textContent;
    expect(input(html)).toBe('0');

    fireEvent.click(screen.getByRole('button', { name: 'Step' }));
    expect(input(html)).toBe('104,310');
    expect(input(gopher)).toBe('1,904');
    expect(within(gopher).getByText('menu')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Last' }));
    expect(input(html)).toBe('202,301');
    expect(within(gopher).getByText('[ok] Correct')).toBeTruthy();
    expect(within(gopher).getByRole('link', { name: /Trace file/ }).getAttribute('href')).toBe(
      '/bench/results/sample/demo-ferry.gopherhole.1.json',
    );

    const table = screen.getByRole('table');
    expect(within(table).getAllByText('3 of 3', { selector: 'td' })).toHaveLength(2);
    expect(within(table).getByText('2 of 3', { selector: 'td' })).toBeTruthy();
    expect(table.textContent).toContain('198,002 to 207,919');

    // Keyboard: Home goes back to the start.
    fireEvent.keyDown(document.body, { key: 'Home' });
    expect(input(html)).toBe('0');
  });

  it('switches tasks through the URL', async () => {
    const api: Api = { ...createMockApi({ latencyMs: 0 }), mock: undefined, replay: () => Promise.resolve(SAMPLE_REPLAY) };
    render(<App api={api} />);
    const second = await screen.findByRole('link', { name: /Task 2/ });
    fireEvent.click(second);
    expect(new URLSearchParams(window.location.search).get('task')).toBe('wiki-rfc');
    expect(screen.getByRole('heading', { level: 3 }).textContent).toMatch(/Which RFC/);
  });
});

describe('replay date', () => {
  it('falls back to the generation date when the run date is absent', async () => {
    const { ranAt: _ranAt, ...withoutRanAt } = SAMPLE_REPLAY;
    const api: Api = { ...createMockApi({ latencyMs: 0 }), mock: undefined, replay: () => Promise.resolve(withoutRanAt) };
    render(<App api={api} />);
    const label = await screen.findByText('Generated');
    expect(label.nextElementSibling?.textContent).toBe('2026-11-28 00:00 UTC');
  });
});

describe('traceHref', () => {
  it('encodes each path segment', () => {
    expect(traceHref('bench/results/a b#1.json')).toBe('/bench/results/a%20b%231.json');
  });
});
