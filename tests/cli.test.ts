import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../src/cli';
import { startStubServer, type StubServer } from './helpers/stub-server';

let stub: StubServer;
let work: string;
beforeEach(async () => {
  stub = await startStubServer();
  work = mkdtempSync(join(tmpdir(), 'rag-cli-'));
  writeFileSync(join(work, 'ref.md'), '# Referral\nAdd a referral link: create a code and share the link.');
});
afterEach(async () => {
  await stub.close();
  rmSync(work, { recursive: true, force: true });
});

async function run(args: string[], env: Record<string, string> = {}) {
  let out = '';
  let err = '';
  const code = await main(args, { LOCAL_RAG_BASE_URL: stub.baseUrl, ...env }, { out: (s) => (out += s + '\n'), err: (s) => (err += s + '\n') });
  return { code, out, err };
}
const models = { LOCAL_RAG_EMBED_MODEL: 'emb', LOCAL_RAG_CHAT_MODEL: 'chat' };

describe('cli', () => {
  it('indexes a folder and answers with sources', async () => {
    const store = join(work, 'idx', 'index.json');
    const a = await run(['index', work, '--store', store], models);
    expect(a.code).toBe(0);
    expect(a.out).toMatch(/added 1/i);

    stub.chatReply = 'Create a code.';
    const b = await run(['ask', 'referral link code', '--store', store], models);
    expect(b.code).toBe(0);
    expect(b.out).toContain('Create a code.');
    expect(b.out).toContain('Sources:');
    expect(b.out).toContain('ref.md:1');
  });

  it('prints usage and exits 1 for an unknown command or none', async () => {
    for (const args of [[], ['frobnicate']]) {
      const r = await run(args, models);
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/usage/i);
    }
  });

  it('asks for the model name when it is missing', async () => {
    const r = await run(['index', work]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/embed-model/);
  });

  it('prints RagError messages without a stack and exits 1', async () => {
    const r = await run(['index', join(work, 'missing'), '--store', join(work, 's.json')], models);
    expect(r.code).toBe(1);
    expect(r.err).not.toContain('    at ');
  });

  it('rejects a bad --top-k', async () => {
    const r = await run(['ask', 'q', '--top-k', 'abc', '--store', join(work, 's.json')], models);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/top-k/);
  });

  it('never takes the api key from a flag', async () => {
    const r = await run(['index', work, '--api-key', 'x', '--store', join(work, 's.json')], models);
    expect(r.code).toBe(1);
  });

  it('sends the api key from the environment', async () => {
    await run(['index', work, '--store', join(work, 's.json')], { ...models, LOCAL_RAG_API_KEY: 'secret' });
    expect(stub.requests[0]!.auth).toBe('Bearer secret');
  });
});
