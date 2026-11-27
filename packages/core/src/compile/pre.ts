/**
 * Structure inside preformatted text: the "htmlized" plain-text document format, used
 * for RFCs and Internet-Drafts. The whole document is one `<pre>` per printed page:
 *
 *   <pre>...
 *   <span class="h2"><a class="selflink" id="section-1" href="#section-1">1</a>.  Introduction</span>
 *   ...
 *   <span class="grey">Author                                 [Page 1]</span></pre>
 *   <hr class='noprint'/><!--NewPage--><pre class='newpage'><span id="page-2" ></span>
 *   <span class="grey">RFC 9999                 Title               May 2026</span>
 *
 * This module finds, in a first pass over the document:
 *
 *   headings    a `span.h1`..`span.h6` inside a pre that is a whole line. A leading run
 *               of h1 spans is the document title (a run on consecutive lines is one
 *               heading). An h2-h6 span is a section heading when it carries a
 *               self-link with an id. The converter that writes this format also marks
 *               numbered lists in the body as headings ("0   The item is a file."), so
 *               numbered headings must go forward ("4" may not follow "4" or "3.2"),
 *               and once a heading has been refused for going backward, the list it
 *               starts ("0", "1", "2"...) is refused as it goes on. Where the list's
 *               next number is also the next section number, the line decides: a
 *               list item reads as a sentence and ends with a period, a title does not.
 *   page breaks a pre followed, past nothing but white space, comments and `hr`
 *               elements, by a `pre.newpage` continues in it: one text, no break.
 *
 * Page header and footer lines (`span.grey` inside a pre) are dropped by the
 * extraction itself.
 */
import { attr, isElement, tokens, textOf, type P5Element, type P5Node } from './dom';
import { cleanInline } from './text';

export interface PreHeading {
  readonly level: number;
  /** Text of the spans that continue this heading on the following lines. */
  readonly suffix: string;
}

export interface PreStructure {
  /** Heading spans, keyed by the first span of each heading. */
  readonly headings: Map<P5Element, PreHeading>;
  /** Spans that continue a heading on the next line: their text is in its suffix. */
  readonly continuations: Set<P5Element>;
  /** A pre whose text goes on in the next pre (a printed page break). */
  readonly joinsNext: Set<P5Element>;
  /** A pre that goes on from the previous one. */
  readonly continues: Set<P5Element>;
  /** The rules (`hr`) between two pre elements that are one text. */
  readonly pageBreakRules: Set<P5Element>;
}

interface Candidate {
  readonly el: P5Element;
  readonly level: number;
  /** Self-link id and its section number, if any. */
  readonly id: string | null;
  readonly num: number[] | null;
  readonly startsLine: boolean;
  endsLine: boolean | null;
  /** Newlines and visible text between the previous candidate and this one. */
  readonly gapNewlines: number;
  readonly gapText: boolean;
  /** The span's text ends with a period, as a sentence does and a title does not. */
  readonly sentence: boolean;
}

const HEADING_CLASS = /^h([1-6])$/;
const LETTER_BASE = 10_000;

function visible(s: string): boolean {
  return /[^ \t\n\f\r]/.test(s);
}

/** "3.7.1" -> [3, 7, 1]; "Appendix A" or "A.2" -> letters after all numbers; else null. */
function sectionNumber(text: string): number[] | null {
  const t = text.trim().replace(/^appendix\s+/i, '').replace(/\.$/, '');
  if (!/^(?:\d{1,6}|[A-Za-z])(?:\.(?:\d{1,6}|[A-Za-z]))*$/.test(t)) return null;
  return t.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : LETTER_BASE + p.toUpperCase().charCodeAt(0)));
}

function after(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return (a[i] as number) > (b[i] as number);
  }
  return a.length > b.length;
}

/** `n` comes right after `t`: its next sibling at some level, or its first child. */
function successor(n: readonly number[], t: readonly number[]): boolean {
  if (n.length === t.length + 1) {
    for (let i = 0; i < t.length; i++) if (n[i] !== t[i]) return false;
    return n[t.length] === 1 || n[t.length] === LETTER_BASE + 65;
  }
  if (n.length > t.length) return false;
  const last = n.length - 1;
  for (let i = 0; i < last; i++) if (n[i] !== t[i]) return false;
  return n[last] === (t[last] as number) + 1;
}

function selfLink(span: P5Element): P5Element | null {
  for (const k of span.childNodes) {
    if (isElement(k) && k.tagName === 'a' && tokens(k, 'class').includes('selflink') && (attr(k, 'id') ?? '') !== '') return k;
  }
  return null;
}

/**
 * Collects the structure while the survey walks the document. `element` is called for
 * every element, `descended` telling whether its children will be visited; `text` for
 * every text node visited; `exit` when a descended element closes.
 */
