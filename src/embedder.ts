import { RagError } from './errors';
import { checkServerOptions, postJson, type ServerOptions } from './http';
import type { Embedder } from './types';

export interface EmbedderOptions extends ServerOptions {
  /** Texts per request. */
  batchSize?: number;
}

const DEFAULT_BATCH_SIZE = 32;

export function openAICompatibleEmbedder(options: EmbedderOptions): Embedder {
  const baseUrl = checkServerOptions(options);
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new RagError('batchSize must be an integer >= 1');

  async function embedBatch(texts: string[]): Promise<number[][]> {
    const json = await postJson(baseUrl, '/embeddings', { model: options.model, input: texts }, options);
    const data = (json as { data?: unknown } | null)?.data;
    if (!Array.isArray(data) || data.length !== texts.length) {
      throw new RagError(`Embedding server returned ${Array.isArray(data) ? data.length : 'no'} vectors for ${texts.length} texts.`);
    }
    const vectors: (number[] | undefined)[] = new Array(texts.length);
    for (const item of data as { index?: unknown; embedding?: unknown }[]) {
      const { index, embedding } = item ?? {};
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= texts.length) {
        throw new RagError('Embedding server returned an item with a bad "index".');
      }
      if (!Array.isArray(embedding) || embedding.length === 0 || !embedding.every((x) => typeof x === 'number' && Number.isFinite(x))) {
        throw new RagError('Embedding server returned a vector that is empty or not made of numbers.');
      }
      vectors[index] = embedding as number[];
    }
    if (vectors.some((v) => v === undefined)) throw new RagError('Embedding server skipped some inputs.');
    return vectors as number[][];
  }

  return {
    id: options.model,
    async embed(texts) {
      const out: number[][] = [];
      for (let i = 0; i < texts.length; i += batchSize) out.push(...(await embedBatch(texts.slice(i, i + batchSize))));
      return out;
    },
  };
}
