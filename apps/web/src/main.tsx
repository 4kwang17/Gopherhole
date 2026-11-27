import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHttpApi, type Api } from './api/client';
import { App } from './components/App';
import './styles/app.css';

/**
 * The real API, except in `npm run dev:mock`. The mock branch is behind
 * `import.meta.env.DEV`, which is the literal `false` in production builds, so
 * the bundler drops it and src/mock never ships.
 */
async function chooseApi(): Promise<Api> {
  if (import.meta.env.DEV && import.meta.env.MODE === 'mock') {
    const { createMockApi } = await import('./mock/mock-api');
    const sampleReplay = new URLSearchParams(window.location.search).get('mock-replay') === 'sample';
    return createMockApi({ sampleReplay });
  }
  return createHttpApi();
}

const container = document.getElementById('root');
if (container === null) throw new Error('index.html has no #root element');

void chooseApi().then((api) => {
  createRoot(container).render(
    <StrictMode>
      <App api={api} />
    </StrictMode>,
  );
});
