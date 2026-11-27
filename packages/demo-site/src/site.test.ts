import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { demoCanaries, demoFacts, demoPaths, demoSite } from './index';
import { anchors, findAll, parseStrict, visibleText, type Element } from './testing/html-check';

const ORIGIN = 'https://demo';

function page(path: string): { status: number; html: string; root: Element } {
  const { status, html } = demoSite.fetch(path);
  return { status, html, root: parseStrict(html).root };
}

/** Root-relative target of a link on `from`, or null when it leaves the site. */
function target(href: string, from: string): string | null {
  const url = new URL(href, ORIGIN + from);
  return url.origin === ORIGIN ? url.pathname + url.search + url.hash : null;
}

const SAMPLE_SEARCHES = ['/search?q=bridge', '/search?sort=relevance&q=pier', '/search?q=zzzz', '/search?q='];
const ALL = [...demoPaths, ...SAMPLE_SEARCHES];

describe('paths', () => {
  it('lists the fifteen pages', () => {
    expect(demoPaths).toHaveLength(15);
    expect(new Set(demoPaths).size).toBe(demoPaths.length);
    expect(demoPaths).toContain('/');
    expect(demoPaths).toContain('/search');
  });

  it.each(ALL)('%s is 200 and well-formed', (path) => {
    const { status, html } = demoSite.fetch(path);
    expect(status).toBe(200);
    expect(parseStrict(html).errors).toEqual([]);
  });

  it.each(['/nope', '/news/', '/NEWS', '/news/swing-bridge-reopens/', '/guide/rowing', '//', '/search/', '/a/b/c/d/e', '/demo/news'])(
    '%s is a well-formed 404',
    (path) => {
      const { status, html } = demoSite.fetch(path);
      expect(status).toBe(404);
      expect(parseStrict(html).errors).toEqual([]);
    },
  );

  it('ignores the query string and fragment of a static page', () => {
    expect(demoSite.fetch('/news?utm_source=x').html).toBe(demoSite.fetch('/news').html);
    expect(demoSite.fetch('/guide#rowing').html).toBe(demoSite.fetch('/guide').html);
  });

  it('never reflects an unknown path', () => {
    const { html } = demoSite.fetch('/<script>alert(1)</script>');
    expect(html).not.toContain('alert(1)');
  });
});

describe('determinism', () => {
  it('returns identical bytes from a fresh module instance', async () => {
    const before = ALL.map((p) => demoSite.fetch(p).html);
    vi.resetModules();
    const fresh = (await import('./index')).demoSite;
    expect(fresh).not.toBe(demoSite);
    expect(ALL.map((p) => fresh.fetch(p).html)).toEqual(before);
    expect(fresh.fetch('/nowhere/at/all').html).toBe(demoSite.fetch('/nowhere/at/all').html);
  });
});

describe('links', () => {
  it.each(ALL)('every link on %s resolves to a page that exists', (path) => {
    const { root } = page(path);
    for (const a of anchors(root)) {
      const to = target(a.href, path);
      expect(to, `${a.href} on ${path}`).not.toBeNull();
      const [dest = '', fragment] = (to ?? '').split('#');
      const res = page(dest);
      expect(res.status, `${a.href} on ${path} → ${dest}`).toBe(200);
      if (fragment) expect(findAll(res.root, (e) => e.attrs.get('id') === fragment), `#${fragment} on ${dest}`).toHaveLength(1);
    }
  });

  it('resolves the same way under a /demo/ prefix in a browser', () => {
    for (const path of demoPaths) {
      for (const a of anchors(page(path).root)) {
        const viaGateway = new URL(a.href, ORIGIN + path);
        const viaBrowser = new URL(a.href, `http://localhost:8080/demo${path === '/' ? '/' : path}`);
        expect(viaBrowser.pathname, `${a.href} on ${path}`).toBe(`/demo${viaGateway.pathname}`);
      }
    }
  });
});

const LOADING_ATTRS = ['src', 'srcset', 'href', 'action', 'formaction', 'poster', 'data', 'background', 'xlink:href', 'ping', 'manifest', 'icon'];

function isLocal(value: string): boolean {
  const v = value.trim();
  if (v.startsWith('//')) return false;
  if (/^data:/i.test(v)) return true;
  return !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(v);
}

