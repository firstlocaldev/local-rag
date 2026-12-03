import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openAICompatibleChat, openAICompatibleEmbedder, RagError } from '../src/index';
import { fakeVector } from './helpers/fake-embedder';
import { startStubServer, type StubServer } from './helpers/stub-server';

let stub: StubServer;
beforeEach(async () => {
  stub = await startStubServer();
});
afterEach(() => stub.close());

describe('openAICompatibleEmbedder', () => {
  it('posts model and input, returns vectors in input order', async () => {
    const e = openAICompatibleEmbedder({ baseUrl: stub.baseUrl, model: 'm1' });
    const out = await e.embed(['alpha beta', 'gamma']);
    expect(out).toEqual([fakeVector('alpha beta'), fakeVector('gamma')]);
    expect(stub.requests[0]!.path).toBe('/v1/embeddings');
    expect(stub.requests[0]!.body.model).toBe('m1');
  });

  it('splits big inputs into batches', async () => {
    const e = openAICompatibleEmbedder({ baseUrl: stub.baseUrl, model: 'm', batchSize: 2 });
    const out = await e.embed(['a', 'b', 'c', 'd', 'e']);
    expect(out).toHaveLength(5);
    expect(stub.requests).toHaveLength(3);
  });

  it('returns [] for no texts without calling the server', async () => {
    const e = openAICompatibleEmbedder({ baseUrl: stub.baseUrl, model: 'm' });
    expect(await e.embed([])).toEqual([]);
    expect(stub.requests).toHaveLength(0);
  });

  it('sends the api key only when given', async () => {
    await openAICompatibleEmbedder({ baseUrl: stub.baseUrl, model: 'm' }).embed(['x']);
    await openAICompatibleEmbedder({ baseUrl: stub.baseUrl, model: 'm', apiKey: 'k' }).embed(['x']);
    expect(stub.requests[0]!.auth).toBeUndefined();
    expect(stub.requests[1]!.auth).toBe('Bearer k');
  });

  it('explains how to fix an unreachable server', async () => {
    await stub.close();
    const e = openAICompatibleEmbedder({ baseUrl: stub.baseUrl, model: 'm', timeoutMs: 2000 });
    await expect(e.embed(['x'])).rejects.toThrow(/reach.*127\.0\.0\.1.*start/i);
    stub = await startStubServer(); // so afterEach can close
  });

  it('turns an HTTP error into RagError with status and message', async () => {
    stub.override = () => ({ status: 400, body: { error: { message: 'model not loaded' } } });
    const e = openAICompatibleEmbedder({ baseUrl: stub.baseUrl, model: 'm' });
    await expect(e.embed(['x'])).rejects.toThrow(/400.*model not loaded/);
  });

  it.each([
    ['no data', { data: [] }],
    ['not an object', 'oops'],
    ['non-numeric vector', { data: [{ index: 0, embedding: ['a'] }] }],
    ['empty vector', { data: [{ index: 0, embedding: [] }] }],
    ['bad index', { data: [{ index: 5, embedding: [1] }] }],
  ])('rejects a malformed response (%s)', async (_n, body) => {
    stub.override = () => ({ status: 200, body });
    const e = openAICompatibleEmbedder({ baseUrl: stub.baseUrl, model: 'm' });
    await expect(e.embed(['x'])).rejects.toThrow(RagError);
  });

  it('accepts only http(s) base URLs', () => {
    expect(() => openAICompatibleEmbedder({ baseUrl: 'file:///etc/passwd', model: 'm' })).toThrow(/http/);
    expect(() => openAICompatibleEmbedder({ baseUrl: 'nonsense', model: 'm' })).toThrow(RagError);
  });

  it('requires a model name', () => {
    expect(() => openAICompatibleEmbedder({ model: '' })).toThrow(/model/);
  });
});

describe('openAICompatibleChat', () => {
  it('returns the assistant text and sends temperature 0', async () => {
    stub.chatReply = 'hi there';
    const c = openAICompatibleChat({ baseUrl: stub.baseUrl, model: 'chat' });
    expect(await c.complete([{ role: 'user', content: 'yo' }])).toBe('hi there');
    expect(stub.requests[0]!.body.temperature).toBe(0);
    expect(stub.requests[0]!.body.model).toBe('chat');
  });

  it('returns an empty string for an empty reply (ask decides what to do)', async () => {
    stub.override = () => ({ status: 200, body: { choices: [{ message: { content: null } }] } });
    const c = openAICompatibleChat({ baseUrl: stub.baseUrl, model: 'chat' });
    expect(await c.complete([{ role: 'user', content: 'yo' }])).toBe('');
  });

  it('rejects a response without choices', async () => {
    stub.override = () => ({ status: 200, body: {} });
    const c = openAICompatibleChat({ baseUrl: stub.baseUrl, model: 'chat' });
    await expect(c.complete([{ role: 'user', content: 'yo' }])).rejects.toThrow(RagError);
  });
});
