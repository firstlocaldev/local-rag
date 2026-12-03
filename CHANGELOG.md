# Changelog

## 0.1.0
- First release: `chunk`, OpenAI-compatible embedder and chat clients, memory and JSON-file stores, `index` (changed files only), `search`, `ask` with sources, and the `local-rag index` / `local-rag ask` command.
- Reads only inside the chosen folder (links are not followed); skips huge and binary files.
- An index remembers its folder, model and chunk settings and refuses to be reused for others; planted index files are validated; binary files are detected by a NUL byte anywhere; credentials in `baseUrl` are rejected; redirects are not followed; excerpts are fenced in the prompt; terminal control characters are escaped in output.
- No runtime dependencies; ESM + CJS + type declarations.
