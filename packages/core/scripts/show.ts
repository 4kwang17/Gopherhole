/**
 * Prints the tree the compiler makes of an HTML file, for judging it by eye.
 *
 *   npx tsx packages/core/scripts/show.ts <html file> [nodeId] [options]
 *
 * Options:
 *   --base <url>     URL the page came from (default https://example.org/<file name>)
 *   --all            print every node reachable from the root, in menu order
 *   --compact        print menus in the compact form agents get over MCP
 *   --wire           print the exact Gopher wire text
 *   --max <tokens>   render with a token budget
 *   --offset <n>     start at entry or line n
 *   --anchors        list the anchor map
 *
 * The selector minter here is a stand-in for the adapter's: nodes are `<page>#<id>`,
 * pages on the same host are `<host><path>`, other hosts are not served (`h` items).
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  compileHtml,
  estimateTokens,
  formatMenuCompact,
  renderNode,
  serializeMenu,
  serializeText,
  type CompiledPage,
  type MenuItem,
  type NodeId,
  type SelectorMinter,
} from '../src/index';

const HOST = 'gopher.example';
const PORT = 70;

function usage(): never {
  process.stderr.write('usage: npx tsx packages/core/scripts/show.ts <html file> [nodeId] [--base url] [--all] [--compact] [--wire] [--max n] [--offset n] [--anchors]\n');
  process.exit(2);
}

const args = process.argv.slice(2);
const positional: string[] = [];
const flags = new Map<string, string | true>();
for (let i = 0; i < args.length; i++) {
  const a = args[i] as string;
  if (a.startsWith('--')) {
    const name = a.slice(2);
    if (name === 'base' || name === 'max' || name === 'offset') {
      const v = args[++i];
      if (v === undefined) usage();
      flags.set(name, v);
    } else flags.set(name, true);
  } else positional.push(a);
}
const file = positional[0];
if (file === undefined) usage();
const html = readFileSync(file, 'utf8');
const baseUrl = (flags.get('base') as string | undefined) ?? `https://example.org/${basename(file)}`;
const base = new URL(baseUrl);
const pageSelector = base.host + base.pathname + base.search;

const minter: SelectorMinter = {
  node: (id, offset) => (id === 'root' && offset === 0 ? pageSelector : `${pageSelector}#${id}${offset > 0 ? '@' + offset : ''}`),
  page: (url) => {
    const u = new URL(url);
    if (u.host !== base.host) return null;
    const s = u.host + u.pathname + u.search + (u.hash ? '#:' + u.hash.slice(1) : '');
    return Buffer.byteLength(s) <= 255 ? s : '~' + s.length.toString(36);
  },
  search: (form) => {
    const u = new URL(form.action);
    return u.host === base.host ? `${u.host}${u.pathname}${u.search}#?${form.param}` : null;
  },
};

const t0 = performance.now();
const page: CompiledPage = compileHtml(html, { baseUrl });
const ms = performance.now() - t0;

const TAG: Record<string, string> = { '0': 'TXT ', '1': 'DIR ', '7': 'FIND', h: 'OUT ', '3': 'ERR ', i: '    ' };

function printMenu(items: readonly MenuItem[]): void {
  for (const it of items) {
    const tag = TAG[it.type] ?? `[${it.type}] `;
    if (it.type === 'i') {
      console.log(`${tag} ${it.display}`);
      continue;
    }
    const rest = it.selector.startsWith(pageSelector) ? it.selector.slice(pageSelector.length) : null;
    const target = rest === '' ? '(root)' : rest !== null && rest.startsWith('#') ? rest : it.selector;
    console.log(`${tag} ${it.display.padEnd(60)} -> ${target}`);
  }
}

function show(id: NodeId): readonly MenuItem[] {
  const maxRaw = flags.get('max');
  const offRaw = flags.get('offset');
  const r = renderNode(page, id, {
    minter,
    host: HOST,
    port: PORT,
    ...(maxRaw !== undefined ? { maxTokens: Number(maxRaw) } : {}),
    ...(offRaw !== undefined ? { offset: Number(offRaw) } : {}),
  });
  if (!r) {
    console.log(`no node "${id}". Nodes: ${Object.keys(page.nodes).join(', ')}`);
    return [];
  }
  const node = page.nodes[id];
  if (r.kind === 'menu') {
    const wire = serializeMenu(r.menu);
    console.log(`=== ${id}  menu "${node?.title}"  ${r.menu.items.length} items, ~${estimateTokens(wire)} tokens on the wire${r.next !== undefined ? `, next=${r.next}` : ''}`);
    if (flags.has('wire')) process.stdout.write(wire);
    else if (flags.has('compact')) console.log(formatMenuCompact(r.menu, { host: HOST, port: PORT }));
    else printMenu(r.menu.items);
    return r.menu.items;
  }
  const wire = serializeText(r.doc);
  console.log(`=== ${id}  text "${node?.title}"  ${r.doc.lines.length} lines, ~${estimateTokens(wire)} tokens${r.next !== undefined ? `, next=${r.next}` : ''}`);
  if (flags.has('wire')) process.stdout.write(wire);
  else for (const line of r.doc.lines) console.log('  | ' + line);
  return [];
}

const s = page.stats;
console.log(
  `page "${page.title}"  ${Object.keys(page.nodes).length} nodes, compiled in ${ms.toFixed(1)} ms\n` +
    `stats: raw ${s.rawBytes} bytes / ${s.rawTokens} tokens = code ${s.codeTokens} + boilerplate ${s.boilerplateTokens} + content ${s.contentTokens}`,
);
if (flags.has('anchors')) console.log('anchors:', JSON.stringify(page.anchors));
console.log('');

const start = positional[1] ?? page.rootId;
if (flags.has('all')) {
  const seen = new Set<string>();
  const queue: NodeId[] = [start];
  while (queue.length > 0) {
    const id = queue.shift() as NodeId;
    if (seen.has(id)) continue;
    seen.add(id);
    show(id);
    console.log('');
    const node = page.nodes[id];
    if (node?.kind === 'menu') for (const e of node.entries) if (e.kind === 'node' && !seen.has(e.id)) queue.push(e.id);
  }
} else {
  show(start);
}