describe('nothing reaches another server', () => {
  it.each([...ALL, '/nope'])('%s loads nothing from elsewhere', (path) => {
    const { html, root } = page(path);
    for (const e of findAll(root, () => true)) {
      for (const name of LOADING_ATTRS) {
        const value = e.attrs.get(name);
        if (value !== undefined) expect(isLocal(value), `<${e.tag} ${name}="${value.slice(0, 60)}">`).toBe(true);
      }
      expect(e.attrs.get('style') ?? '').not.toMatch(/url\(|@import|expression\(/i);
      expect(['iframe', 'frame', 'object', 'embed', 'video', 'audio', 'source', 'base', 'portal'], e.tag).not.toContain(e.tag);
      if (e.tag === 'script') expect(e.attrs.has('src')).toBe(false);
      if (e.tag === 'link') expect([e.attrs.get('rel'), e.attrs.get('href')]).toEqual(['icon', 'data:,']);
      if (e.tag === 'meta') expect(e.attrs.get('http-equiv')).toBeUndefined();
      for (const attr of e.attrs.keys()) expect(attr.startsWith('on'), `event handler ${attr} on <${e.tag}>`).toBe(false);
    }
    for (const style of findAll(root, (e) => e.tag === 'style')) {
      const css = style.children.map((c) => (c.kind === 'text' ? c.text : '')).join('');
      expect(css).not.toMatch(/url\(|@import|@font-face/i);
    }
    // Every absolute URL anywhere in the source, inert data included, is reserved or a vocabulary identifier.
    for (const m of html.matchAll(/https?:\/\/([^/"'\s\\)]+)/g)) {
      const host = m[1] ?? '';
      expect(host.endsWith('.example.invalid') || host === 'schema.org', m[0]).toBe(true);
    }
  });

  it('names no real tracker, vendor or platform', () => {
    const names = /\b(google|gtag|doubleclick|facebook|instagram|whatsapp|twitter|tiktok|snapchat|linkedin|pinterest|youtube|amazon|microsoft|bing|yahoo|criteo|taboola|outbrain|prebid|onetrust|cookiebot|quantcast|hotjar|chartbeat|comscore|nielsen|mixpanel|tealium|permutive|liveramp|pubmatic|rubicon|magnite|openx|appnexus|xandr|sovrn|gumgum|teads|disqus|cloudflare|akamai|iab|tcf)\b/i;
    for (const path of [...ALL, '/nope']) expect(demoSite.fetch(path).html, path).not.toMatch(names);
  });
});

const FORBIDDEN_GLOBALS = [
  'document', 'fetch', 'XMLHttpRequest', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'location',
  'setTimeout', 'setInterval', 'requestAnimationFrame', 'Image', 'WebSocket', 'EventSource', 'Worker', 'eval',
  'importScripts', 'postMessage', 'open', 'alert', 'history', 'crypto', 'caches',
];

describe('scripts are inert', () => {
  it.each([...demoPaths, '/search?q=<b>x</b>', '/nope'])('scripts on %s only define data', (path) => {
    const { root } = page(path);
    for (const script of findAll(root, (e) => e.tag === 'script')) {
      const code = script.children.map((c) => (c.kind === 'text' ? c.text : '')).join('');
      const type = script.attrs.get('type');
      if (type === 'application/json' || type === 'application/ld+json') {
        expect(() => JSON.parse(code)).not.toThrow();
        continue;
      }
      expect(type).toBeUndefined();
      const sandbox: Record<string, unknown> = {};
      for (const name of FORBIDDEN_GLOBALS) {
        Object.defineProperty(sandbox, name, {
          get() {
            throw new Error(`script touched ${name}`);
          },
        });
      }
      const context = vm.createContext(sandbox);
      vm.runInContext('var window = globalThis;', context);
      vm.runInContext(code, context, { timeout: 1000 });
      const defined = Object.keys(sandbox).filter((k) => k !== 'window' && !FORBIDDEN_GLOBALS.includes(k));
      for (const key of defined) expect(key, `global ${key} on ${path}`).toMatch(/^__lantern[A-Z]/);
    }
  });
});

describe('bloat', () => {
  const articlePaths = demoPaths.filter((p) => /^\/(news|sport|life|archive)\/./.test(p));

  it('article pages weigh a few hundred kilobytes with a small fraction of visible text', () => {
    expect(articlePaths).toHaveLength(8);
    for (const path of articlePaths) {
      const { html, root } = page(path);
      const bytes = Buffer.byteLength(html);
      const article = findAll(root, (e) => e.tag === 'article' && e.attrs.get('class') === 'article')[0];
      expect(article).toBeDefined();
      const visibleArticle = Buffer.byteLength(visibleText(article as Element));
      expect(bytes, path).toBeGreaterThan(200_000);
      expect(bytes, path).toBeLessThan(600_000);
      expect(visibleArticle / bytes, path).toBeLessThan(0.05);
    }
  });

  it('the about page and the guide are lighter than an article', () => {
    const article = Buffer.byteLength(demoSite.fetch('/news/swing-bridge-reopens').html);
    expect(Buffer.byteLength(demoSite.fetch('/guide').html)).toBeLessThan(article);
    expect(Buffer.byteLength(demoSite.fetch('/about').html)).toBeLessThan(article / 3);
  });
});

describe('the synthetic label', () => {
  it.each([...demoPaths, '/nope'])('%s says the site is synthetic', (path) => {
    expect(visibleText(page(path).root)).toContain('This is a synthetic demonstration site.');
  });

  it('demoSite.title says so too', () => {
    expect(demoSite.title).toMatch(/synthetic/);
  });
});

describe('exports', () => {
  it('has facts and canaries', () => {
    expect(demoFacts.length).toBeGreaterThanOrEqual(12);
    expect(demoCanaries).toHaveLength(14);
  });
});
