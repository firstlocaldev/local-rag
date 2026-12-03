import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { chunk, type ChunkOptions } from './chunk';
import { RagError } from './errors';
import { scanFolder } from './scan';
import type { Embedder, IndexResult, Store, StoredChunk } from './types';

export const DEFAULT_MAX_FILE_BYTES = 1024 * 1024;
const BINARY_SNIFF_BYTES = 8000;

export interface IndexerOptions {
  embedder: Embedder;
  store: Store;
  chunk?: ChunkOptions;
  maxFileBytes?: number;
}

/** Brings the store in line with the folder: new and changed files are embedded, deleted ones are dropped. */
export async function indexFolder(dir: string, o: IndexerOptions): Promise<IndexResult> {
  const info = await stat(dir).catch(() => undefined);
  if (!info) throw new RagError(`Folder not found: ${dir}`);
  if (!info.isDirectory()) throw new RagError(`Not a folder: ${dir}. Pass the folder that holds your .md/.txt files.`);

  const maxBytes = o.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const { files, skipped } = await scanFolder(dir);
  const known = await o.store.listFiles();
  const result: IndexResult = { added: 0, updated: 0, removed: 0, unchanged: 0, skipped };
  const present = new Set<string>();

  try {
    for (const file of files) {
      const read = await readText(file.absolute, maxBytes);
      if ('text' in read) {
        present.add(file.path);
        const hash = createHash('sha256').update(read.text).digest('hex');
        const previous = known.get(file.path);
        if (previous === hash) {
          result.unchanged++;
          continue;
        }
        await o.store.replaceFile(file.path, hash, await embedChunks(file.path, read.text, o));
        if (previous === undefined) result.added++;
        else result.updated++;
      } else {
        skipped.push({ path: file.path, reason: read.skip });
      }
    }
    for (const path of known.keys()) {
      if (!present.has(path)) {
        await o.store.removeFile(path);
        result.removed++;
      }
    }
  } finally {
    await o.store.flush?.();
  }
  return result;
}

async function embedChunks(path: string, content: string, o: IndexerOptions): Promise<StoredChunk[]> {
  const chunks = chunk(content, o.chunk);
  if (chunks.length === 0) return [];
  const vectors = await o.embedder.embed(chunks.map((c) => c.text));
  return chunks.map((c, i) => ({ path, line: c.line, text: c.text, vector: vectors[i]! }));
}

async function readText(absolute: string, maxBytes: number): Promise<{ text: string } | { skip: 'too-large' | 'binary' }> {
  if ((await stat(absolute)).size > maxBytes) return { skip: 'too-large' };
  const bytes = await readFile(absolute);
  if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return { skip: 'binary' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { skip: 'binary' };
  }
}
