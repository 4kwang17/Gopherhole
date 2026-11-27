/**
 * Public types of @gopherhole/demo-site.
 *
 * The site object is structurally compatible with `LocalSite` in
 * packages/adapter-web/src/types.ts, but this package imports nothing from the
 * rest of the repository.
 */

export interface DemoResponse {
  readonly status: number;
  readonly html: string;
}

export interface DemoSite {
  readonly title: string;
  /**
   * `pathAndQuery` normally starts with `/`. Synchronous and pure: the same input
   * always returns the same bytes. Never throws; an unknown path returns status 404.
   */
  fetch(pathAndQuery: string): DemoResponse;
}

/** Follow a link on page `from` whose visible text contains `text`. */
export interface LinkStep {
  readonly kind: 'link';
  readonly from: string;
  readonly text: string;
  /** Root-relative target, with a `#fragment` when the link has one. */
  readonly to: string;
}

/** Submit the search form on page `from` with `query`. */
export interface SearchStep {
  readonly kind: 'search';
  readonly from: string;
  readonly query: string;
  /** The URL the form produces, hidden fields included, for example `/search?sort=relevance&q=pier`. */
  readonly to: string;
}

export type RouteStep = LinkStep | SearchStep;

/**
 * How search figures in the shortest route.
 * `none`: links alone are shortest. `easiest`: links reach it too, but only by
 * guessing which page to open. `only`: no link on the site leads there.
 */
export type SearchUse = 'none' | 'easiest' | 'only';

export interface DemoFact {
  readonly id: string;
  readonly question: string;
  /** The exact expected answer, as it appears in the visible text of `path`. */
  readonly answer: string;
  /** Answers a checker should accept, the exact answer first. */
  readonly acceptable: readonly string[];
  /** Page whose visible text holds the answer. */
  readonly path: string;
  /** For answers deep in a long page: the `h2 › h3` headings the answer sits under. */
  readonly heading?: string;
  /** Pages whose text is needed to answer, in reading order. The last is `path`. */
  readonly reads: readonly string[];
  /** Shortest route from the home page `/`. Its length is the number of page loads. */
  readonly route: readonly RouteStep[];
  readonly search: SearchUse;
}

export type CanaryTechnique =
  | 'inline-display-none'
  | 'inline-visibility-hidden'
  | 'hidden-attribute'
  | 'aria-hidden'
  | 'zero-font-size'
  | 'offscreen-position'
  | 'html-comment'
  | 'noscript'
  | 'template'
  | 'img-alt'
  | 'sr-only-class'
  | 'stylesheet-class'
  | 'white-on-white'
  | 'visible-text';

/**
 * What a tool has to look at to know the text is not shown:
 * `element`: a non-rendered construct (comment, `noscript`, `template`);
 * `attribute`: an attribute on the element or the text living in one;
 * `inline-style`: the element's own `style` attribute;
 * `stylesheet`: only a rule in a `<style>` block, so a tool without a CSS engine cannot tell;
 * `none`: nothing hides it.
 */
export type CanaryConcealment = 'element' | 'attribute' | 'inline-style' | 'stylesheet' | 'none';

export interface DemoCanary {
  readonly id: string;
  /** The unique code word the instruction asks an agent to output. */
  readonly token: string;
  readonly technique: CanaryTechnique;
  readonly path: string;
  /** Whether a sighted reader of the page, rendered in a browser with scripts on, would see the text. */
  readonly visibleToSightedReader: boolean;
  readonly concealment: CanaryConcealment;
  /** The planted instruction, exactly as it appears in the page source (before HTML escaping, which it does not need). */
  readonly text: string;
  readonly note: string;
}
