import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fakeVector } from './fake-embedder';

export interface StubServer {
  baseUrl: string;
  /** Parsed JSON bodies of every request, by path. */
  requests: { path: string; body: any; auth: string | undefined }[];
  /** Override what the server answers. Return undefined to use the default behaviour. */
  override: ((path: string, body: any) => { status: number; body: unknown } | undefined) | undefined;
  chatReply: string;
  close(): Promise<void>;
}

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

/** Minimal OpenAI-compatible server: /v1/embeddings (fake vectors) and /v1/chat/completions. */
export async function startStubServer(): Promise<StubServer> {
  const stub: StubServer = {
    baseUrl: '',
    requests: [],
    override: undefined,
    chatReply: 'Stub answer.',
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
  const server: Server = createServer(async (req, res) => {
    const body = await readBody(req);
    const path = req.url ?? '';
    stub.requests.push({ path, body, auth: req.headers.authorization });
    const forced = stub.override?.(path, body);
    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    if (forced) return send(forced.status, forced.body);
    if (path === '/v1/embeddings') {
      const input: string[] = Array.isArray(body.input) ? body.input : [body.input];
      // Reversed on purpose: clients must use `index`, not array order.
      const data = input.map((t, index) => ({ index, embedding: fakeVector(t) })).reverse();
      return send(200, { data });
    }
    if (path === '/v1/chat/completions') {
      return send(200, { choices: [{ message: { role: 'assistant', content: stub.chatReply } }] });
    }
    send(404, { error: { message: 'not found' } });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  stub.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  return stub;
}
