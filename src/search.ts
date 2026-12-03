import { RagError } from './errors';
import type { Embedder, Hit, Store } from './types';

export const DEFAULT_TOP_K = 5;
export const MAX_TOP_K = 100;

export async function searchChunks(query: string, k: number, embedder: Embedder, store: Store): Promise<Hit[]> {
  if (typeof query !== 'string' || query.trim() === '') throw new RagError('The question is empty.');
  if (!Number.isInteger(k) || k < 1 || k > MAX_TOP_K) throw new RagError(`k must be an integer from 1 to ${MAX_TOP_K}, got ${k}`);

  const chunks = await store.allChunks();
  if (chunks.length === 0) return [];
  const [vector] = await embedder.embed([query]);
  if (!vector) throw new RagError('The embedding server returned no vector for the question.');

  return chunks
    .map((c) => ({ path: c.path, line: c.line, text: c.text, score: cosine(vector, c.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new RagError(
      `The index was built with vectors of size ${b.length} but the current model gives ${a.length}. Delete the index and rebuild it with the same model.`,
    );
  }
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}
