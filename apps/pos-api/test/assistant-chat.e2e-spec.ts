import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import postgres from 'postgres';
import request from 'supertest';
import { signSession } from '../src/tenancy/session';
import { allowAgent } from './support/agent-access';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type RouterRequest = {
  authorization?: string;
  body: {
    model: string;
    messages: { role: string; content?: unknown; tool_calls?: unknown }[];
    tools?: { function: { name: string } }[];
  };
};

/**
 * A model router speaking the OpenAI chat-completions stream, scripted per test: the first call of a turn asks for
 * one tool, the call after the tool answers with text. Stands in for OpenRouter (AI_PROVIDER=router).
 */
class FakeRouter {
  requests: RouterRequest[] = [];
  toolCall: { name: string; args: string } | null = null;
  fail = false;
  /** Fail only the call after a tool answered: an error once the stream to the screen has started. */
  failAfterTool = false;
  /** Send the first words of the answer, then keep the response open until the caller goes away. */
  hang = false;
  private server!: Server;
  private open = new Set<import('node:http').ServerResponse>();

  async start(): Promise<string> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/v1`;
  }

  stop() {
    for (const r of this.open) r.destroy();
    return new Promise<void>((r) => this.server.close(() => r()));
  }

  private async handle(
    req: IncomingMessage,
    res: import('node:http').ServerResponse,
  ) {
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

const AI_ENV = [
  'AI_PROVIDER',
  'AI_ROUTER_URL',
  'AI_ROUTER_TOKEN',
  'AI_ROUTER_MODEL_CHAT',
  'AI_ROUTER_MODEL_LIGHT',
  'AI_ROUTER_PRICE_CHAT',
  'AI_ROUTER_PRICE_LIGHT',
];

/** Asisten POS chat (plan 2026-12-11-002, A2), through a fake model router. */
describe('assistant chat (A2)', () => {
  let app: INestApplication;
  const router = new FakeRouter();
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const saved: Record<string, string | undefined> = {};
  const http = () => request(app.getHttpServer());
  const ask = (auth: string, text: string) =>
    http()
      .post('/assistant/chat')
      .set('Authorization', auth)
      .send({
        messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text }] }],
      });
  const events = (body: string) =>
    body
      .split('\n\n')
      .filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]')
      .map(
        (l) =>
          JSON.parse(l.slice(6)) as {
            type: string;
            delta?: string;
            toolName?: string;
            errorText?: string;
          },
      );
  const quota = async (auth: string) =>
    (
      await http()
        .get('/assistant/quota')
        .set('Authorization', auth)
        .expect(200)
    ).body as {
      freeCredits: number;
      heldCredits: number;
    };

  beforeAll(async () => {
    for (const k of AI_ENV) saved[k] = process.env[k];
    Object.assign(process.env, {
      AI_PROVIDER: 'router',
      AI_ROUTER_URL: await router.start(),
      AI_ROUTER_TOKEN: 'router-test-token',
      AI_ROUTER_MODEL_CHAT: 'test/chat-model',
      AI_ROUTER_MODEL_LIGHT: 'test/light-model',
      AI_ROUTER_PRICE_CHAT: '2/10',
      AI_ROUTER_PRICE_LIGHT: '0.1/0.5',
    });
    app = await createApp();
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app.close();
    await router.stop();
    await admin.end();
    for (const k of AI_ENV)
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
  });
  beforeEach(() => {
    router.requests = [];
    router.toolCall = null;
    router.fail = false;
    router.failAfterTool = false;
    router.hang = false;
  });

  it('answers a question with a tool it ran as the owner, streamed for useChat, and charges the real use', async () => {
    const s = await createStore();
    router.toolCall = { name: 'store_summary', args: '{"period":"today"}' };
    const res = await ask(s.auth, 'Berapa penjualan hari ini?').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    expect(res.headers['x-vercel-ai-ui-message-stream']).toBe('v1');
    const ev = events(res.text);
    expect(ev.map((e) => e.delta ?? '').join('')).toBe(
      'Penjualan hari ini sudah saya cek.',
    );
    expect(
      ev.some(
        (e) =>
          e.type.startsWith('tool-') &&
          JSON.stringify(e).includes('store_summary'),
      ),
    ).toBe(true);

    // Two model calls: the tool call, then the answer. The router got its token, the model and the date line.
    expect(router.requests).toHaveLength(2);
    const [first, second] = router.requests;
    expect(first.authorization).toBe('Bearer router-test-token');
    expect(first.body.model).toBe('test/chat-model');
    expect(JSON.stringify(first.body.messages[0])).toMatch(
      /Today in the store \(Asia\/Jakarta\) is \d{4}-\d{2}-\d{2}/,
    );
    // The tool ran over loopback with the owner's token: the route's own dashboard answer, not an error.
    const toolAnswer = second.body.messages.find((m) => m.role === 'tool');
    expect(JSON.stringify(toolAnswer)).not.toMatch(/error/);
    expect(JSON.stringify(toolAnswer)).toMatch(/sales|revenue|transactions/i);

    // 2 calls x (800 fresh + 200 cached input, 50 output) on USD 2/10 = 4,280 micro-USD = 1 credit.
    const [row] = await admin`
      select provider, model, input_tokens, cache_read_tokens, output_tokens, cost_micro_usd, free_delta
      from pos.ai_credit_ledger where tenant_id = ${s.tenantId} and kind = 'usage'`;
    expect(row).toEqual({
      provider: 'router',
      model: 'test/chat-model',
      input_tokens: 1600,
      cache_read_tokens: 400,
      output_tokens: 100,
      cost_micro_usd: '4280',
      free_delta: -1,
    });
    expect(await quota(s.auth)).toMatchObject({
      freeCredits: 29,
      heldCredits: 0,
    });
  });

  it('offers a cashier only the tools of their permissions; the route still refuses what they may not read', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, ['sales.create']);
    router.toolCall = { name: 'profit_loss', args: '{"period":"today"}' };
    await ask(cashier.auth, 'Laba hari ini?').expect(200);
    const offered = (router.requests[0].body.tools ?? [])
      .map((t) => t.function.name)
      .sort();
    expect(offered).toEqual([
      'current_shift',
      'get_product_stock',
      'list_categories',
      'search_products',
    ]);
    // A tool the model names anyway is not run (it was never offered).
    expect(JSON.stringify(router.requests[1]?.body.messages ?? [])).not.toMatch(
      /revenue/,
    );
    const ownerOffered = await (async () => {
      router.requests = [];
      router.toolCall = null;
      await ask(s.auth, 'halo').expect(200);
      return (router.requests[0].body.tools ?? []).map((t) => t.function.name);
    })();
    expect(ownerOffered).toEqual(
      expect.arrayContaining([
        'profit_loss',
        'store_summary',
        'list_receivables',
      ]),
    );
  });

  it('refuses before the model is called: empty quota 402, bad conversation 422, agent session 403', async () => {
    const s = await createStore();
    await quota(s.auth);
    await admin`update pos.ai_credit_accounts set free_credits = 0 where tenant_id = ${s.tenantId}`;
    const res = await ask(s.auth, 'halo').expect(402);
    expect(res.body.code).toBe('quota_exhausted');

    await http()
      .post('/assistant/chat')
      .set('Authorization', s.auth)
      .send({ messages: [] })
      .expect(422);
    await http()
      .post('/assistant/chat')
      .set('Authorization', s.auth)
      .send({
        messages: [
          { role: 'assistant', parts: [{ type: 'text', text: 'hai' }] },
        ],
      })
      .expect(422);
    await ask(s.auth, 'x'.repeat(4001)).expect(422);

    await allowAgent(s.userId);
    const agent = await signSession(
      {
        tenantId: s.tenantId,
        actorId: s.userId,
        kind: 'agent',
        agentScopes: ['pos.read'],
        consentRef: randomUUID(),
      },
      process.env.POS_SESSION_SECRET!,
    );
    await ask(`Bearer ${agent}`, 'halo').expect(403);
    expect(router.requests).toHaveLength(0);
  });

  it('a router failure tells the person in plain words, never the router message, and charges nothing', async () => {
    const s = await createStore();
    router.fail = true;
    const res = await ask(s.auth, 'halo');
    expect(res.text).not.toContain('upstream secret detail');
    if (res.status === 200)
      expect(events(res.text).some((e) => e.type === 'error')).toBe(true);
    else expect(res.status).toBe(503);
    expect(await quota(s.auth)).toMatchObject({
      freeCredits: 30,
      heldCredits: 0,
    });
  }, 30_000);
  it('an error after the answer started: plain words to the screen, and the turn is free (design 73)', async () => {
    const s = await createStore();
    router.toolCall = { name: 'store_summary', args: '{"period":"today"}' };
    router.failAfterTool = true;
    const res = await ask(s.auth, 'Berapa penjualan hari ini?').expect(200);
    const ev = events(res.text);
    expect(ev.some((e) => e.type.startsWith('tool-'))).toBe(true);
    const errors = ev.filter((e) => e.type === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((e) => !e.errorText?.includes('upstream'))).toBe(true);
    // The tool step, then the failing answer step (retried by the engine on a 5xx; a failed call is not billed).
    expect(router.requests.length).toBeGreaterThanOrEqual(2);
    expect(await quota(s.auth)).toMatchObject({
      freeCredits: 30,
      heldCredits: 0,
    });
    const rows = await admin`
      select 1 from pos.ai_credit_ledger where tenant_id = ${s.tenantId} and kind = 'usage'`;
    expect(rows).toHaveLength(0);
  }, 30_000);

  it('a person who leaves mid-answer is charged what was used: the prompt and the words so far, estimated', async () => {
    const s = await createStore();
    router.hang = true;
    const addr = (app.getHttpServer() as Server).address() as AddressInfo;
    await new Promise<void>((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: addr.port,
          path: '/assistant/chat',
          method: 'POST',
          headers: {
            authorization: s.auth,
            'content-type': 'application/json',
          },
        },
        (res) => {
          res.on('data', (c: Buffer) => {
            if (String(c).includes('text-delta')) {
              req.destroy();
              resolve();
            }
          });
        },
      );
      req.on('error', () => undefined);
      req.end(
        JSON.stringify({
          messages: [
            { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'halo' }] },
          ],
        }),
      );
      setTimeout(() => reject(new Error('no answer started')), 10_000);
    });
    let row: Record<string, unknown> | undefined;
    for (let i = 0; i < 50 && !row; i++) {
      [row] = await admin`
        select input_tokens, output_tokens, cost_micro_usd, ref from pos.ai_credit_ledger
        where tenant_id = ${s.tenantId} and kind = 'usage'`;
      if (!row) await new Promise((r) => setTimeout(r, 100));
    }
    // 'Penjualan hari ini ' is 19 characters: 7 tokens at 3 characters a token; the prompt is estimated the same way.
    expect(row).toMatchObject({ output_tokens: 7 });
    expect(Number(row!.input_tokens)).toBeGreaterThan(100);
    expect(Number(row!.cost_micro_usd)).toBeGreaterThan(0);
    expect(await quota(s.auth)).toMatchObject({
      freeCredits: 29,
      heldCredits: 0,
    });
  });

  it('limits a person to 20 turns a minute (429), before the model is called', async () => {
    const s = await createStore();
    for (let i = 0; i < 20; i++) await ask(s.auth, `tanya ${i}`).expect(200);
    const calls = router.requests.length;
    await ask(s.auth, 'satu lagi').expect(429);
    expect(router.requests).toHaveLength(calls);
    // Another person of the same store has a limit of their own.
    const cashier = await createCashier(app, s, ['sales.create']);
    await ask(cashier.auth, 'halo').expect(200);
  }, 30_000);

  it('caps the conversation: 40 messages, 4,000 characters a message, 40,000 in all (422)', async () => {
    const s = await createStore();
    const turn = (i: number, text: string) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      parts: [{ type: 'text', text }],
    });
    const send = (messages: object[]) =>
      http()
        .post('/assistant/chat')
        .set('Authorization', s.auth)
        .send({ messages });
    await send(Array.from({ length: 41 }, (_, i) => turn(i, 'hai'))).expect(
      422,
    );
    await send([turn(0, 'x'.repeat(4001))]).expect(422);
    await send(
      Array.from({ length: 11 }, (_, i) => turn(i, 'x'.repeat(3_900))),
    ).expect(422);
    expect(router.requests).toHaveLength(0);
    // At the caps it is accepted.
    await send(
      Array.from({ length: 39 }, (_, i) => turn(i, 'x'.repeat(1_000))),
    ).expect(200);
  });
});
