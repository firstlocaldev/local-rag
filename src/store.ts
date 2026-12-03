import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { RagError } from './errors';
import type { Store, StoredChunk } from './types';

interface FileEntry {
  hash: string;
  chunks: StoredChunk[];
}

export function memoryStore(): Store {
  return new MapStore(new Map());
}

/** Keeps everything in memory and writes one JSON file on `flush()`. Brute-force search is enough for thousands of chunks. */
export function jsonFileStore(file: string): Store {
  return new MapStore(load(file), file);
}

class MapStore implements Store {
  constructor(
    private readonly files: Map<string, FileEntry>,
    private readonly file?: string,
  ) {}

  async listFiles() {
    return new Map([...this.files].map(([path, entry]) => [path, entry.hash]));
  }
  async replaceFile(path: string, hash: string, chunks: StoredChunk[]) {
    this.files.set(path, { hash, chunks });
  }
  async removeFile(path: string) {
    this.files.delete(path);
  }
  async allChunks() {
    return [...this.files.values()].flatMap((e) => e.chunks);
  }
  async flush() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`; // write + rename: a crash never leaves a half-written index
    writeFileSync(tmp, JSON.stringify({ version: 1, files: Object.fromEntries(this.files) }));
    renameSync(tmp, this.file);
  }
}

function load(file: string): Map<string, FileEntry> {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
    throw new RagError(`Cannot read the index file ${file}: ${(e as Error).message}`, { cause: e });
  }
  try {
    const data = JSON.parse(raw) as { version?: unknown; files?: Record<string, FileEntry> };
    if (data.version !== 1 || typeof data.files !== 'object' || data.files === null) throw new Error('unexpected layout');
    for (const entry of Object.values(data.files)) {
      if (typeof entry?.hash !== 'string' || !Array.isArray(entry.chunks)) throw new Error('unexpected layout');
    }
    return new Map(Object.entries(data.files));
  } catch (e) {
    throw new RagError(`The index file ${file} is damaged (${(e as Error).message}). Delete it and run index again.`, { cause: e });
  }
}
