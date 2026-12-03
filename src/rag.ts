import { answerFromHits } from './ask';
import type { ChunkOptions } from './chunk';
import { indexFolder } from './indexer';
import { DEFAULT_TOP_K, searchChunks } from './search';
import { memoryStore } from './store';
import { RagError } from './errors';
import type { AskResult, ChatModel, Embedder, Hit, IndexResult, Store } from './types';

export interface RagOptions {
  embedder: Embedder;
  /** Needed only for `ask`. */
  chat?: ChatModel;
  /** Where chunks live. Default: memory (lost on exit); use jsonFileStore to keep them. */
  store?: Store;
  chunk?: ChunkOptions;
  /** Files above this are skipped. Default 1 MiB. */
  maxFileBytes?: number;
  /** Chunks scoring below this are not shown to the chat model. Default 0.3. */
  minScore?: number;
  /** How many chunks `ask` uses. Default 5. */
  topK?: number;
}

export interface Rag {
  index(dir: string): Promise<IndexResult>;
  search(query: string, k?: number): Promise<Hit[]>;
  ask(query: string): Promise<AskResult>;
}

export const DEFAULT_MIN_SCORE = 0.3;

export function createRag(options: RagOptions): Rag {
  const store = options.store ?? memoryStore();
  const { embedder, chat } = options;
  const minScore = options.minScore ?? DEFAULT_MIN_SCORE;
  const topK = options.topK ?? DEFAULT_TOP_K;

  return {
    index: (dir) => indexFolder(dir, { embedder, store, chunk: options.chunk, maxFileBytes: options.maxFileBytes }),
    search: (query, k = DEFAULT_TOP_K) => searchChunks(query, k, embedder, store),
    async ask(query) {
      if (!chat) throw new RagError('ask() needs a chat model: pass `chat` (for example openAICompatibleChat) to createRag.');
      if ((await store.allChunks()).length === 0) throw new RagError('The index is empty, run `local-rag index <dir>` first.');
      const hits = await searchChunks(query, topK, embedder, store);
      return answerFromHits(query, hits.filter((h) => h.score >= minScore), chat);
    },
  };
}
