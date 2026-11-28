#!/usr/bin/env node
// Prepares benchmark traces for publication. Usage: node bench/scripts/redact-traces.mjs [tracesDir]
//
// It changes two things and nothing else:
//   1. Account identifiers. An API error message can name the organization that made the
//      request ("org: <uuid>"). The id is replaced with "[redacted]".
//   2. Third-party page content. A tool result that came from a site other than the bundled
//      demo site is cut to its first 600 characters. The trace keeps the original's size and
//      SHA-256 (resultBytes, resultSha256), so the full text can be fetched again and checked.
//
// Token counts, timings, answers and every other field are left as recorded. Running it twice
// changes nothing the second time. See bench/results/traces/REDACTIONS.md.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEEP_CHARS = 600;
const NOTE =
  'Cut to 600 characters for publication: third-party page content. resultBytes and resultSha256 describe the full result.';
const ORG_ID = /\borg: [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g;

/** True when a tool call's main argument addresses the gateway itself or the bundled demo site. */
function isOwnContent(argument) {
  if (typeof argument !== 'string') return false;
  const rest = argument.trim().replace(/^https?:\/\//i, '').replace(/^\/+/, '');
  if (rest === '' || rest.startsWith('@')) return true; // the root menu and its continuations
  const host = rest.split(/[/#?@]/, 1)[0].toLowerCase();
  return host === 'demo' || host === 'about';
}

function jsonFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...jsonFiles(path));
    else if (name.endsWith('.json')) out.push(path);
  }
  return out;
}

const here = dirname(fileURLToPath(import.meta.url));
const tracesDir = resolve(process.argv[2] ?? join(here, '..', 'results', 'traces'));
let files = 0;
let changed = 0;
let cut = 0;
let ids = 0;
for (const path of jsonFiles(tracesDir)) {
  files++;
  const before = readFileSync(path, 'utf8');
  const withoutIds = before.replace(ORG_ID, () => {
    ids++;
    return 'org: [redacted]';
  });
  const trace = JSON.parse(withoutIds);
  for (const call of Array.isArray(trace.toolCalls) ? trace.toolCalls : []) {
    if (typeof call.result !== 'string' || call.result.length <= KEEP_CHARS) continue;
    if (isOwnContent(call.mainArgument)) continue;
    call.result = call.result.slice(0, KEEP_CHARS);
    call.resultTruncated = true;
    call.resultRedaction = NOTE;
    cut++;
  }
  const indent = /^\{\n( +)"/.exec(before)?.[1]?.length ?? 0;
  const after = JSON.stringify(trace, null, indent) + (before.endsWith('\n') ? '\n' : '');
  if (after !== before) {
    writeFileSync(path, after);
    changed++;
  }
}
console.log(`${files} trace files read, ${changed} changed: ${cut} tool results cut, ${ids} organization ids removed.`);
