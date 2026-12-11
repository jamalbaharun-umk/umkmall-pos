import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';
import { AI_ENV, FakeRouter } from './support/fake-router';

jest.setTimeout(30_000);

/** Preset assistants, the coordinator, hand-over and asking another assistant (A6, design 82). */
describe('assistant personas (A6)', () => {
  let app: INestApplication;
  const router = new FakeRouter();
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const saved: Record<string, string | undefined> = {};
  const http = () => request(app.getHttpServer());
  const ask = (auth: string, text: string, extra: object = {}) =>
    http()
      .post('/assistant/chat')
      .set('Authorization', auth)
      .send({
        messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text }] }],
        ...extra,
      });
  type Ev = { type: string; delta?: string; data?: { id?: string } };
  const events = (body: string): Ev[] =>
    body
      .split('\n\n')
      .filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]')
      .map((l) => JSON.parse(l.slice(6)) as Ev);
  const turnOn = (auth: string, id: string, enabled = true) =>
    http()
      .put(`/assistant/personas/${id}`)
      .set('Authorization', auth)
      .send({ enabled });
  const usage = (tenantId: string) => admin<
    {
      credits_due: number;
      free_delta: number;
      ref: string;
      model: string;
      input_tokens: number;
      output_tokens: number;
    }[]
  >`select credits_due, free_delta, ref, model, input_tokens, output_tokens from pos.ai_credit_ledger
     where tenant_id = ${tenantId} and kind = 'usage' order by created_at`;
  const offered = (i: number) =>
    (router.requests[i].body.tools ?? []).map((t) => t.function.name).sort();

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
    router.text = 'Penjualan kemarin sudah saya rangkum.';
  });

  it('lists the four assistants by role; only the owner turns them on, with an audit row', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, ['sales.create']);
    const states = async (auth: string) =>
      Object.fromEntries(
        (
          (
            await http()
              .get('/assistant/personas')
              .set('Authorization', auth)
              .expect(200)
          ).body as {
            personas: { id: string; state: string; price?: number }[];
          }
        ).personas.map((p) => {
          // No fixed price any more: every call is charged its real tokens.
          expect(p.price).toBeUndefined();
          return [p.id, p.state];
        }),
      );
    expect(await states(s.auth)).toEqual({
      kasir: 'ready',
      stok: 'off',
      keuangan: 'off',
      promo: 'off',
    });
    expect(await states(cashier.auth)).toEqual({
      kasir: 'ready',
      stok: 'locked',
      keuangan: 'locked',
      promo: 'locked',
    });

    await turnOn(cashier.auth, 'stok').expect(403);
    await turnOn(s.auth, 'nope').expect(422);
    await turnOn(s.auth, 'stok').expect(200);
    await turnOn(s.auth, 'stok').expect(200);
    await turnOn(s.auth, 'kasir', false).expect(200);
    expect(await states(s.auth)).toMatchObject({
      kasir: 'off',
      stok: 'ready',
    });
    const [row] =
      await admin`select personas from pos.assistant_settings where tenant_id = ${s.tenantId}`;
    expect(row.personas).toEqual(['stok']);
    const audit = await admin<
      { event: string; details: unknown }[]
    >`select event, details from pos.audit_log
      where tenant_id = ${s.tenantId} and event like 'assistant_persona_%' order by seq`;
    expect(audit.map((a) => a.event)).toEqual([
      'assistant_persona_on',
      'assistant_persona_on',
      'assistant_persona_off',
    ]);
    expect(audit[2].details).toEqual({ persona: 'kasir' });
  });

  it('Asisten Kasir answers a cashier with its own tools, names itself, and is charged its real tokens once, shown before the answer finishes', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, ['sales.create']);
    router.toolCall = { name: 'search_products', args: '{"q":"kopi"}' };
    const res = await ask(cashier.auth, 'Harga kopi berapa?', {
      persona: 'kasir',
    }).expect(200);
    const ev = events(res.text);
    const start = ev.findIndex((e) => e.type === 'start');
    expect(ev[start + 1]).toMatchObject({
      type: 'data-persona',
      data: { id: 'kasir' },
    });
    // Kasir's read tools cut to the cashier's permissions; no team tools with only Kasir on; no write switch.
    expect(offered(0)).toEqual([
      'current_shift',
      'get_product_stock',
      'list_categories',
      'search_products',
    ]);
    const rows = await usage(s.tenantId);
    expect(rows).toHaveLength(1);
    // Two chat calls (the tool step, then the answer): their tokens at 2/10 USD per Mtok, rounded up to 1 credit.
    expect(rows[0]).toMatchObject({
      credits_due: 1,
      free_delta: -1,
      model: 'test/chat-model',
    });
    expect(rows[0].input_tokens).toBeGreaterThan(0);
    expect(rows[0].output_tokens).toBeGreaterThan(0);
    const credits = ev.findIndex((e) => e.type === 'data-credits');
    expect(ev[credits]).toEqual({ type: 'data-credits', data: { credits: 1 } });
    expect(credits).toBe(ev.findIndex((e) => e.type === 'finish') - 1);
    const [{ held }] = await admin`select coalesce(sum(credits), 0)::int as held
      from pos.ai_credit_holds where tenant_id = ${s.tenantId}`;
    expect(held).toBe(0);
  });

  it('refuses a locked or switched-off assistant in words, before any model call', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, ['sales.create']);
    const locked = await ask(cashier.auth, 'stok?', { persona: 'stok' }).expect(
      403,
    );
    expect(locked.body.code).toBe('persona_locked');
    expect(locked.body.message).toMatch(/Minta pemilik membuka akses/);
    const off = await ask(s.auth, 'promo?', { persona: 'promo' }).expect(422);
    expect(off.body.code).toBe('persona_off');
    await ask(s.auth, 'x', { persona: 'robot' }).expect(422);
    await turnOn(s.auth, 'kasir', false).expect(200);
    const none = await ask(s.auth, 'halo', { persona: 'auto' }).expect(403);
    expect(none.body.code).toBe('persona_none');
    expect(router.requests).toHaveLength(0);
    expect(await usage(s.tenantId)).toHaveLength(0);
  });

  it('Otomatis: the light model picks the assistant, which gets hand-over and ask tools for the rest of the team', async () => {
    const s = await createStore();
    await turnOn(s.auth, 'keuangan').expect(200);
    await turnOn(s.auth, 'stok').expect(200);
    router.text = 'keuangan';
    const res = await ask(s.auth, 'Untung bulan ini berapa?', {
      persona: 'auto',
    }).expect(200);
    const label = events(res.text).find((e) => e.type === 'data-persona');
    expect(label?.data).toMatchObject({ id: 'keuangan', routed: true });
    expect(router.requests[0].body.model).toBe('test/light-model');
    expect(router.requests[0].body.stream).not.toBe(true);
    expect(router.requests[1].body.model).toBe('test/chat-model');
    expect(offered(1)).toEqual(
      expect.arrayContaining([
        'profit_loss',
        'business_health',
        'hand_over',
        'ask_assistant',
      ]),
    );
    expect(offered(1)).not.toContain('search_products');
    // The routing call is charged too, at the light model's price, then Keuangan's answer at the chat model's.
    const rows = await usage(s.tenantId);
    expect(rows.map((r) => [r.model, r.credits_due])).toEqual([
      ['test/light-model', 1],
      ['test/chat-model', 1],
    ]);
    expect(
      events(res.text).find((e) => e.type === 'data-credits')?.data,
    ).toEqual({ credits: 2 });
  });

  it('asking another assistant: one level, read only, cut to the asker, and its tokens charged in the same turn', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, [
      'sales.create',
      'catalog.manage',
    ]);
    await turnOn(s.auth, 'stok').expect(200);
    router.toolCall = {
      name: 'ask_assistant',
      args: '{"persona":"stok","question":"Stok kopi menipis?"}',
    };
    router.text = 'Kopi tinggal 6.';
    const res = await ask(cashier.auth, 'Kopi masih ada?', {
      persona: 'kasir',
    }).expect(200);
    expect(res.text).toContain('Kopi tinggal 6.');
    // Calls: kasir asks the tool, Stok answers (no stream, its own tools only), kasir answers.
    const consult = router.requests.find((r) => r.body.stream !== true);
    const consultTools = (consult?.body.tools ?? [])
      .map((t) => t.function.name)
      .sort();
    expect(consultTools).toEqual([
      'get_product_stock',
      'list_categories',
      'search_products',
    ]);
    expect(JSON.stringify(consult?.body.messages[0])).toMatch(
      /Asisten Kasir asks you/,
    );
    const rows = await usage(s.tenantId);
    expect(rows.map((r) => r.credits_due).sort()).toEqual([1, 1]);
    expect(
      events(res.text).find((e) => e.type === 'data-credits')?.data,
    ).toEqual({ credits: 2 });
  });

  it('hand-over: a card for the target with phone numbers taken out; a locked target says so', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, ['sales.create']);
    await turnOn(s.auth, 'keuangan').expect(200);
    router.toolCall = {
      name: 'hand_over',
      args: '{"persona":"keuangan","summary":"Untung Desember, hubungi 0812-3456-7890"}',
    };
    const res = await ask(s.auth, 'Untung bulan ini?', {
      persona: 'kasir',
    }).expect(200);
    // The card the screen shows is the tool's answer: the summary without the number.
    const card = events(res.text).find(
      (e) => e.type === 'tool-output-available',
    ) as unknown as { output: { handover: Record<string, unknown> } };
    expect(card.output.handover).toEqual({
      from: 'kasir',
      to: 'keuangan',
      toName: 'Asisten Keuangan',
      summary: 'Untung Desember, hubungi [nomor]',
      locked: false,
    });

    // A cashier never gets Keuangan on the team: it is not theirs to use.
    router.requests = [];
    router.toolCall = null;
    await ask(cashier.auth, 'halo', { persona: 'kasir' }).expect(200);
    expect(offered(0)).not.toContain('hand_over');
  });

  it('a handed-over chat starts with the summary as data; a failed turn is free', async () => {
    const s = await createStore();
    await turnOn(s.auth, 'keuangan').expect(200);
    await ask(s.auth, 'Lanjut', {
      persona: 'keuangan',
      handoff: {
        from: 'kasir',
        summary: 'Untung Desember? Nomor 081234567890',
      },
    }).expect(200);
    const system = JSON.stringify(router.requests[0].body.messages[0]);
    expect(system).toMatch(/handed over from Asisten Kasir/);
    expect(system).toContain('[nomor]');
    expect(system).not.toContain('081234567890');

    router.requests = [];
    router.fail = true;
    const res = await ask(s.auth, 'halo', { persona: 'kasir' });
    expect(res.text).not.toContain('upstream secret detail');
    expect((await usage(s.tenantId)).length).toBe(1);
    const [{ held }] = await admin`select coalesce(sum(credits), 0)::int as held
      from pos.ai_credit_holds where tenant_id = ${s.tenantId}`;
    expect(held).toBe(0);
  });

  it('402 before any model call when the store has no credits left', async () => {
    const s = await createStore();
    await http()
      .get('/assistant/quota')
      .set('Authorization', s.auth)
      .expect(200);
    await admin`update pos.ai_credit_accounts set free_credits = 0 where tenant_id = ${s.tenantId}`;
    const res = await ask(s.auth, 'halo', { persona: 'kasir' }).expect(402);
    expect(res.body.code).toBe('quota_exhausted');
    expect(router.requests).toHaveLength(0);
  });
});
