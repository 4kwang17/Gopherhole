/**
 * Public data model of @gopherhole/core.
 *
 * This file is the contract between packages. packages/adapter-web,
 * packages/server, apps/web and bench are built against it, so a change to a
 * name or a shape here needs a matching change there.
 *
 * Everything in core is pure: no network, filesystem, clock or randomness.
 */

// ---------------------------------------------------------------------------
// Wire model (RFC 1436 plus the `i` and `h` extensions)
// ---------------------------------------------------------------------------

/** One line of a Gopher menu. */
export interface MenuItem {
  /** Exactly one character: `0`, `1`, `3`, `7`, `i`, `h`, or whatever a foreign server sent. */
  readonly type: string;
  readonly display: string;
  readonly selector: string;
  readonly host: string;
  /** Integer from 0 to 65535. */
  readonly port: number;
}

export interface Menu {
  readonly items: readonly MenuItem[];
}

/**
 * A text response. A line holds no CR or LF.
 * `{ lines: [] }` and `{ lines: [''] }` are different documents.
 */
export interface TextDocument {
  readonly lines: readonly string[];
}

/** A parsed request line. `search` is present only when the line held a TAB. */
export interface GopherRequest {
  readonly selector: string;
  readonly search?: string;
}

// ---------------------------------------------------------------------------
// Compiled page: what the HTML compiler produces
// ---------------------------------------------------------------------------

/** Short, deterministic, matches /^[a-z0-9][a-z0-9.-]*$/. Unique within one page. */
export type NodeId = string;

export interface CompileOptions {
  /** Absolute http(s) URL the HTML came from. Relative links resolve against it. */
  readonly baseUrl: string;
}

/**
 * A page compiled into a tree of menus and text documents.
 * Plain JSON data: safe to cache and to send between processes.
 * It holds no selectors, hosts or ports; `renderNode` adds those.
 */
export interface CompiledPage {
  readonly baseUrl: string;
  readonly title: string;
  readonly rootId: NodeId;
  readonly nodes: Readonly<Record<NodeId, PageNode>>;
  /**
   * In-page anchors: the value of an `id` (or `<a name>`) attribute mapped to the
   * node that holds it. Lets `page.html#history` open the History section.
   */
  readonly anchors: Readonly<Record<string, NodeId>>;
  readonly stats: PageStats;
}

export type PageNode = MenuNode | TextNode;

export interface MenuNode {
  readonly kind: 'menu';
  readonly id: NodeId;
  readonly title: string;
  readonly entries: readonly Entry[];
}

export interface TextNode {
  readonly kind: 'text';
  readonly id: NodeId;
  readonly title: string;
  /** Already wrapped and sanitized. No CR or LF inside a line. */
  readonly lines: readonly string[];
}

export type Entry = InfoEntry | NodeEntry | LinkEntry | SearchEntry;

/** Rendered as an `i` line. */
export interface InfoEntry {
  readonly kind: 'info';
  readonly text: string;
}

/** Points at another node of the same page. Rendered as `1` or `0` by the target's kind. */
export interface NodeEntry {
  readonly kind: 'node';
  readonly id: NodeId;
  readonly title: string;
}

/**
 * A hyperlink to another document. `url` is absolute http(s), fragment included.
 * The renderer asks the `SelectorMinter` whether the gateway serves it:
 * yes gives a type `1` item, no gives an `h` item with selector `URL:<url>`.
 */
export interface LinkEntry {
  readonly kind: 'link';
  readonly url: string;
  readonly title: string;
}

/** A GET form with exactly one text or search input. Rendered as a type `7` item. */
export interface SearchEntry {
  readonly kind: 'search';
  readonly title: string;
  readonly form: SearchForm;
}

export interface SearchForm {
  /**
   * Absolute http(s) URL of the form target. Fixed fields (hidden inputs) are
   * already folded into its query string, in document order.
   */
  readonly action: string;
  /** Name of the one free-text field. The search string is appended as `param=value`. */
  readonly param: string;
}

/**
 * Where the raw page's tokens went. Feeds the bloat gauge.
 * `codeTokens + boilerplateTokens + contentTokens === rawTokens`, always.
 */
export interface PageStats {
  /** UTF-8 byte length of the raw HTML. */
  readonly rawBytes: number;
  /** `estimateTokens(html)`. */
  readonly rawTokens: number;
  /** Scripts, styles, trackers and everything a sighted reader never sees. */
  readonly codeTokens: number;
  /** Markup overhead, navigation, headers, footers and other page chrome. */
  readonly boilerplateTokens: number;
  /** The visible text of the main content. */
  readonly contentTokens: number;
}

// ---------------------------------------------------------------------------
// Rendering: compiled page + selectors -> wire model
// ---------------------------------------------------------------------------

/**
 * Supplied by an adapter. It owns the selector scheme; core treats selectors
 * as opaque strings and only checks them against the limits.
 */
export interface SelectorMinter {
  /** Selector of a node of the page being rendered. `offset` > 0 addresses a continuation. */
  node(id: NodeId, offset: number): string;
  /** Selector of another page the gateway serves, or `null` when it does not serve `url`. */
  page(url: string): string | null;
  /** Selector of a search target, or `null` when the gateway does not serve the form's action. */
  search(form: SearchForm): string | null;
}

export interface RenderOptions {
  readonly minter: SelectorMinter;
  /** Public Gopher host and port of the gateway, written into every `0`, `1` and `7` item. */
  readonly host: string;
  readonly port: number;
  /**
   * Token budget for the serialized response, measured with `estimateTokens`.
   * Must be at least `MIN_BUDGET_TOKENS`; a smaller value throws a RangeError.
   */
  readonly maxTokens?: number;
  /** Continuation: index of the first entry (menu) or line (text) to include. Default 0. */
  readonly offset?: number;
}

export interface RenderedMenu {
  readonly kind: 'menu';
  readonly menu: Menu;
  /**
   * Set when the budget cut the menu: index of the first entry left out.
   * The menu's last item is then a type `1` "more" item whose selector is
   * `minter.node(id, next)`.
   */
  readonly next?: number;
}

export interface RenderedText {
  readonly kind: 'text';
  readonly doc: TextDocument;
  /**
   * Set when the budget cut the document: index of the first line left out.
   * The document's last line is then a marker that names the continuation
   * selector `minter.node(id, next)`.
   */
  readonly next?: number;
}

export type Rendered = RenderedMenu | RenderedText;
