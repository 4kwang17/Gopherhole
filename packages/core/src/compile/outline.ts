/**
 * Builds the node tree from the extraction stream.
 *
 * The shape, and the rules that decide what each section becomes:
 *
 *   root menu   page title (info line), "Full text" (the whole page as one document,
 *               when it has more than one), "Introduction" (the lead text), "Key facts"
 *               (a key-value table among the first three blocks of the lead, such as an
 *               infobox), one item per top-level section, "Links in the text",
 *               "Navigation", one search item per form.
 *
 *   sections    come from headings h1-h6. The page's single leading h1 is its title,
 *               not a section. A heading opens a section that runs to the next heading
 *               of the same or a higher level. A section with no text, links or
 *               subsections is dropped. Links at the end of a heading ("News" followed
 *               by "More News") are not part of its title.
 *
 *   the rules   in this order, for each section:
 *     menu      it has subsections: its own text (the prose before its first
 *               subsection) as a text document, then its subsections, then the links
 *               from its heading, then its "Links in the text".
 *     link list no subsections, and at least two thirds of its text is link text ("See
 *               also", "External links"): a menu of those links.
 *     teaser    no subsections, its heading is in effect one link to another document,
 *               and its text is short (TEASER_MAX_CHARS): a teaser card or a search
 *               result. It becomes that link, titled with the heading, in its parent's
 *               menu; its text is folded into the parent's own text document under a
 *               "### Headline" line ("#" repeated by depth, as in the full text), so
 *               nothing is lost.
 *     document  anything else: a text document.
 *   near-empty  a text document that says almost nothing (its text fits one display
 *               line, see NEAR_EMPTY) is not worth a menu item and a round trip. A
 *               section's becomes the info line "Title: text" in its parent's menu,
 *               followed by the section's links. A menu's own text becomes an info line
 *               at the top of the menu, and a folded teaser's text an info line under
 *               its headline.
 *
 *   links       every menu (root included) gets one "Links in the text" submenu holding
 *               the links from its own prose and from its text-document and teaser
 *               children, grouped under info lines by section and deduplicated. A link
 *               to an anchor on this page becomes an item for the section that holds the
 *               anchor; one to the root, or to the section the link sits in, is dropped.
 *
 *   full text   every section's text in document order, headings marked "## Title"
 *               ("#" repeated by depth). It is a reading copy: anchors never point at it
 *               and it adds no links, so nothing is counted twice.
 */
import type { CompiledPage, Entry, MenuNode, NodeEntry, NodeId, PageNode, PageStats, TextNode } from '../types';
import { LIMITS, clampCodePoints } from '../sanitize';
import { estimateTokens } from '../estimator';
import { serializeText } from '../codec';
import type { AnchorItem, Block, Extracted, NavGroup, RawLink } from './extract';
import { MAX_TITLE } from './extract';
import { collapse, sizeHint, slugify, textWidth, wrap } from './text';

/** Share of link text from which a leaf section is treated as a list of links. */
const LINK_LIST_RATIO = 2 / 3;
/** Largest text, in non-space characters, that a linked heading can carry and still be a teaser. */
export const TEASER_MAX_CHARS = 600;
/**
 * A text document whose text is at most this many columns wide (one display line; wide
 * characters count two) becomes an info line in its parent's menu, provided that line,
 * title included, fits in two display lines.
 */
export const NEAR_EMPTY = LIMITS.displayCodePoints - 1;
const RESERVED = ['root', 'intro', 'facts', 'nav', 'links', 'full', 'constructor'];

type Kind = 'menu' | 'text' | 'linklist' | 'teaser';

interface Section {
  readonly level: number;
  readonly title: string;
  readonly parent: Section | null;
  readonly depth: number;
  /** The heading is in effect this one link. */
  readonly headingLink: RawLink | null;
  readonly blocks: Block[];
  readonly links: RawLink[];
  /** Links that sat inside the heading beside its text. */
  readonly headingLinks: RawLink[];
  readonly anchors: AnchorItem[];
  children: Section[];
  merged: boolean;
  kind: Kind;
  /** Own prose is mostly links: they go straight into this section's menu. */
  inlineLinks: boolean;
  id: NodeId;
  /** Node holding the section's own prose, if it has any. */
  textId: NodeId | null;
  /**
   * Set when that prose became an info line instead of a node. For a teaser: its text,
   * shown under its headline, when its parent's own text was near-empty.
   */
  info: string | null;
}

