import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { RagError } from './errors';
import type { IndexMeta, Store, StoredChunk } from './types';

interface FileEntry {
  hash: string;
  chunks: StoredChunk[];
}

/** Everything a store keeps. */
interface State {
  files: Map<string, FileEntry>;
  meta?: IndexMeta;
}

/** Bigger than any sane index; stops a planted file from eating all memory. */
const MAX_INDEX_FILE_BYTES = 512 * 1024 * 1024;

export function memoryStore(): Store {
  return new MapStore({ files: new Map() });
}

/** Keeps everything in memory and writes one JSON file on `flush()`. Brute-force search is enough for thousands of chunks. */
export function jsonFileStore(file: string): Store {
  return new MapStore(load(file), file);
}

class MapStore implements Store {
  constructor(
    private readonly state: State,
    private readonly file?: string,
  ) {}

  async getMeta() {
    return this.state.meta;
  }
  async setMeta(meta: IndexMeta) {
    this.state.meta = meta;
  }
  async listFiles() {
    return new Map([...this.state.files].map(([path, entry]) => [path, entry.hash]));
  }
  async replaceFile(path: string, hash: string, chunks: StoredChunk[]) {
    this.state.files.set(path, { hash, chunks });
  }
  async removeFile(path: string) {
    this.state.files.delete(path);
  }
  async allChunks() {
    return [...this.state.files.values()].flatMap((e) => e.chunks);
  }
  async flush() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    // Unique temp name + rename: a crash never leaves a half-written index, two writers never share a temp file.
    const tmp = `${this.file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ version: 1, meta: this.state.meta, files: Object.fromEntries(this.state.files) }));
      renameSync(tmp, this.file);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  }
}

function load(file: string): State {
  let raw: string;
  try {
    if (statSync(file).size > MAX_INDEX_FILE_BYTES) throw new RagError(`The index file ${file} is unreasonably large. Delete it and run index again.`);
    raw = readFileSync(file, 'utf8');
  } catch (e) {
    if (e instanceof RagError) throw e;
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { files: new Map() };
    throw new RagError(`Cannot read the index file ${file}: ${(e as Error).message}`, { cause: e });
  }
  try {
    return parse(JSON.parse(raw));
  } catch (e) {
    throw new RagError(`The index file ${file} is damaged (${(e as Error).message}). Delete it and run index again.`, { cause: e });
  }
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function parse(data: unknown): State {
  if (!isObject(data) || data.version !== 1 || !isObject(data.files)) throw new Error('unexpected layout');
  const files = new Map<string, FileEntry>();
  let vectorSize: number | undefined;
  for (const [path, entry] of Object.entries(data.files)) {
    if (!isObject(entry) || typeof entry.hash !== 'string' || !Array.isArray(entry.chunks)) throw new Error(`bad entry for ${path}`);
    for (const c of entry.chunks) {
      if (!isObject(c) || c.path !== path || typeof c.text !== 'string' || !Number.isInteger(c.line)) throw new Error(`bad chunk in ${path}`);
      const v = c.vector;
      if (!Array.isArray(v) || v.length === 0 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new Error(`bad vector in ${path}`);
      vectorSize ??= v.length;
      if (v.length !== vectorSize) throw new Error(`vector sizes differ in ${path}`);
    }
    files.set(path, { hash: entry.hash, chunks: entry.chunks as StoredChunk[] });
  }
  return { files, meta: parseMeta(data.meta) };
}

function parseMeta(m: unknown): IndexMeta | undefined {
  if (m === undefined) return undefined;
  if (!isObject(m) || typeof m.root !== 'string' || !Number.isInteger(m.size) || !Number.isInteger(m.overlap) || (m.model !== undefined && typeof m.model !== 'string')) {
    throw new Error('bad meta');
  }
  return m as unknown as IndexMeta;
}
