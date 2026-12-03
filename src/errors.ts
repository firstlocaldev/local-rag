/** Every error the library throws on purpose. The message says what is wrong and how to fix it. */
export class RagError extends Error {
  override name = 'RagError';
}
