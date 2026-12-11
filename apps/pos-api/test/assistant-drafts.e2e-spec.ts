import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { AI_ENV, FakeRouter } from './support/fake-router';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;
type Draft = {
  id: string;
  tool: string;
  title: string;
  rows: { label: string; value: string }[];
  status: string;
};

/** Asisten POS writes (A3): the model prepares a draft; only the asker's Simpan saves it, once. */
describe('assistant drafts (A3)', () => {
  let app: INestApplication;
  const router = new FakeRouter();
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const saved: Record<string, string | undefined> = {};
  const http = () => request(app.getHttpServer());

  const ask = (auth: string, text = 'catat') =>
    http()
      .post('/assistant/chat')
      .set('Authorization', auth)
      .send({
        messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text }] }],
      })
      .expect(200);
  const offered = () =>
    (router.requests[0].body.tools ?? []).map((t) => t.function.name);
  const toolAnswer = () =>
    JSON.parse(
      (router.requests[1].body.messages.find((m) => m.role === 'tool')
        ?.content as string | undefined) ?? 'null',
    ) as { draft?: Draft; error?: string; saved?: boolean };
  /** The draft the screen got in the stream (the tool output part). */
  const draftOf = (body: string): Draft => {
    const out = body
      .split('\n\n')
      .filter((l) => l.startsWith('data: {'))
      .map((l) => JSON.parse(l.slice(6)) as { type: string; output?: unknown })
      .find((e) => e.type === 'tool-output-available');
    return (out?.output as { draft: Draft }).draft;
  };
  const prepare = async (auth: string, name: string, args: object) => {
    router.requests = [];
    router.toolCall = { name, args: JSON.stringify(args) };
    return draftOf((await ask(auth)).text);
  };
  const setWrite = (s: Store, on: boolean) =>
    http()
      .put('/assistant/settings')
      .set('Authorization', s.auth)
      .send({ writeEnabled: on });
  const save = (auth: string, id: string) =>
    http().post(`/assistant/drafts/${id}/save`).set('Authorization', auth);
  const expenses = async (s: Store) =>
    admin`select amount::int as amount, source, category, note from pos.expenses where tenant_id = ${s.tenantId}`;
  const audit = async (s: Store, event: string) =>
    admin`select target_type, target_id, details from pos.audit_log where tenant_id = ${s.tenantId} and event = ${event}`;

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
  });

  it('reads only until the owner turns Mencatat on; only the owner may turn it', async () => {
    const s = await createStore();
    await ask(s.auth);
    expect(offered()).not.toContain('record_expense');
    expect(JSON.stringify(router.requests[0].body.messages[0])).toMatch(
      /Recording is switched off/,
    );
    const q = await http().get('/assistant/quota').set('Authorization', s.auth);
    expect(q.body.writeEnabled).toBe(false);

    const cashier = await createCashier(app, s, ['sales.create']);
    await setWrite({ ...s, auth: cashier.auth }, true).expect(403);
    await setWrite(s, true).expect(200, { writeEnabled: true });
    expect(await audit(s, 'assistant_write_on')).toHaveLength(1);

    router.requests = [];
    await ask(s.auth);
    expect(offered()).toEqual(
      expect.arrayContaining([
        'record_expense',
        'create_product',
        'create_voucher',
        'add_customer',
      ]),
    );
  });

  it('prepares an expense without saving it; Simpan saves it once, outside the drawer, with its audit row', async () => {
    const s = await createStore();
    await setWrite(s, true).expect(200);
    const draft = await prepare(s.auth, 'record_expense', {
      amount: 25000,
      category: 'gas_bbm',
      note: 'Gas elpiji',
    });
    expect(draft).toMatchObject({
      tool: 'record_expense',
      status: 'pending',
      title: 'Catat pengeluaran ini?',
    });
    expect(draft.rows).toEqual(
      expect.arrayContaining([
        { label: 'Jumlah', value: 'Rp25.000' },
        { label: 'Jenis', value: 'Gas & BBM' },
        { label: 'Sumber uang', value: 'Di luar laci' },
      ]),
    );
    // The model was told it is not saved; nothing is written yet.
    expect(toolAnswer()).toMatchObject({ saved: false });
    expect(await expenses(s)).toHaveLength(0);

    const first = await save(s.auth, draft.id).expect(200);
    expect(first.body.status).toBe('saved');
    const again = await save(s.auth, draft.id).expect(200);
    expect(again.body.status).toBe('saved');
    expect(await expenses(s)).toEqual([
      {
        amount: 25000,
        source: 'outside',
        category: 'gas_bbm',
        note: 'Gas elpiji',
      },
    ]);
    const [row] = await audit(s, 'assistant_saved');
    expect(row).toMatchObject({
      target_type: 'record_expense',
      details: { draftId: draft.id, tool: 'record_expense' },
    });
  });

  it('saves a product once when Simpan is tapped twice at once', async () => {
    const s = await createStore();
    await setWrite(s, true).expect(200);
    const draft = await prepare(s.auth, 'create_product', {
      name: 'Kopi Susu Gula Aren',
      sellingPrice: 15000,
      type: 'non_stock',
    });
    expect(draft.rows).toEqual(
      expect.arrayContaining([
        { label: 'Harga jual', value: 'Rp15.000' },
        { label: 'Kategori', value: 'Umum' },
      ]),
    );
    const [a, b] = await Promise.all([
      save(s.auth, draft.id),
      save(s.auth, draft.id),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const rows =
      await admin`select id from pos.products where tenant_id = ${s.tenantId} and name = 'Kopi Susu Gula Aren'`;
    expect(rows).toHaveLength(1);

    // The same name again is refused at the preview: the assistant never touches an existing product.
    router.requests = [];
    router.toolCall = {
      name: 'create_product',
      args: JSON.stringify({ name: 'kopi susu gula aren', sellingPrice: 1 }),
    };
    await ask(s.auth);
    expect(toolAnswer().error).toMatch(/sudah ada/);
  });

  it('Batal closes a draft for good; a refused save fails it and writes nothing', async () => {
    const s = await createStore();
    await setWrite(s, true).expect(200);
    const customer = await prepare(s.auth, 'add_customer', { name: 'Bu Ani' });
    await http()
      .post(`/assistant/drafts/${customer.id}/cancel`)
      .set('Authorization', s.auth)
      .expect(200)
      .expect((r) => expect(r.body.status).toBe('cancelled'));
    await save(s.auth, customer.id)
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('draft_cancelled'));
    expect(
      await admin`select id from pos.members where tenant_id = ${s.tenantId}`,
    ).toHaveLength(0);

    // A voucher starting in the past passes the card's checks and is refused by the route at Simpan.
    const voucher = await prepare(s.auth, 'create_voucher', {
      name: 'Lama',
      code: 'LAMA10',
      type: 'percentage',
      nominal: 10,
      kuota: 5,
      startDate: '2020-01-01',
      expired: '2020-01-02',
    });
    await save(s.auth, voucher.id)
      .expect(422)
      .expect((r) => expect(r.body.code).toBe('draft_refused'));
    await save(s.auth, voucher.id).expect(409);
    expect(
      await admin`select id from pos.vouchers where tenant_id = ${s.tenantId}`,
    ).toHaveLength(0);

    // Over the assistant's 30% is refused before a draft exists.
    router.requests = [];
    router.toolCall = {
      name: 'create_voucher',
      args: JSON.stringify({
        name: 'Besar',
        code: 'BESAR50',
        type: 'percentage',
        nominal: 50,
        kuota: 5,
        startDate: '2030-01-01',
        expired: '2030-01-02',
      }),
    };
    await ask(s.auth);
    expect(toolAnswer().error).toMatch(/30%/);
  });

  it("a draft is only its asker's: other staff 404, another store 404; switched off after, Simpan answers 403", async () => {
    const s = await createStore();
    const other = await createStore();
    await setWrite(s, true).expect(200);
    const cashier = await createCashier(app, s, [
      'sales.create',
      'members.add',
    ]);
    const draft = await prepare(s.auth, 'add_customer', { name: 'Pak Budi' });
    await save(cashier.auth, draft.id).expect(404);
    await save(other.auth, draft.id).expect(404);
    await http()
      .get(`/assistant/drafts/${draft.id}`)
      .set('Authorization', other.auth)
      .expect(404);

    // A cashier is offered only the writes of their permissions.
    router.requests = [];
    await ask(cashier.auth);
    expect(
      offered().filter((n) =>
        [
          'record_expense',
          'create_product',
          'create_voucher',
          'add_customer',
        ].includes(n),
      ),
    ).toEqual(['add_customer']);

    await setWrite(s, false).expect(200);
    await save(s.auth, draft.id)
      .expect(403)
      .expect((r) => expect(r.body.code).toBe('assistant_write_off'));
    expect(await audit(s, 'assistant_write_off')).toHaveLength(1);
  });
});
