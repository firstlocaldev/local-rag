import { RagError } from './errors';
import type { Chunk } from './types';

export interface ChunkOptions {
  /** Maximum characters per chunk. */
  size?: number;
  /** Characters shared between neighbouring pieces of one long paragraph. */
  overlap?: number;
}

export const DEFAULT_CHUNK_SIZE = 800;
export const DEFAULT_CHUNK_OVERLAP = 100;

interface Line {
  text: string;
  no: number;
}
interface Word {
  text: string;
  line: number;
}

const HEADING = /^#{1,6}\s/;

/** Fills in defaults and checks the values. Overlap below half of size guarantees every piece moves forward by half a chunk or more. */
export function resolveChunkOptions(options: ChunkOptions = {}): Required<ChunkOptions> {
  const { size = DEFAULT_CHUNK_SIZE, overlap = DEFAULT_CHUNK_OVERLAP } = options;
  if (!Number.isInteger(size) || size < 1) throw new RagError(`chunk size must be an integer >= 1, got ${size}`);
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= size / 2) {
    throw new RagError(`chunk overlap must be an integer from 0 to less than half of size (size ${size}), got ${overlap}`);
  }
  return { size, overlap };
}

/** Cuts text into pieces of at most `size` characters along headings and paragraphs, never inside a word. */
export function chunk(text: string, options: ChunkOptions = {}): Chunk[] {
  const { size, overlap } = resolveChunkOptions(options);

  const out: Chunk[] = [];
  let pending: { text: string; line: number } | undefined;
  const flush = () => {
    if (pending) out.push(pending);
    pending = undefined;
  };

  for (const block of splitBlocks(text)) {
    const body = block.lines.map((l) => l.text).join('\n');
    if (body.length > size) {
      flush();
      out.push(...splitLongBlock(block.lines, size, overlap));
    } else if (!block.heading && pending && pending.text.length + 2 + body.length <= size) {
      pending.text += `\n\n${body}`;
    } else {
      flush();
      pending = { text: body, line: block.lines[0]!.no };
    }
  }
  flush();
  return out;
}

/** Paragraphs separated by blank lines; a heading line always opens a new block. */
function splitBlocks(text: string): { lines: Line[]; heading: boolean }[] {
  const blocks: { lines: Line[]; heading: boolean }[] = [];
  let current: Line[] = [];
  let heading = false;
  const close = () => {
    if (current.length) blocks.push({ lines: current, heading });
    current = [];
    heading = false;
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trimEnd();
    if (line.trim() === '') return close();
    if (HEADING.test(line)) {
      close();
      heading = true;
    }
    current.push({ text: line, no: i + 1 });
  });
  close();
  return blocks;
}

/** Splits on whitespace; consecutive pieces repeat up to `overlap` characters of whole words. */
function splitLongBlock(lines: Line[], size: number, overlap: number): Chunk[] {
  const words: Word[] = lines.flatMap((l) =>
    l.text
      .split(/\s+/)
      .filter(Boolean)
      .flatMap((w) => cutWord(w, size).map((part) => ({ text: part, line: l.no }))),
  );

  const out: Chunk[] = [];
  let start = 0;
  while (start < words.length) {
    let end = start;
    let length = 0;
    while (end < words.length && length + words[end]!.text.length + (end > start ? 1 : 0) <= size) {
      length += words[end]!.text.length + (end > start ? 1 : 0);
      end++;
    }
    out.push({ text: words.slice(start, end).map((w) => w.text).join(' '), line: words[start]!.line });
    if (end >= words.length) break;
    start = Math.max(start + 1, stepBack(words, start, end, overlap));
  }
  return out;
}

/** First word index to repeat so that at most `overlap` characters are shared with the previous piece. */
function stepBack(words: Word[], start: number, end: number, overlap: number): number {
  let next = end;
  let shared = 0;
  while (next > start + 1 && shared + words[next - 1]!.text.length + (shared ? 1 : 0) <= overlap) {
    shared += words[next - 1]!.text.length + (shared ? 1 : 0);
    next--;
  }
  return next;
}

function cutWord(word: string, size: number): string[] {
  if (word.length <= size) return [word];
  // Cut between code points, so an emoji is never torn in half.
  const parts: string[] = [];
  let current = '';
  for (const point of word) {
    if (current && current.length + point.length > size) {
      parts.push(current);
      current = '';
    }
    current += point;
  }
  if (current) parts.push(current);
  return parts;
}