function newSection(level: number, title: string, parent: Section | null, headingLink: RawLink | null): Section {
  return {
    level,
    title,
    parent,
    depth: parent ? parent.depth + 1 : 0,
    headingLink,
    blocks: [],
    links: [],
    headingLinks: [],
    anchors: [],
    children: [],
    merged: false,
    kind: 'text',
    inlineLinks: false,
    id: '',
    textId: null,
    info: null,
  };
}

function textChars(blocks: readonly Block[]): { chars: number; linkChars: number } {
  let chars = 0;
  let linkChars = 0;
  for (const b of blocks) {
    chars += b.chars;
    linkChars += b.linkChars;
  }
  return { chars, linkChars };
}

function linkShare(s: Section): number {
  const { chars, linkChars } = textChars(s.blocks);
  return chars === 0 ? 1 : linkChars / chars;
}

function setOwn<T>(record: Record<string, T>, key: string, value: T): void {
  // defineProperty: a page id such as "__proto__" becomes an ordinary own key.
  Object.defineProperty(record, key, { value, enumerable: true, writable: true, configurable: true });
}

/** Appends blocks to lines: a blank line between blocks of different groups. */
function pushBlocks(lines: string[], blocks: readonly Block[]): void {
  let prev: number | null = null;
  for (const b of blocks) {
    if (prev !== null && b.group !== prev) lines.push('');
    lines.push(...b.lines);
    prev = b.group;
  }
}

