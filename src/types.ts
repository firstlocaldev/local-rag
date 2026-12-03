export interface Chunk {
  text: string;
  /** 1-based line where the chunk starts. */
  line: number;
}

/** A chunk as kept in a store: where it came from and its embedding. */
export interface StoredChunk extends Chunk {
  /** Path relative to the indexed folder, always with `/`. */
  path: string;
  vector: number[];
}

export interface Embedder {
  /** Model name. Saved in the index so another model cannot be mixed in. */
  id?: string;
  /** One vector per text, in the same order. */
  embed(texts: string[]): Promise<number[][]>;
}

export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatModel {
  complete(messages: Message[]): Promise<string>;
}

/** What an index was built from; it must match on every `index` run. */
export interface IndexMeta {
  /** Real path of the indexed folder. */
  root: string;
  model?: string;
  size: number;
  overlap: number;
}

export interface Store {
  getMeta(): Promise<IndexMeta | undefined>;
  setMeta(meta: IndexMeta): Promise<void>;
  /** Indexed files: relative path -> content hash. */
  listFiles(): Promise<Map<string, string>>;
  replaceFile(path: string, hash: string, chunks: StoredChunk[]): Promise<void>;
  removeFile(path: string): Promise<void>;
  allChunks(): Promise<StoredChunk[]>;
  /** Persist to disk if the store has a disk. Called after indexing. */
  flush?(): Promise<void>;
}

export interface Hit {
  path: string;
  line: number;
  text: string;
  score: number;
}

export interface Source {
  path: string;
  line: number;
  score: number;
}

export interface SkippedFile {
  path: string;
  reason: 'symlink' | 'too-large' | 'binary';
}

export interface IndexResult {
  added: number;
  updated: number;
  removed: number;
  unchanged: number;
  skipped: SkippedFile[];
}

export interface AskResult {
  found: boolean;
  answer: string;
  sources: Source[];
}
