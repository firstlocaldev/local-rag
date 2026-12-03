import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { jsonFileStore, memoryStore, RagError, type Store } from '../src/index';

const chunkOf = (path: string, n: number) => ({ path, line: n, text: `t${n}`, vector: [n, 1] });
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'rag-store-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function contract(name: string, make: () => Store) {
  describe(name, () => {
    it('starts empty', async () => {
      const s = make();
      expect((await s.listFiles()).size).toBe(0);
      expect(await s.allChunks()).toEqual([]);
    });

    it('replaces and removes files', async () => {
      const s = make();
      await s.replaceFile('a.md', 'h1', [chunkOf('a.md', 1), chunkOf('a.md', 2)]);
      await s.replaceFile('b.md', 'h2', [chunkOf('b.md', 1)]);
      expect((await s.allChunks()).length).toBe(3);
      await s.replaceFile('a.md', 'h3', [chunkOf('a.md', 9)]);
      expect((await s.listFiles()).get('a.md')).toBe('h3');
      expect((await s.allChunks()).length).toBe(2);
      await s.removeFile('b.md');
      expect([...(await s.listFiles()).keys()]).toEqual(['a.md']);
      await s.removeFile('missing.md'); // no error
    });
  });
}

contract('memoryStore', () => memoryStore());
contract('jsonFileStore', () => jsonFileStore(join(tmp(), 'sub', 'index.json')));

describe('jsonFileStore persistence', () => {
  it('writes on flush only and reloads the same data', async () => {
    const file = join(tmp(), 'deep', 'i.json');
    const s = jsonFileStore(file);
    await s.replaceFile('a.md', 'h', [chunkOf('a.md', 1)]);
    expect(() => readFileSync(file)).toThrow(); // nothing written yet
    await s.flush!();
    const again = jsonFileStore(file);
    expect((await again.listFiles()).get('a.md')).toBe('h');
    expect(await again.allChunks()).toEqual([chunkOf('a.md', 1)]);
  });

  it('reports a corrupt file by name', () => {
    const file = join(tmp(), 'bad.json');
    writeFileSync(file, '{not json');
    expect(() => jsonFileStore(file)).toThrow(RagError);
    expect(() => jsonFileStore(file)).toThrow(/bad\.json/);
  });

  it('rejects a file with the wrong shape', () => {
    const file = join(tmp(), 'shape.json');
    writeFileSync(file, JSON.stringify({ version: 1, files: { 'a.md': { hash: 5 } } }));
    expect(() => jsonFileStore(file)).toThrow(RagError);
  });
});
