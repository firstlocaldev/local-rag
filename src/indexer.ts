import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { chunk, resolveChunkOptions, type ChunkOptions } from './chunk';
import { RagError } from './errors';
import { ignoreVanished, scanFolder } from './scan';
import type { Embedder, IndexMeta, IndexResult, Store, StoredChunk } from './types';

export const DEFAULT_MAX_FILE_BYTES = 1024 * 1024;
/** More pieces than this from one file means chunk settings that are far too small for it. */
export const MAX_CHUNKS_PER_FILE = 10_000;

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

  const chunkOptions = resolveChunkOptions(o.chunk);
  await claimStore(o.store, { root: await realpath(dir), model: o.embedder.id, ...chunkOptions });

  const maxBytes = o.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const { files, skipped } = await scanFolder(dir);
  const known = await o.store.listFiles();
  const result: IndexResult = { added: 0, updated: 0, removed: 0, unchanged: 0, skipped };
  const present = new Set<string>();

  try {
    for (const file of files) {
      const read = await readText(file.absolute, maxBytes);
      if (!read) continue; // vanished while we worked
      if ('skip' in read) {
        skipped.push({ path: file.path, reason: read.skip });
        continue;
      }
      const hash = createHash('sha256').update(read.text).digest('hex');
      const previous = known.get(file.path);
      if (previous === hash) {
        present.add(file.path);
        result.unchanged++;
        continue;
      }
      const pieces = chunk(read.text, chunkOptions);
      if (pieces.length > MAX_CHUNKS_PER_FILE) {
        skipped.push({ path: file.path, reason: 'too-large' });
        continue;
      }
      present.add(file.path);
      await o.store.replaceFile(file.path, hash, await embedPieces(file.path, pieces, o.embedder));
      if (previous === undefined) result.added++;
      else result.updated++;
    }
    for (const path of known.keys()) {
      if (!present.has(path)) {
        await o.store.removeFile(path);
        result.removed++;
      }
    }
  } catch (e) {
    // Keep the finished files, but never let a failed save hide the real error.
    await o.store.flush?.().catch(() => undefined);
    throw e;
  }
  await o.store.flush?.();
  return result;
}

/** An index belongs to one folder, one model and one chunk setting; anything else would silently wipe or mix it. */
async function claimStore(store: Store, wanted: IndexMeta): Promise<void> {
  const have = await store.getMeta();
  if (!have) return store.setMeta(wanted);
  const same = have.root === wanted.root && have.model === wanted.model && have.size === wanted.size && have.overlap === wanted.overlap;
  if (!same) {
    throw new RagError(
      `This index belongs to ${describe(have)} and cannot be used for ${describe(wanted)}. Use another --store (or store file), or delete this one.`,
    );
  }
}

const describe = (m: IndexMeta) => `${m.root} (model ${m.model ?? 'unnamed'}, chunk size ${m.size}, overlap ${m.overlap})`;

async function embedPieces(path: string, pieces: { text: string; line: number }[], embedder: Embedder): Promise<StoredChunk[]> {
  if (pieces.length === 0) return [];
  const vectors = await embedder.embed(pieces.map((c) => c.text));
  return pieces.map((c, i) => ({ path, line: c.line, text: c.text, vector: vectors[i]! }));
}

async function readText(absolute: string, maxBytes: number): Promise<{ text: string } | { skip: 'too-large' | 'binary' } | undefined> {
  const info = await stat(absolute).catch(ignoreVanished);
  if (!info) return undefined;
  if (info.size > maxBytes) return { skip: 'too-large' };
  const bytes = await readFile(absolute).catch(ignoreVanished);
  if (!bytes) return undefined;
  if (bytes.includes(0)) return { skip: 'binary' }; // a NUL byte anywhere means it is not text
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { skip: 'binary' };
  }
}
