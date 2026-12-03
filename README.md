# local-rag

[![CI](https://github.com/firstlocaldev/local-rag/actions/workflows/ci.yml/badge.svg)](https://github.com/firstlocaldev/local-rag/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![version](https://img.shields.io/badge/version-0.1.0-informational)

Ask questions about your own markdown and text files without sending a byte to the cloud.
The tool splits a folder of `.md` / `.txt` files into chunks, embeds them with a model you host yourself
(LM Studio, Ollama, llama.cpp), picks the chunks closest to your question and has a local chat model answer from them,
citing `file:line`. No runtime dependencies.

## Install

```sh
npm install github:firstlocaldev/local-rag
```

The package is built on install (`prepare` runs `tsup`). It is not published to the npm registry.

## Example

```ts
import { createRag, openAICompatibleEmbedder, openAICompatibleChat, jsonFileStore } from 'local-rag';

const rag = createRag({
  embedder: openAICompatibleEmbedder({ model: 'nomic-embed-text-v1.5' }), // LM Studio on :1234 by default
  chat: openAICompatibleChat({ model: 'qwen2.5-7b-instruct' }),
  store: jsonFileStore('.local-rag/index.json'), // omit to keep the index in memory only
});

await rag.index('./docs'); // only new or changed files are embedded
const { answer, sources } = await rag.ask('How do I add a referral link?');
console.log(answer, sources); // sources: [{ path: 'referral/README.md', line: 12, score: 0.71 }]
```

`rag.search(query, k)` returns the closest chunks without calling a chat model.
If nothing in the folder matches, `ask` says it could not find an answer and does not call the chat model.

## Settings

| Option | Where | Default | Meaning |
|---|---|---|---|
| `baseUrl` | embedder, chat | `http://localhost:1234/v1` | OpenAI-compatible API root (Ollama: `http://localhost:11434/v1`). Must be http(s). |
| `model` | embedder, chat | required | Model name as your server shows it. |
| `apiKey` | embedder, chat | none | Sent as a Bearer token if your server wants one. |
| `timeoutMs` | embedder, chat | 60000 | Per request. |
| `batchSize` | embedder | 32 | Texts per embeddings request. |
| `store` | `createRag` | memory | `memoryStore()`, `jsonFileStore(file)` or your own object implementing `Store`. |
| `chunk.size` / `chunk.overlap` | `createRag` | 800 / 100 | Characters per chunk; shared characters when a long paragraph is split (overlap must be below half of size). |
| `maxFileBytes` | `createRag` | 1 MiB | Bigger files are skipped. |
| `minScore` | `createRag` | 0.3 | Matches below this cosine score are not used for answers. Models differ; tune it. |
| `topK` | `createRag` | 5 | Chunks given to the chat model. |

Swap any part: `Embedder` is `{ embed(texts) }`, `ChatModel` is `{ complete(messages) }`, `Store` is a small async interface (see `src/types.ts`).

## What gets indexed

- Only `.md` and `.txt`. Folders starting with `.` and `node_modules` are skipped.
- Links are never followed, and nothing outside the folder you pass is read. Skipped files are listed in the result of `index` with a reason (`symlink`, `too-large`, `binary`).
- Changed files are re-embedded, deleted files are removed from the index. One index file belongs to one folder.
- One index file belongs to one folder, one embedding model and one chunk setting. Using it for anything else stops with an error; use another `--store`, or delete the index and build it again.
- `baseUrl` must not contain a password; use `apiKey`.

## Command line

```
export LOCAL_RAG_EMBED_MODEL=nomic-embed-text-v1.5
export LOCAL_RAG_CHAT_MODEL=qwen2.5-7b-instruct

npx local-rag index ./docs
npx local-rag ask "How do I add a referral link?"
```

`index` prints a summary and lists what it skipped (real output; the embedding server was a stand-in here, so no answer is shown):

```
$ npx local-rag index ./docs
Indexed ./docs: added 2, updated 0, removed 0, unchanged 0.
Skipped blob.txt (binary)
```

`ask` prints the answer, then a `Sources:` list with `path:line  (score)`.

Options: `--embed-model`, `--chat-model`, `--base-url` (or the `LOCAL_RAG_*` variables), `--store` (default `.local-rag/index.json`), `--top-k`, `--min-score`.
An API key, if needed, is read from `LOCAL_RAG_API_KEY` only.

## Development

```
npm install
npm test
npm run build
```

Behaviour is described in [SPEC.md](SPEC.md). MIT license.
