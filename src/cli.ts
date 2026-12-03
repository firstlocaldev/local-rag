import { parseArgs } from 'node:util';
import { openAICompatibleChat } from './chat';
import { openAICompatibleEmbedder } from './embedder';
import { RagError } from './errors';
import { createRag, DEFAULT_MIN_SCORE } from './rag';
import { DEFAULT_TOP_K } from './search';
import { jsonFileStore } from './store';
import { escapeControl } from './text';

export interface Io {
  out(line: string): void;
  err(line: string): void;
}

const USAGE = `Usage:
  local-rag index <dir>
  local-rag ask "<question>"

Options:
  --embed-model <name>   embedding model (env LOCAL_RAG_EMBED_MODEL)
  --chat-model <name>    chat model, for ask (env LOCAL_RAG_CHAT_MODEL)
  --base-url <url>       model server (env LOCAL_RAG_BASE_URL, default http://localhost:1234/v1)
  --store <file>         index file (default .local-rag/index.json)
  --top-k <n>            chunks used for an answer (default ${DEFAULT_TOP_K})
  --min-score <0..1>     ignore weaker matches (default ${DEFAULT_MIN_SCORE})
API key: env LOCAL_RAG_API_KEY (if your server needs one).`;

/** Runs the command line tool; returns the exit code. Kept apart from bin.ts so tests can call it. */
export async function main(argv: string[], env: Record<string, string | undefined>, io: Io): Promise<number> {
  try {
    return await run(argv, env, io);
  } catch (e) {
    if (e instanceof RagError) {
      io.err(escapeControl(e.message));
    } else if (e instanceof UsageError) {
      io.err(`${e.message}\n\n${USAGE}`);
    } else {
      io.err(`Unexpected error: ${escapeControl((e as Error).message)}`);
    }
    return 1;
  }
}

class UsageError extends Error {}

async function run(argv: string[], env: Record<string, string | undefined>, io: Io): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        'base-url': { type: 'string' },
        'embed-model': { type: 'string' },
        'chat-model': { type: 'string' },
        store: { type: 'string' },
        'top-k': { type: 'string' },
        'min-score': { type: 'string' },
      },
    });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  const { values, positionals } = parsed;
  const [command, argument, ...extra] = positionals;
  if ((command !== 'index' && command !== 'ask') || !argument || extra.length > 0) {
    throw new UsageError(command ? 'Wrong command or arguments.' : 'No command given.');
  }

  const baseUrl = values['base-url'] ?? env.LOCAL_RAG_BASE_URL;
  const apiKey = env.LOCAL_RAG_API_KEY;
  const embedModel = values['embed-model'] ?? env.LOCAL_RAG_EMBED_MODEL;
  if (!embedModel) throw new UsageError('Missing embedding model: pass --embed-model or set LOCAL_RAG_EMBED_MODEL.');

  const chatModel = values['chat-model'] ?? env.LOCAL_RAG_CHAT_MODEL;
  if (command === 'ask' && !chatModel) throw new UsageError('Missing chat model: pass --chat-model or set LOCAL_RAG_CHAT_MODEL.');

  const rag = createRag({
    embedder: openAICompatibleEmbedder({ baseUrl, model: embedModel, apiKey }),
    chat: chatModel ? openAICompatibleChat({ baseUrl, model: chatModel, apiKey }) : undefined,
    store: jsonFileStore(values.store ?? '.local-rag/index.json'),
    topK: number('top-k', values['top-k']),
    minScore: number('min-score', values['min-score']),
  });

  if (command === 'index') {
    const r = await rag.index(argument);
    io.out(`Indexed ${escapeControl(argument)}: added ${r.added}, updated ${r.updated}, removed ${r.removed}, unchanged ${r.unchanged}.`);
    for (const s of r.skipped) io.out(`Skipped ${escapeControl(s.path)} (${s.reason})`);
    return 0;
  }

  const answer = await rag.ask(argument);
  io.out(escapeControl(answer.answer, true));
  if (answer.sources.length > 0) {
    io.out('\nSources:');
    for (const s of answer.sources) io.out(`  ${escapeControl(s.path)}:${s.line}  (${s.score.toFixed(2)})`);
  }
  return 0;
}

function number(name: string, raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(n)) throw new UsageError(`--${name} must be a number, got "${raw}"`);
  return n;
}
