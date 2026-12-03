import { describe, expect, it } from 'vitest';
import { chunk, RagError } from '../src/index';

describe('chunk', () => {
  it('returns nothing for empty or whitespace text', () => {
    expect(chunk('')).toEqual([]);
    expect(chunk('  \n\n \t')).toEqual([]);
  });

  it('keeps a short text as one chunk starting at line 1', () => {
    expect(chunk('hello\nworld')).toEqual([{ text: 'hello\nworld', line: 1 }]);
  });

  it('starts a new chunk at every heading and reports its line', () => {
    const text = '# One\nfirst\n\n## Two\nsecond\n\nmore';
    expect(chunk(text)).toEqual([
      { text: '# One\nfirst', line: 1 },
      { text: '## Two\nsecond\n\nmore', line: 4 },
    ]);
  });

  it('packs paragraphs up to size and then starts a new chunk', () => {
    const text = 'aaaa aaaa\n\nbbbb bbbb\n\ncccc cccc';
    const out = chunk(text, { size: 20, overlap: 0 });
    expect(out.map((c) => c.text)).toEqual(['aaaa aaaa\n\nbbbb bbbb', 'cccc cccc']);
    expect(out.map((c) => c.line)).toEqual([1, 5]);
  });

  it('splits a long paragraph on whole words with overlap', () => {
    const words = Array.from({ length: 40 }, (_, i) => `word${i}`);
    const out = chunk(words.join(' '), { size: 50, overlap: 15 });
    expect(out.length).toBeGreaterThan(2);
    for (const c of out) {
      expect(c.text.length).toBeLessThanOrEqual(50);
      for (const w of c.text.split(' ')) expect(words).toContain(w);
    }
    // neighbours share words
    for (let i = 1; i < out.length; i++) {
      const prevWords = out[i - 1]!.text.split(' ');
      expect(prevWords).toContain(out[i]!.text.split(' ')[0]);
    }
    // nothing lost
    const seen = new Set(out.flatMap((c) => c.text.split(' ')));
    expect(seen.size).toBe(40);
  });

  it('reports the right line for pieces of a long paragraph', () => {
    const text = `${'alpha '.repeat(10).trim()}\n${'beta '.repeat(10).trim()}`;
    const out = chunk(text, { size: 30, overlap: 0 });
    expect(out[0]!.line).toBe(1);
    expect(out[out.length - 1]!.line).toBe(2);
  });

  it('cuts a single word longer than size, and only then', () => {
    const out = chunk('x'.repeat(25), { size: 10, overlap: 0 });
    expect(out.map((c) => c.text.length)).toEqual([10, 10, 5]);
  });

  it('never produces empty chunks or chunks above size, and handles CRLF', () => {
    const text = '# T\r\n\r\npara one is here\r\n\r\n\r\n\r\npara two is here\r\n';
    for (const c of chunk(text, { size: 25, overlap: 5 })) {
      expect(c.text.trim().length).toBeGreaterThan(0);
      expect(c.text.length).toBeLessThanOrEqual(25);
      expect(c.text).not.toContain('\r');
    }
  });

  it('rejects bad options with a clear error', () => {
    expect(() => chunk('a', { size: 0 })).toThrow(RagError);
    expect(() => chunk('a', { size: 1.5 })).toThrow(/size/);
    expect(() => chunk('a', { size: 10, overlap: 10 })).toThrow(/overlap/);
    expect(() => chunk('a', { size: 10, overlap: -1 })).toThrow(/overlap/);
  });

  it('handles a huge text quickly', () => {
    const big = 'lorem ipsum dolor sit amet\n\n'.repeat(50_000);
    const t = Date.now();
    expect(chunk(big).length).toBeGreaterThan(100);
    expect(Date.now() - t).toBeLessThan(3000);
  });
});
