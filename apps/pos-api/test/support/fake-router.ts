import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

export type RouterRequest = {
  authorization?: string;
  body: {
    model: string;
    messages: { role: string; content?: unknown; tool_calls?: unknown }[];
    tools?: { function: { name: string } }[];
    stream?: boolean;
  };
};

/**
 * A model router speaking the OpenAI chat-completions stream, scripted per test: the first call of a turn asks for
 * one tool, the call after the tool answers with text. Stands in for OpenRouter (AI_PROVIDER=router).
 */
export class FakeRouter {
  requests: RouterRequest[] = [];
  toolCall: { name: string; args: string } | null = null;
  fail = false;
  /** Fail only the call after a tool answered: an error once the stream to the screen has started. */
  failAfterTool = false;
  /** Send the first words of the answer, then keep the response open until the caller goes away. */
  hang = false;
  /** The whole answer of a call that does not stream. */
  text = 'Penjualan kemarin sudah saya rangkum.';
  private server!: Server;
  private open = new Set<ServerResponse>();

  async start(): Promise<string> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/v1`;
  }

  stop() {
    for (const r of this.open) r.destroy();
    return new Promise<void>((r) => this.server.close(() => r()));
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    let raw = '';
    for await (const c of req) raw += String(c);
    const body = JSON.parse(raw) as RouterRequest['body'];
    this.requests.push({ authorization: req.headers.authorization, body });
    const answeredTool = body.messages.some((m) => m.role === 'tool');
    if (this.fail || (this.failAfterTool && answeredTool)) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'upstream secret detail' } }));
      return;
    }
    if (body.stream !== true) {
      // A call that waits for the whole answer (the automatic messages' generate).
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'c',
          object: 'chat.completion',
          created: 1,
          model: body.model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: this.text },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 800, completion_tokens: 40 },
        }),
      );
      return;
    }
    const base = {
      id: 'c',
      object: 'chat.completion.chunk',
      created: 1,
      model: body.model,
    };
    const send = (o: object) =>
      res.write(`data: ${JSON.stringify({ ...base, ...o })}\n\n`);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (this.toolCall && !answeredTool) {
      send({
        choices: [
          {
            index: 0,
            delta: {
              role: 'assistant',
              tool_calls: [
                {
                  index: 0,
                  id: 'call_1',
                  type: 'function',
                  function: {
                    name: this.toolCall.name,
                    arguments: this.toolCall.args,
                  },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      });
      send({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
    } else {
      send({
        choices: [
          {
            index: 0,
            delta: { role: 'assistant', content: 'Penjualan hari ini ' },
            finish_reason: null,
          },
        ],
      });
      if (this.hang) {
        this.open.add(res);
        res.on('close', () => this.open.delete(res));
        return;
      }
      send({
        choices: [
          {
            index: 0,
            delta: { content: 'sudah saya cek.' },
            finish_reason: null,
          },
        ],
      });
      send({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
    }
    send({
      choices: [],
      usage: {
        prompt_tokens: 1000,
        completion_tokens: 50,
        prompt_tokens_details: { cached_tokens: 200 },
      },
    });
    res.end('data: [DONE]\n\n');
  }
}

export const AI_ENV = [
  'AI_PROVIDER',
  'AI_ROUTER_URL',
  'AI_ROUTER_TOKEN',
  'AI_ROUTER_MODEL_CHAT',
  'AI_ROUTER_MODEL_LIGHT',
  'AI_ROUTER_PRICE_CHAT',
  'AI_ROUTER_PRICE_LIGHT',
];
