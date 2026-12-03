import { RagError } from './errors';

export const DEFAULT_BASE_URL = 'http://localhost:1234/v1'; // LM Studio
export const DEFAULT_TIMEOUT_MS = 60_000;

export interface ServerOptions {
  /** OpenAI-compatible API root, e.g. http://localhost:11434/v1 for Ollama. */
  baseUrl?: string;
  model: string;
  apiKey?: string;
  timeoutMs?: number;
}

/** Checked once at creation: the address comes from configuration only, and only over http(s). */
export function checkServerOptions(o: ServerOptions): string {
  if (!o.model || !o.model.trim()) throw new RagError('model name is required (the name shown in your model server)');
  const baseUrl = (o.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    // The text is not echoed: it may contain a password.
    throw new RagError('baseUrl is not a valid URL (expected something like http://localhost:1234/v1)');
  }
  if (url.username || url.password) throw new RagError('baseUrl must not contain a user name or password. Pass the key as apiKey instead.');
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new RagError(`baseUrl must start with http:// or https://, got ${url.protocol}`);
  }
  return baseUrl;
}

/** POST JSON to the model server and return the parsed JSON; every failure becomes a RagError that says what to do. */
export async function postJson(baseUrl: string, path: string, body: unknown, o: ServerOptions): Promise<unknown> {
  const url = `${baseUrl}${path}`;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (o.apiKey) headers.authorization = `Bearer ${o.apiKey}`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(o.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      redirect: 'error', // a model server has no reason to redirect; never follow it elsewhere
    });
  } catch {
    throw new RagError(
      `Could not reach the model server at ${baseUrl}. Start LM Studio or Ollama, load the model and check baseUrl.`,
    );
  }

  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const message = (json as { error?: { message?: unknown } } | undefined)?.error?.message;
    throw new RagError(`Model server answered ${res.status}: ${typeof message === 'string' ? message : text.slice(0, 200)}`);
  }
  if (json === undefined) throw new RagError(`Model server at ${baseUrl} did not return JSON.`);
  return json;
}
