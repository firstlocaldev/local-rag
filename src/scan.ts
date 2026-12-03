import { readdir, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { SkippedFile } from './types';

const TEXT_EXTENSIONS = /\.(md|txt)$/i;
const IGNORED_FOLDERS = new Set(['node_modules']);

export interface FoundFile {
  /** Path relative to the root, with `/`. */
  path: string;
  absolute: string;
}

/**
 * Lists .md/.txt files under `root`. Links are never followed, and each file's real path
 * must still be inside the real root, so nothing outside the folder can be read.
 */
export async function scanFolder(root: string): Promise<{ files: FoundFile[]; skipped: SkippedFile[] }> {
  const realRoot = await realpath(root);
  const inside = realRoot.endsWith(sep) ? realRoot : realRoot + sep; // a drive root already ends with the separator
  const files: FoundFile[] = [];
  const skipped: SkippedFile[] = [];

  async function walk(absolute: string, relative: string): Promise<void> {
    const entries = await readdir(absolute, { withFileTypes: true }).catch(ignoreVanished);
    if (!entries) return;
    entries.sort((a, b) => (a.name < b.name ? -1 : 1)); // stable order for reports
    for (const entry of entries) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      const full = join(absolute, entry.name);
      if (entry.isSymbolicLink()) {
        skipped.push({ path, reason: 'symlink' });
      } else if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !IGNORED_FOLDERS.has(entry.name)) await walk(full, path);
      } else if (entry.isFile() && TEXT_EXTENSIONS.test(entry.name)) {
        const real = await realpath(full).catch(ignoreVanished);
        if (real === undefined) continue;
        if (real.startsWith(inside)) files.push({ path, absolute: full });
        else skipped.push({ path, reason: 'symlink' });
      }
    }
  }

  await walk(root, '');
  return { files, skipped };
}

/** A file or folder deleted while we scan is not an error: it is just no longer there. */
export function ignoreVanished(e: unknown): undefined {
  if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
  throw e;
}