function blockLines(heading: string, blocks: readonly Block[]): string[] {
  const lines = wrap(heading);
  if (lines.length === 0) lines.push('');
  lines.push('');
  pushBlocks(lines, blocks);
  while (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** The text of some blocks as one collapsed line. */
function bodyText(blocks: readonly Block[]): string {
  return collapse(blocks.map((b) => b.lines.join(' ')).join(' ')).trim();
}

/** Title with a size hint, shortened so the hint survives the display limit. */
function withHint(title: string, hint: string): string {
  const room = LIMITS.displayCodePoints - 1 - hint.length - 3;
  return `${clampCodePoints(title, room)} (${hint})`;
}

/** "## " for a section at depth 1, "### " at depth 2, and so on: the markdown habit. */
function headingMark(s: Section): string {
  return '#'.repeat(Math.min(6, s.depth + 1)) + ' ';
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

const DEFAULT_GROUP_LABEL: Record<NavGroup['kind'], string> = {
  nav: 'Navigation',
  header: 'Header',
  footer: 'Footer',
  sidebar: 'Sidebar',
  other: 'Other links',
};

export function buildPage(ex: Extracted, baseUrl: string, stats: PageStats): CompiledPage {
  const stream = ex.stream;

  // 1. The title heading: exactly one h1, and it comes before every other heading.
  let firstHeading = -1;
  let h1Count = 0;
  let firstH1 = -1;
  for (let i = 0; i < stream.length; i++) {
    const item = stream[i];
    if (item?.kind !== 'heading') continue;
    if (firstHeading < 0) firstHeading = i;
    if (item.level === 1) {
      h1Count++;
      if (firstH1 < 0) firstH1 = i;
    }
  }
  const titleIdx = h1Count === 1 && firstH1 === firstHeading ? firstH1 : -1;
  const titleItem = titleIdx >= 0 ? stream[titleIdx] : undefined;
  const pageHeading = titleItem?.kind === 'heading' ? titleItem.text : '';
  const title = clampCodePoints(ex.title || pageHeading || hostOf(baseUrl) || 'Untitled page', MAX_TITLE);

  // 2. The section tree.
  const root = newSection(0, title, null, null);
  root.links.push(...ex.frames);
  const byHeading = new Map<number, Section>();
  const stack: Section[] = [root];
  for (let i = 0; i < stream.length; i++) {
    const item = stream[i];
    if (!item) continue;
    let top = stack[stack.length - 1] as Section;
    switch (item.kind) {
      case 'heading': {
        if (i === titleIdx) {
          byHeading.set(i, root);
          break;
        }
        while (stack.length > 1 && top.level >= item.level) {
          stack.pop();
          top = stack[stack.length - 1] as Section;
        }
        const s = newSection(item.level, item.text, top, item.link ?? null);
        top.children.push(s);
        stack.push(s);
        byHeading.set(i, s);
        break;
      }
      case 'block':
        top.blocks.push(item.block);
        break;
      case 'link':
        // The root's heading is the page title; links in it are ordinary links.
        if (item.fromHeading && top !== root) top.headingLinks.push(item.link);
        else top.links.push(item.link);
        break;
      case 'anchor':
        top.anchors.push(item);
        break;
    }
  }

  // Pre-order list of all sections (iterative: the number of sections is unbounded).
  const order: Section[] = [];
  {
    const todo: Section[] = [root];
    while (todo.length > 0) {
      const s = todo.pop() as Section;
      order.push(s);
      for (let i = s.children.length - 1; i >= 0; i--) todo.push(s.children[i] as Section);
    }
  }

  // 3. Drop empty sections; their anchors move to the parent.
  for (let i = order.length - 1; i > 0; i--) {
    const s = order[i] as Section;
    s.children = s.children.filter((c) => !c.merged);
    const empty =
      s.blocks.length === 0 && s.links.length === 0 && s.headingLinks.length === 0 && s.headingLink === null && s.children.length === 0;
    if (empty) {
      s.merged = true;
      s.parent?.anchors.push(...s.anchors);
    }
  }
  root.children = root.children.filter((c) => !c.merged);
  const live = order.filter((s) => !s.merged);

  // 4. Key facts: a key-value table at the very start of the lead (where an infobox
  // sits) moves to its own document. Further down it is part of the reading order.
  const leadBlocks = [...root.blocks];
  let facts: Block | null = null;
  const factsAt = root.blocks.findIndex((b) => b.keyValue !== undefined);
  if (factsAt >= 0 && factsAt < 3) {
    facts = root.blocks[factsAt] as Block;
    root.blocks.splice(factsAt, 1);
  }

  // 5. Kinds.
  for (const s of live) {
    if (s === root) {
      s.kind = 'menu';
      continue;
    }
    const share = linkShare(s);
    if (s.children.length > 0) {
      s.kind = 'menu';
      s.inlineLinks = s.links.length > 0 && share >= LINK_LIST_RATIO;
    } else if ((s.links.length > 0 || s.headingLinks.length > 0) && share >= LINK_LIST_RATIO) {
      // Heading links never count as link text, so they decide only for a section with no text.
      s.kind = 'linklist';
    } else if (s.headingLink !== null && textChars(s.blocks).chars <= TEASER_MAX_CHARS) {
      s.kind = 'teaser';
    } else {
      s.kind = 'text';
    }
    // Anything but a teaser keeps its heading's link as an ordinary link of the section.
    if (s.kind !== 'teaser' && s.headingLink !== null) s.headingLinks.unshift({ ...s.headingLink, title: s.title, rank: 3 });
  }

  // The prose a menu's own text document holds: its own blocks, then each teaser
  // child's text under the teaser's heading.
  let syntheticGroup = -1;
  const ownBlocks = (s: Section): Block[] => {
    const out: Block[] = s.inlineLinks ? [] : [...s.blocks];
    for (const c of s.children) {
      // A bare headline adds nothing to read: its menu item already shows it.
      if (c.kind !== 'teaser' || c.blocks.length === 0) continue;
      out.push({ lines: wrap(headingMark(c) + c.title), group: syntheticGroup--, chars: 0, linkChars: 0 });
      out.push(...c.blocks);
    }
    return out;
  };

  // 6. Node ids, in document order. A teaser has no node of its own.
  const used = new Set<string>(RESERVED);
  let ordinal = 0;
  const own = new Map<Section, Block[]>();
  for (const s of live) {
    if (s === root) {
      s.id = 'root';
      const blocks = ownBlocks(s);
      own.set(s, blocks);
      s.textId = blocks.length > 0 ? 'intro' : null;
      continue;
    }
    ordinal++;
    if (s.kind === 'teaser') continue;
    const base = slugify(s.title) || `s${ordinal}`;
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base}-${k}`;
    used.add(id);
    s.id = id;
    if (s.kind === 'text') {
      s.textId = id;
      own.set(s, s.blocks);
    } else if (s.kind === 'menu') {
      const blocks = ownBlocks(s);
      own.set(s, blocks);
      s.textId = blocks.length > 0 ? `${id}.text` : null;
    }
  }

  const nodes: Record<NodeId, PageNode> = {};
  const add = (node: PageNode): void => setOwn(nodes, node.id, node);

  // 7. Text documents, and the near-empty ones that become info lines.
  const breadcrumb = (s: Section): string => {
    const parts: string[] = [];
    for (let x: Section | null = s; x && x !== root; x = x.parent) parts.unshift(x.title);
    return clampCodePoints(parts.join(' > '), MAX_TITLE);
  };
  const nearEmpty = (body: string, info: string): boolean => textWidth(body) <= NEAR_EMPTY && textWidth(info) <= 2 * NEAR_EMPTY;
  for (const s of live) {
    if (s.textId === null) continue;
    const blocks = own.get(s) ?? [];
    // Visible characters never exceed columns: a long text is not measured at all.
    if (s.kind === 'text' && textChars(blocks).chars <= NEAR_EMPTY) {
      const body = bodyText(blocks);
      const info = body === '' ? s.title : `${s.title}: ${body}`;
      if (nearEmpty(body, info)) {
        s.info = info;
        continue;
      }
    } else if (s.kind !== 'text' && textChars(blocks).chars <= NEAR_EMPTY) {
      // A menu's own text is its lead and its teasers' text. The menu already shows its
      // title and the teasers' headlines, so only the rest is measured. When it is
      // near-empty, the lead becomes an info line at the top and each teaser's text an
      // info line under its headline.
      const lead = bodyText(s.inlineLinks ? [] : s.blocks);
      const parts: Array<[Section, string]> = [];
      let width = textWidth(lead);
      for (const c of s.children) {
        if (c.kind !== 'teaser' || c.blocks.length === 0) continue;
        const b = bodyText(c.blocks);
        parts.push([c, b]);
        width += textWidth(b);
      }
      if (width <= NEAR_EMPTY) {
        s.textId = null;
        if (lead !== '') s.info = lead;
        for (const [c, b] of parts) if (b !== '') c.info = b;
        continue;
      }
    }
    const heading = s === root ? pageHeading || title : breadcrumb(s);
    const node: TextNode = {
      kind: 'text',
      id: s.textId,
      title: s === root ? (root.children.some((c) => c.kind !== 'teaser') ? 'Introduction' : 'Page text') : s.title,
      lines: blockLines(heading, blocks),
    };
    add(node);
  }
  let factsInfo: string | null = null;
  if (facts) {
    const caption = facts.keyValue?.caption ?? '';
    const body = bodyText([facts]);
    const info = `Key facts: ${body}`;
    if (nearEmpty(body, info)) {
      factsInfo = info;
    } else {
      // A caption is already the table's first line(s); it heads the document.
      const lines = caption !== '' ? [...facts.lines] : ['Key facts', '', ...facts.lines];
      if (caption !== '') lines.splice(wrap(caption).length, 0, '');
      add({ kind: 'text', id: 'facts', title: 'Key facts', lines });
    }
  }

  // 8. Anchors. `holder` is the node where a section's own text ended up; `sectionNode`
  // is the node that stands for the section as a whole.
  const holder = (s: Section): NodeId => {
    if (s.kind === 'teaser' && s.parent) return holder(s.parent);
    if (s.textId !== null && s.info === null) return s.textId;
    if (s.kind === 'text' && s.parent) return sectionNode(s.parent);
    return s.id;
  };
  const sectionNode = (s: Section): NodeId => {
    if (s.kind === 'teaser' && s.parent) return holder(s.parent);
    if (s.kind === 'text' && s.info !== null && s.parent) return sectionNode(s.parent);
    return s.id;
  };
  const anchors: Record<string, NodeId> = {};
  const resolveMerged = (s: Section): Section => {
    let x = s;
    while (x.merged && x.parent) x = x.parent;
    return x;
  };
  // The first element with an id wins, as in a browser, except that an id naming a
  // section beats an earlier duplicate that does not (converters that number lines
  // as headings repeat section ids).
  const named = new Set<string>();
  for (const s of live) {
    for (const a of s.anchors) {
      const owner = a.headingAt >= 0 ? byHeading.get(a.headingAt) : undefined;
      if (Object.hasOwn(anchors, a.id) && (named.has(a.id) || !owner)) continue;
      setOwn(anchors, a.id, owner ? sectionNode(resolveMerged(owner)) : holder(s));
      if (owner) named.add(a.id);
    }
  }

  // 9. The whole page as one document, when it has more than one.
  const textCount = Object.keys(nodes).length;
  if (textCount > 1) {
    const lines = wrap(pageHeading || title);
    lines.push('');
    pushBlocks(lines, leadBlocks);
    for (const s of live) {
      if (s === root) continue;
      while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
      lines.push('');
      lines.push(...wrap(headingMark(s) + s.title));
      if (s.blocks.length > 0) {
        lines.push('');
        pushBlocks(lines, s.blocks);
      }
    }
    while (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    add({ kind: 'text', id: 'full', title: 'Full text', lines });
  }

  // Menu sections, known before they are built so any entry can point at them.
  const plannedMenus = new Map<NodeId, string>();
  for (const s of live) if (s !== root && (s.kind === 'menu' || s.kind === 'linklist')) plannedMenus.set(s.id, s.title);

  const entryCache = new Map<NodeId, NodeEntry>();
  const entryFor = (id: NodeId): NodeEntry | null => {
    const cached = entryCache.get(id);
    if (cached) return cached;
    let entry: NodeEntry | null = null;
    if (Object.hasOwn(nodes, id)) {
      const n = nodes[id] as PageNode;
      entry =
        n.kind === 'text'
          ? { kind: 'node', id, title: withHint(n.title, sizeHint(estimateTokens(serializeText({ lines: n.lines })))) }
          : { kind: 'node', id, title: n.title };
      // Only finished nodes are cached; a planned menu's entry is cheap to make again.
      entryCache.set(id, entry);
    } else {
      const planned = plannedMenus.get(id);
      if (planned !== undefined) entry = { kind: 'node', id, title: planned };
    }
    return entry;
  };

  /**
   * Entries of one menu, in order. Links are deduplicated within the menu: a URL seen
   * again keeps its first position, and a title made from the URL gives way to a
   * better one found later.
   */
  interface MenuEntries {
    readonly slots: Array<Entry | number>;
    readonly links: Entry[];
    readonly index: Map<string, number>;
    readonly rank: Map<number, number>;
  }
  const newMenu = (): MenuEntries => ({ slots: [], links: [], index: new Map(), rank: new Map() });
  const linkCount = (m: MenuEntries): number => m.links.length;
  const finish = (m: MenuEntries): Entry[] => m.slots.map((s) => (typeof s === 'number' ? (m.links[s] as Entry) : s));
  /** Adds a link; returns true when it added a new item. */
  const addLink = (m: MenuEntries, link: RawLink, self: ReadonlySet<NodeId>, inPage = true): boolean => {
    if (link.fragment !== null) {
      // Footnote markers and back-links ("[1]", "^") carry no words: the section they
      // point at is in the tree anyway.
      if (!inPage || !/\p{L}/u.test(link.title)) return false;
      const target = Object.hasOwn(anchors, link.fragment) ? anchors[link.fragment] : undefined;
      if (target === undefined || target === 'root' || self.has(target)) return false;
      const key = 'node:' + target;
      if (m.index.has(key)) return false;
      const entry = entryFor(target);
      if (!entry) return false;
      m.index.set(key, m.links.length);
      m.slots.push(m.links.length);
      m.links.push(entry);
      return true;
    }
    const key = 'url:' + link.url;
    const at = m.index.get(key);
    if (at !== undefined) {
      if ((m.rank.get(at) ?? 0) < link.rank) {
        m.links[at] = { kind: 'link', url: link.url, title: link.title };
        m.rank.set(at, link.rank);
      }
      return false;
    }
    m.index.set(key, m.links.length);
    m.rank.set(m.links.length, link.rank);
    m.slots.push(m.links.length);
    m.links.push({ kind: 'link', url: link.url, title: link.title });
    return true;
  };
  const idsOf = (s: Section): Set<NodeId> => {
    const set = new Set<NodeId>();
    set.add(sectionNode(s));
    set.add(holder(s));
    return set;
  };

  /** What a child section contributes to its parent's menu. */
  const childEntry = (m: MenuEntries, c: Section): boolean => {
    if (c.kind === 'teaser' && c.headingLink) {
      const added = addLink(m, { ...c.headingLink, title: c.title, rank: 3 }, new Set());
      if (added && c.info !== null) m.slots.push({ kind: 'info', text: c.info });
      return added;
    }
    if (c.kind === 'text' && c.info !== null) {
      // The section has no document to hold its links, so they follow its info line.
      m.slots.push({ kind: 'info', text: c.info });
      const self = idsOf(c);
      for (const l of [...c.headingLinks, ...c.links]) addLink(m, l, self);
      return true;
    }
    const e = entryFor(c.id);
    if (!e) return false;
    m.slots.push(e);
    return true;
  };

  /** The "Links in the text" submenu of a menu section; null when it would be empty. */
  const linksMenu = (s: Section): NodeEntry | null => {
    const groups: Array<{ title: string; links: RawLink[]; self: Set<NodeId> }> = [];
    if (s === root) {
      if (root.links.length > 0) {
        const lead = root.children.some((c) => c.kind !== 'teaser') ? 'Introduction' : 'Page text';
        groups.push({ title: lead, links: root.links, self: idsOf(root) });
      }
    } else if (!s.inlineLinks && s.links.length > 0) {
      groups.push({ title: s.title, links: s.links, self: idsOf(s) });
    }
    for (const c of s.children) {
      if (c.kind !== 'text' && c.kind !== 'teaser') continue;
      if (c.kind === 'text' && c.info !== null) continue; // listed in the menu itself
      const links = [...c.headingLinks, ...c.links];
      if (links.length > 0) groups.push({ title: c.title, links, self: idsOf(c) });
    }
    if (groups.length === 0) return null;
    const menuId = s === root ? 'links' : `${s.id}.links`;
    const m = newMenu();
    for (const g of groups) {
      const before = m.slots.length;
      const self = new Set(g.self);
      self.add(menuId);
      let added = false;
      for (const l of g.links) added = addLink(m, l, self) || added;
      if (added && groups.length > 1) m.slots.splice(before, 0, { kind: 'info', text: g.title });
    }
    if (linkCount(m) === 0) return null;
    add({ kind: 'menu', id: menuId, title: `Links in ${s === root ? 'the text' : s.title}`, entries: finish(m) });
    return { kind: 'node', id: menuId, title: `Links in the text (${linkCount(m)})` };
  };

  // 10. Menus, children before parents so entries can point at finished nodes.
  for (let i = live.length - 1; i >= 0; i--) {
    const s = live[i] as Section;
    if (s === root || (s.kind !== 'menu' && s.kind !== 'linklist')) continue;
    const m = newMenu();
    const self = idsOf(s);
    if (s.kind === 'linklist' || s.inlineLinks) {
      for (const l of [...s.headingLinks, ...s.links]) addLink(m, l, self);
    }
    if (s.kind === 'menu') {
      if (s.info !== null) m.slots.unshift({ kind: 'info', text: s.info });
      else if (s.textId) {
        const e = entryFor(s.textId);
        if (e) m.slots.unshift(e);
      }
      for (const c of s.children) childEntry(m, c);
      if (!s.inlineLinks) for (const l of s.headingLinks) addLink(m, l, self);
      const links = linksMenu(s);
      if (links) m.slots.push(links);
    }
    const node: MenuNode = { kind: 'menu', id: s.id, title: s.title, entries: finish(m) };
    add(node);
  }

  // 11. Navigation.
  let navEntry: NodeEntry | null = null;
  {
    const m = newMenu();
    const withLinks = ex.groups.filter((g) => g.items.some((it) => it.kind === 'link'));
    for (const g of withLinks) {
      let label = g.label;
      let items = g.items;
      // A heading before the first link titles the group: it names a group that has no
      // label of its own, and is not repeated under one that has. When the group holds
      // several headings they are categories (a docs sidebar) and all of them stay.
      const first = items[0];
      const labels = items.filter((it) => it.kind === 'label').length;
      if (first?.kind === 'label' && (label === '' || labels === 1 || first.text.toLowerCase() === label.toLowerCase())) {
        if (label === '') label = first.text;
        items = items.slice(1);
      }
      if (label === '') label = DEFAULT_GROUP_LABEL[g.kind];
      const groupStart = m.slots.length;
      let pendingLabel: string | null = null;
      for (const it of items) {
        if (it.kind === 'label') {
          pendingLabel = it.text;
          continue;
        }
        const before = m.slots.length;
        // In-page links in navigation are tables of contents and skip links: the
        // root menu already lists every section.
        if (addLink(m, it.link, new Set(['nav']), false)) {
          if (pendingLabel !== null) m.slots.splice(before, 0, { kind: 'info', text: pendingLabel });
          pendingLabel = null;
        }
      }
      if (m.slots.length > groupStart && withLinks.length > 1) m.slots.splice(groupStart, 0, { kind: 'info', text: label });
    }
    if (linkCount(m) > 0) {
      add({ kind: 'menu', id: 'nav', title: 'Navigation', entries: finish(m) });
      navEntry = { kind: 'node', id: 'nav', title: `Navigation (${linkCount(m)} links)` };
      for (const a of ex.chromeAnchors) if (!Object.hasOwn(anchors, a)) setOwn(anchors, a, 'nav');
    }
  }

  // 12. Root.
  const rm = newMenu();
  rm.slots.push({ kind: 'info', text: title });
  const fullEntry = entryFor('full');
  if (fullEntry) rm.slots.push(fullEntry);
  if (root.info !== null) rm.slots.push({ kind: 'info', text: root.info });
  else if (root.textId) {
    const e = entryFor(root.textId);
    if (e) rm.slots.push(e);
  }
  if (factsInfo !== null) rm.slots.push({ kind: 'info', text: factsInfo });
  else if (facts) {
    const e = entryFor('facts');
    if (e) rm.slots.push(e);
  }
  for (const c of root.children) childEntry(rm, c);
  const rootLinks = linksMenu(root);
  if (rootLinks) rm.slots.push(rootLinks);
  // Readable means something beyond the title line: a document, a section, a link.
  if (rm.slots.length === 1) {
    rm.slots.push({ kind: 'info', text: 'No readable text was found in the main content of this page.' });
    if (ex.hasScripts) {
      rm.slots.push({ kind: 'info', text: 'It may be built by JavaScript, which this gateway does not run.' });
    }
  }
  if (navEntry) rm.slots.push(navEntry);
  for (const s of ex.searches) rm.slots.push({ kind: 'search', title: s.title, form: s.form });
  add({ kind: 'menu', id: 'root', title, entries: finish(rm) });

  return { baseUrl, title, rootId: 'root', nodes, anchors, stats };
}
