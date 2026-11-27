/**
 * Read-only file serving confined to one folder: the built web client and the
 * benchmark results. Paths are decoded segment by segment and any segment that could
 * leave the folder, hide a file or smuggle a separator is refused; the final file's
 * real path (symlinks resolved) must still lie inside the folder's real path.
 */
import { open, readFile, realpath } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import type { FileHandle } from 'node:fs/promises';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  '.tsv': 'text/plain; charset=utf-8',
  '.jsonl': 'text/plain; charset=utf-8',
  '.ndjson': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
};

export function contentTypeOf(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Splits a raw URL path (after the route prefix) into safe segments, or `null` when it
 * is malformed or tries to leave the folder. Empty segments (`a//b`, a trailing `/`) are dropped.
 */
export function safeSegments(rawPath: string): string[] | null {
  const segments: string[] = [];
  for (const raw of rawPath.split('/')) {
    if (raw === '') continue;
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (segment.startsWith('.') || /[/\\\u0000-\u001F\u007F]/.test(segment) || segment.length > 255) return null;
    segments.push(segment);
  }
  return segments.length > 64 ? null : segments;
}

export interface OpenedFile {
  readonly handle: FileHandle;
  readonly size: number;
  readonly path: string;
}

/**
 * Opens a regular file inside `root`. `null` when the path is unsafe, missing, a
 * directory, or (through a symlink) outside `root`.
 */
export async function openInside(root: string, segments: readonly string[]): Promise<OpenedFile | null> {
  let realRoot: string;
  let realFile: string;
  try {
    realRoot = await realpath(root);
    realFile = await realpath(join(realRoot, ...segments));
  } catch {
    return null;
  }
  if (!realFile.startsWith(realRoot + sep)) return null;
  let handle: FileHandle | undefined;
  try {
    handle = await open(realFile, 'r');
    const stat = await handle.stat();
    if (!stat.isFile()) {
      await handle.close();
      return null;
    }
    return { handle, size: stat.size, path: realFile };
  } catch {
    await handle?.close().catch(() => {});
    return null;
  }
}

/** Reads a file inside `root` as UTF-8 text, or `null`. Refuses files over `maxBytes`. */
export async function readTextInside(root: string, segments: readonly string[], maxBytes: number): Promise<string | null | 'too-large'> {
  const file = await openInside(root, segments);
  if (file === null) return null;
  try {
    if (file.size > maxBytes) return 'too-large';
    return await readFile(file.handle, 'utf8');
  } finally {
    await file.handle.close().catch(() => {});
  }
}
