import type { CompileOptions, CompiledPage } from './types';
import { extract } from './compile/extract';
import { buildPage } from './compile/outline';
import { opaqueStats, partition } from './compile/stats';

/**
 * Compiles an HTML page into a tree of menus and text documents.
 *
 * Deterministic: the same input gives a deeply equal result. Never throws, whatever the
 * input string is; an empty or unusable page still gives a root menu that says so.
 *
 * See compile/outline.ts for the shape of the tree and the menu-versus-document rule,
 * compile/extract.ts for how text is read, compile/visibility.ts for what counts as
 * hidden (and what cannot be detected), and compile/stats.ts for the stats partition.
 */
export function compileHtml(html: string, options: CompileOptions): CompiledPage {
  const source = typeof html === 'string' ? html : '';
  let baseUrl = '';
  try {
    if (typeof options?.baseUrl === 'string') baseUrl = options.baseUrl;
  } catch {
    // an options object whose getter throws: compile without a base URL
  }
  try {
    const ex = extract(source, baseUrl);
    const stats = partition(source, ex.codeSpans, ex.contentSpans);
    return buildPage(ex, baseUrl, stats);
  } catch {
    // Not expected to happen; the promise is that no input can crash the gateway.
    return failedPage(source, baseUrl);
  }
}

function failedPage(html: string, baseUrl: string): CompiledPage {
  let title = 'Untitled page';
  try {
    title = new URL(baseUrl).hostname || title;
  } catch {
    // keep the default
  }
  return {
    baseUrl,
    title,
    rootId: 'root',
    nodes: {
      root: {
        kind: 'menu',
        id: 'root',
        title,
        entries: [
          { kind: 'info', text: title },
          { kind: 'info', text: 'This page could not be compiled.' },
        ],
      },
    },
    anchors: {},
    stats: opaqueStats(html),
  };
}