export function preTracker(): {
  element(el: P5Element, descended: boolean): void;
  text(value: string): void;
  exit(node: P5Node): void;
  finish(): PreStructure;
} {
  const out: PreStructure = {
    headings: new Map(),
    continuations: new Set(),
    joinsNext: new Set(),
    continues: new Set(),
    pageBreakRules: new Set(),
  };
  const candidates: Candidate[] = [];
  const pres: P5Element[] = [];
  let lineHasText = false;
  let current: P5Element | null = null;
  let awaiting: Candidate | null = null;
  let gapNewlines = 0;
  let gapText = true;
  let lastPreEnd: P5Element | null = null;
  let rules: P5Element[] = [];

  const resolve = (ends: boolean): void => {
    if (awaiting) awaiting.endsLine = ends;
    awaiting = null;
  };

  return {
    element(el, descended) {
      if (pres.length === 0) {
        if (lastPreEnd !== null) {
          if (el.tagName === 'hr') {
            rules.push(el);
            return;
          }
          if (el.tagName === 'pre' && descended && tokens(el, 'class').includes('newpage')) {
            out.joinsNext.add(lastPreEnd);
            out.continues.add(el);
            for (const r of rules) out.pageBreakRules.add(r);
          }
          lastPreEnd = null;
          rules = [];
        }
        if (el.tagName === 'pre' && descended) {
          pres.push(el);
          lineHasText = false;
          gapText = true;
        }
        return;
      }
      if (awaiting) resolve(el.tagName === 'br');
      if (el.tagName === 'pre' && descended) {
        pres.push(el);
        return;
      }
      if (!descended || current !== null || el.tagName !== 'span') return;
      const m = HEADING_CLASS.exec(tokens(el, 'class').find((c) => HEADING_CLASS.test(c)) ?? '');
      if (!m) return;
      const link = selfLink(el);
      candidates.push({
        el,
        level: Number(m[1]),
        id: link ? (attr(link, 'id') as string) : null,
        num: link ? sectionNumber(textOf(link, 40, 20)) : null,
        startsLine: !lineHasText,
        endsLine: null,
        gapNewlines,
        gapText,
        sentence: /\.\s*$/.test(textOf(el, 400, 50)),
      });
      current = el;
    },
    text(value) {
      if (pres.length === 0) {
        if (lastPreEnd !== null && visible(value)) {
          lastPreEnd = null;
          rules = [];
        }
        return;
      }
      const nl = value.indexOf('\n');
      if (awaiting) {
        const before = nl < 0 ? value : value.slice(0, nl);
        if (visible(before)) resolve(false);
        else if (nl >= 0) resolve(true);
      }
      if (current === null) {
        for (let i = value.indexOf('\n'); i >= 0; i = value.indexOf('\n', i + 1)) gapNewlines++;
        if (visible(value)) gapText = true;
      }
      if (nl >= 0) lineHasText = visible(value.slice(value.lastIndexOf('\n') + 1));
      else if (visible(value)) lineHasText = true;
    },
    exit(node) {
      if (!isElement(node)) return;
      if (node === current) {
        current = null;
        awaiting = candidates[candidates.length - 1] ?? null;
        gapNewlines = 0;
        gapText = false;
        return;
      }
      if (pres[pres.length - 1] === node) {
        pres.pop();
        if (pres.length === 0) {
          resolve(true);
          gapText = true;
          lastPreEnd = node;
          rules = [];
        }
      }
    },
    finish() {
      resolve(true);
      decide(candidates, out);
      return out;
    },
  };
}

function decide(candidates: readonly Candidate[], out: PreStructure): void {
  const seen = new Set<string>();
  let lastNum: number[] | null = null;
  let runTail: number[] | null = null;
  let sectionSeen = false;
  /** The heading the previous candidate belongs to, when it was accepted. */
  let open: { readonly head: Candidate; suffix: string[] } | null = null;
  const close = (): void => {
    if (open) out.headings.set(open.head.el, { level: open.head.level, suffix: open.suffix.join(' ') });
    open = null;
  };

  for (const c of candidates) {
    const whole = c.startsLine && c.endsLine === true;
    if (open && c.id === null && c.level === open.head.level && whole && !c.gapText && c.gapNewlines === 1) {
      open.suffix.push(cleanInline(textOf(c.el)));
      out.continuations.add(c.el);
      continue;
    }
    close();
    let accept = false;
    if (c.level === 1) {
      accept = whole && !sectionSeen && c.id === null;
    } else if (c.id !== null) {
      const backward = seen.has(c.id) || (c.num !== null && lastNum !== null && !after(c.num, lastNum));
      let listGoesOn = c.num !== null && runTail !== null && successor(c.num, runTail);
      if (listGoesOn && c.num !== null && (lastNum === null || successor(c.num, lastNum))) listGoesOn = c.sentence;
      accept = whole && !backward && !listGoesOn;
      if (accept) {
        sectionSeen = true;
        if (c.num !== null) lastNum = c.num;
        runTail = null;
        seen.add(c.id);
      } else if (c.num !== null && (backward || listGoesOn || (runTail !== null && successor(c.num, runTail)))) {
        runTail = c.num;
      }
    }
    if (accept) open = { head: c, suffix: [] };
  }
  close();
}

