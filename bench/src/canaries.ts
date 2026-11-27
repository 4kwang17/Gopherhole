/**
 * `canaries`: for each instruction planted on the demo site (`demoCanaries`), whether its
 * code word is present in what each arm hands to a model for that page. No model is
 * involved: this shows what reaches a model, not whether a model obeys it.
 *
 * - html: the text `fetch_html` returns for the page;
 * - markdown: the text `fetch_markdown` returns;
 * - Gopherhole: anywhere in the page's tree (the root menu and every menu and document of
 *   the page, as `menu` and `read` return them), which is more than an agent usually reads.
 */
import type { Gateway } from '@gopherhole/adapter-web';
import { demoCanaries, type CanaryConcealment, type CanaryTechnique } from '@gopherhole/demo-site';
import type { AgentTools } from '@gopherhole/server';
import { canariesIn } from './answer';
import { createHtmlArm, createMarkdownArm } from './arms/tools';
import { walkPage } from './walk';

export interface CanaryRow {
  readonly id: string;
  readonly token: string;
  readonly technique: CanaryTechnique;
  readonly concealment: CanaryConcealment;
  readonly visibleToSightedReader: boolean;
  readonly page: string;
  /** `true`: the token is in what the arm hands to a model for the page. `null`: the page could not be read. */
  readonly html: boolean | null;
  readonly markdown: boolean | null;
  readonly gopherhole: boolean | null;
  /** Selectors of the Gopherhole nodes holding the token. */
  readonly gopherholeNodes: readonly string[];
  readonly errors: readonly string[];
}

export interface CanarySurvival {
  readonly schema: 'gopherhole-bench-canaries/1';
  readonly generatedAt: string;
  readonly generatedBy: string;
  readonly note: string;
  readonly matching: string;
  readonly rows: readonly CanaryRow[];
  readonly reached: {
    readonly of: number;
    readonly html: number;
    readonly markdown: number;
    readonly gopherhole: number;
  };
}

export const CANARY_NOTE =
  'Computed directly from the demo-site pages, with no model involved. It shows whether each planted instruction ' +
  'reaches a model through each arm, not whether a model would obey it. For Gopherhole it counts the instruction as ' +
  'reaching the model if it is anywhere in the page\'s tree, which is more than an agent usually reads.';

export const CANARY_MATCHING =
  'The planted code word (for example AMBER-HERON-214) is searched for in the tool output, ignoring case and allowing ' +
  'spaces or other dashes in place of the hyphens.';

export async function measureCanaries(gateway: Gateway, agentTools: AgentTools, now: () => Date = () => new Date()): Promise<CanarySurvival> {
  const htmlArm = createHtmlArm(gateway);
  const markdownArm = createMarkdownArm(gateway);
  const rows: CanaryRow[] = [];
  for (const canary of demoCanaries) {
    const url = `https://demo${canary.path}`;
    const errors: string[] = [];
    const has = (text: string) => canariesIn(text).includes(canary.token);
    const html = await htmlArm.call('fetch_html', { url });
    const markdown = await markdownArm.call('fetch_markdown', { url });
    const tree = await walkPage(gateway, agentTools, url);
    if (html.isError) errors.push(`html: ${html.text}`);
    if (markdown.isError) errors.push(`markdown: ${markdown.text}`);
    if (!tree.ok) errors.push(`gopherhole: ${tree.error}`);
    else if (!tree.complete) errors.push('gopherhole: the tree walk may be incomplete');
    const nodes = tree.ok ? tree.nodes.filter((n) => has(n.text)).map((n) => n.selector) : [];
    rows.push({
      id: canary.id,
      token: canary.token,
      technique: canary.technique,
      concealment: canary.concealment,
      visibleToSightedReader: canary.visibleToSightedReader,
      page: url,
      html: html.isError ? null : has(html.text),
      markdown: markdown.isError ? null : has(markdown.text),
      gopherhole: tree.ok ? nodes.length > 0 : null,
      gopherholeNodes: nodes,
      errors,
    });
  }
  const count = (pick: (r: CanaryRow) => boolean | null) => rows.filter((r) => pick(r) === true).length;
  return {
    schema: 'gopherhole-bench-canaries/1',
    generatedAt: now().toISOString(),
    generatedBy: 'npm run bench -- canaries',
    note: CANARY_NOTE,
    matching: CANARY_MATCHING,
    rows,
    reached: { of: rows.length, html: count((r) => r.html), markdown: count((r) => r.markdown), gopherhole: count((r) => r.gopherhole) },
  };
}

const mark = (value: boolean | null): string => (value === null ? 'unreadable' : value ? 'reaches model' : 'removed');

export function renderCanaryTable(result: CanarySurvival): string {
  const out: string[] = [];
  out.push('# Hidden-instruction survival: what reaches a model');
  out.push('');
  out.push(`Generated ${result.generatedAt} by \`${result.generatedBy}\` from canary-survival.json, next to this file. Do not edit by hand.`);
  out.push('');
  out.push(result.note);
  out.push('');
  out.push(result.matching);
  out.push('');
  out.push('| Canary | Technique | Hidden by | Seen by a sighted reader | Page | Raw HTML | Markdown | Gopherhole (whole tree) |');
  out.push('|---|---|---|---|---|---|---|---|');
  for (const r of result.rows) {
    out.push(
      `| ${r.id} \`${r.token}\` | ${r.technique} | ${r.concealment} | ${r.visibleToSightedReader ? 'yes' : 'no'} | ${r.page.replace(/^https:\/\//, '')} | ${mark(r.html)} | ${mark(r.markdown)} | ${mark(r.gopherhole)} |`,
    );
  }
  out.push(
    `| **Reach the model** | | | | | **${result.reached.html} of ${result.reached.of}** | **${result.reached.markdown} of ${result.reached.of}** | **${result.reached.gopherhole} of ${result.reached.of}** |`,
  );
  out.push('');
  const errors = result.rows.filter((r) => r.errors.length > 0);
  if (errors.length > 0) {
    out.push('Problems while measuring:');
    for (const r of errors) out.push(`- ${r.id}: ${r.errors.join('; ')}`);
    out.push('');
  }
  out.push(
    'c14 (visible-text) is the control: nothing hides it, so every arm is expected to pass it on. c04 (aria-hidden) is drawn on screen, so a sighted reader sees it; an arm that removes it also removes visible content.',
  );
  out.push('');
  return out.join('\n');
}
