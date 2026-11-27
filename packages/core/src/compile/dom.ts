/**
 * Small helpers over the parse5 default tree. Every traversal here is iterative:
 * parse5 builds trees hundreds of thousands of levels deep without complaint, and a
 * recursive walk would overflow the stack on them.
 */
import type { DefaultTreeAdapterTypes } from 'parse5';

export type P5Node = DefaultTreeAdapterTypes.Node;
export type P5Element = DefaultTreeAdapterTypes.Element;
export type P5Text = DefaultTreeAdapterTypes.TextNode;
export type P5Parent = DefaultTreeAdapterTypes.ParentNode;

export const HTML_NS = 'http://www.w3.org/1999/xhtml';

export function isElement(node: P5Node): node is P5Element {
  return 'tagName' in node;
}

export function isText(node: P5Node): node is P5Text {
  return node.nodeName === '#text';
}

export function attr(el: P5Element, name: string): string | undefined {
  for (const a of el.attrs) if (a.name === name && !a.prefix) return a.value;
  return undefined;
}

export function hasAttr(el: P5Element, name: string): boolean {
  return attr(el, name) !== undefined;
}

/** Lower-cased, whitespace-separated tokens of an attribute (class, role, rel). */
export function tokens(el: P5Element, name: string): string[] {
  const v = attr(el, name);
  if (!v) return [];
  return v.toLowerCase().split(/[\t\n\f\r ]+/).filter((t) => t !== '');
}

export function hasRole(el: P5Element, role: string): boolean {
  return tokens(el, 'role').includes(role);
}

function childNodes(node: P5Node): readonly P5Node[] {
  return 'childNodes' in node ? (node.childNodes as readonly P5Node[]) : [];
}

/**
 * Depth-first walk. `enter` returns true to descend into the node; `exit` is then called
 * after its children (even when it has none). Nodes `enter` declines get no `exit`.
 */
export function walk(root: P5Node, enter: (node: P5Node) => boolean, exit: (node: P5Node) => void): void {
  if (!enter(root)) return;
  const nodes: P5Node[] = [root];
  const next: number[] = [0];
  while (nodes.length > 0) {
    const top = nodes.length - 1;
    const node = nodes[top] as P5Node;
    const kids = childNodes(node);
    const i = next[top] as number;
    if (i < kids.length) {
      next[top] = i + 1;
      const child = kids[i] as P5Node;
      if (enter(child)) {
        nodes.push(child);
        next.push(0);
      }
    } else {
      nodes.pop();
      next.pop();
      exit(node);
    }
  }
}

const NO_TEXT = new Set(['script', 'style', 'template', 'noscript', 'svg', 'math', 'select', 'textarea', 'head']);

/**
 * Visible-ish text of a subtree, for labels and titles. Stops after `limit` characters
 * or `maxNodes` nodes, so calling it on many nested elements stays linear in practice.
 */
export function textOf(root: P5Node, limit = 400, maxNodes = 2000): string {
  let out = '';
  let visited = 0;
  walk(
    root,
    (node) => {
      if (out.length >= limit || ++visited > maxNodes) return false;
      if (isText(node)) {
        out += node.value;
        return false;
      }
      if (isElement(node)) {
        if (NO_TEXT.has(node.tagName)) return false;
        if (attr(node, 'aria-hidden') === 'true' || hasAttr(node, 'hidden')) return false;
        if (node.tagName === 'br') out += ' ';
      }
      return true;
    },
    () => {},
  );
  return out;
}

/** Nearest ancestor (or the element itself) with this tag name within `limit` levels, or null. */
export function closest(el: P5Element, tag: string, limit = Infinity): P5Element | null {
  let n: P5Node | null = el;
  for (let depth = 0; n && isElement(n) && depth <= limit; depth++) {
    if (n.tagName === tag) return n;
    n = n.parentNode as P5Node | null;
  }
  return null;
}
