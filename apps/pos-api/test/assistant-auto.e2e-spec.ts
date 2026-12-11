/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- supertest answers `any` bodies */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { AutoService } from '../src/assistant/auto/auto.service';
import { ADMIN_DATABASE_URL } from './support/env';
import { AI_ENV, FakeRouter } from './support/fake-router';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;

const SETTINGS = {
  enabled: true,
  summary: true,
  alerts: true,
  promo: false,
  hour: 7,
  alertKinds: ['stock_low', 'kasbon_due', 'sales_drop', 'cash_diff'],
  monthlyCap: 40,
};
const CUSTOMER = 'Bu Sumarni Rahasia';
const PHONE = '081299887766';

/** Asisten otomatis (A5, design 81): rules find the facts, the light model writes the words, a fixed price each. */
jest.setTimeout(30_000);

describe('assistant automatic messages (A5)', () => {
  let app: INestApplication;
  let auto: AutoService;
  const router = new FakeRouter();
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const saved: Record<string, string | undefined> = {};
  const http = () => request(app.getHttpServer());
  const post = (auth: string, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  const put = (s: Store, body: object) =>
    http().put('/assistant/auto').set('Authorization', s.auth).send(body);
  const home = async (auth: string) =>
    (
      await http()
        .get('/assistant/auto/home')
        .set('Authorization', auth)
        .expect(200)
    ).body;
  const inbox = async (auth: string) =>
    (
      await http()
        .get('/assistant/auto/messages')
        .set('Authorization', auth)
        .expect(200)
    ).body;
  const rows = (s: Store) =>
    admin`select id, kind, status, body, credits, reason, attempts, next_try_at, draft_id
            from pos.assistant_auto_messages where tenant_id = ${s.tenantId} order by kind`;
  const charges = (s: Store) =>
    admin`select ref, free_delta + paid_delta as delta from pos.ai_credit_ledger
           where tenant_id = ${s.tenantId} and kind = 'usage' order by created_at`;
  const modelCalls = () =>
    router.requests.filter((r) => r.body.stream !== true);

  /** A store with a product out of stock, one to promote and a kasbon due today from a named customer. */
  async function shop() {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Umum',
    }).expect(201);
    const product = async (name: string, qty: number) => {
      const p = await post(s.auth, '/catalog/products', {
        categoryId: cat.body.id,
        name,
        costPrice: 6000,
        sellingPrice: 10_000,
      }).expect(201);
      if (qty > 0)
        await post(s.auth, '/stock/opening', {
          productId: p.body.id,
          qty,
        }).expect(201);
      return p.body.id as string;
    };
    await product('Gula 1 kg', 0);
    const kopi = await product('Kopi susu', 50);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const kasbon = (
      await post(s.auth, '/payment-methods', {
        name: 'Kasbon',
        kind: 'credit',
      }).expect(201)
    ).body.id as string;
    const member = (
      await post(s.auth, '/members', {
        name: CUSTOMER,
        code: 'M1',
        phone: PHONE,
      }).expect(201)
    ).body.id as string;
    await post(s.auth, '/sales', {
      lines: [{ productId: kopi, qty: 2 }],
      paymentMethodId: kasbon,
      memberId: member,
      paid: 0,
    }).expect(201);
    await admin`update pos.receivables set due_date = (now() at time zone 'Asia/Jakarta')::date
                 where tenant_id = ${s.tenantId}`;
    return s;
  }

  const freeMonthly = process.env.AI_FREE_CREDITS_MONTHLY;
  beforeAll(async () => {
    for (const k of AI_ENV) saved[k] = process.env[k];
    Object.assign(process.env, {
      // The production default: room above the 30-credit reserve for a month of automatic messages.
      AI_FREE_CREDITS_MONTHLY: '100',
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
    auto = app.get(AutoService);
  });
  afterAll(async () => {
    await app.close();
    await router.stop();
    await admin.end();
    process.env.AI_FREE_CREDITS_MONTHLY = freeMonthly;
    for (const k of AI_ENV)
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
  });
  beforeEach(() => {
    router.requests = [];
    router.fail = false;
  });

  it('starts off: the owner is asked once, nothing is made, only the owner changes it (audited)', async () => {
    const s = await createStore();
    const st = (
      await http()
        .get('/assistant/auto')
        .set('Authorization', s.auth)
        .expect(200)
    ).body;
    expect(st).toMatchObject({
      enabled: false,
      monthlyCap: 40,
      hour: 7,
      monthlyEstimate: 0,
    });
    expect((await home(s.auth)).showPrompt).toBe(true);
    await auto.runNow(s.tenantId);
    expect(await rows(s)).toHaveLength(0);
    expect(modelCalls()).toHaveLength(0);

    const cashier = await createCashier(app, s, [
      'sales.create',
      'reports.view',
    ]);
    expect((await home(cashier.auth)).showPrompt).toBe(false);
    await http()
      .put('/assistant/auto')
      .set('Authorization', cashier.auth)
      .send(SETTINGS)
      .expect(403);
    await put(s, { ...SETTINGS, hour: 4 }).expect(422);
    await put(s, { ...SETTINGS, alertKinds: ['customer_names'] }).expect(422);

    await http()
      .post('/assistant/auto/prompt/dismiss')
      .set('Authorization', s.auth)
      .expect(204);
    expect((await home(s.auth)).showPrompt).toBe(false);
    const saved = (await put(s, { ...SETTINGS, promo: true }).expect(200)).body;
    expect(saved).toMatchObject({
      enabled: true,
      promo: true,
      monthlyEstimate: 70,
    });
    const [a] = await admin`select details from pos.audit_log
                             where tenant_id = ${s.tenantId} and event = 'assistant_auto_settings'`;
    expect(a.details).toMatchObject({ enabled: true, monthlyCap: 40 });
  });

  it('makes the summary and the alerts once a day, 1 credit each, from figures and product names only', async () => {
    const s = await shop();
    await put(s, SETTINGS).expect(200);
    const before = (
      await http().get('/assistant/quota').set('Authorization', s.auth)
    ).body.availableCredits as number;
    await auto.runNow(s.tenantId);

    expect(modelCalls()).toHaveLength(2);
    expect(modelCalls().every((r) => r.body.model === 'test/light-model')).toBe(
      true,
    );
    const sent = JSON.stringify(router.requests);
    expect(sent).toContain('Gula 1 kg');
    expect(sent).not.toContain('Sumarni');
    expect(sent).not.toContain(PHONE);

    const made = await rows(s);
    expect(made.map((r) => [r.kind, r.status, r.credits])).toEqual([
      ['alerts', 'ready', 1],
      ['summary', 'ready', 1],
    ]);
    expect(JSON.stringify(made)).not.toContain('Sumarni');
    expect((await charges(s)).map((c) => Number(c.delta))).toEqual([-1, -1]);
    const after = (
      await http().get('/assistant/quota').set('Authorization', s.auth)
    ).body.availableCredits as number;
    expect(before - after).toBe(2);

    // The job again the same day: nothing new, nothing charged.
    router.requests = [];
    await auto.runNow(s.tenantId);
    expect(modelCalls()).toHaveLength(0);
    expect(await charges(s)).toHaveLength(2);

    const h = await home(s.auth);
    expect(h.summary.body).toBe('Penjualan kemarin sudah saya rangkum.');
    expect(h.alerts.facts.alerts.map((a: { kind: string }) => a.kind)).toEqual([
      'stock_low',
      'kasbon_due',
    ]);
    expect(h.newCount).toBe(2);
    expect(h.quota).toMatchObject({ monthlyCap: 40, autoSpent: 2 });
    await http()
      .post('/assistant/auto/seen')
      .set('Authorization', s.auth)
      .expect(204);
    expect((await home(s.auth)).newCount).toBe(0);
  });

  it('a cashier sees only the stock and kasbon alerts, without words; reports.view sees the summary', async () => {
    const s = await shop();
    await put(s, {
      ...SETTINGS,
      alertKinds: ['stock_low', 'kasbon_due', 'sales_drop'],
    }).expect(200);
    await auto.runNow(s.tenantId);
    // A sales drop is in the store's alerts too; the till must not see it.
    await admin`update pos.assistant_auto_messages
                   set facts = jsonb_set(facts, '{alerts}', facts->'alerts' ||
                         ${admin.json([{ kind: 'sales_drop', sales: 10_000, usual: 50_000, dropPercent: 80 }])}::jsonb)
                 where tenant_id = ${s.tenantId} and kind = 'alerts'`;
    const till = await createCashier(app, s, ['sales.create']);
    const h = await home(till.auth);
    expect(h.summary).toBeNull();
    expect(h.quota).toBeNull();
    expect(h.alerts.body).toBeNull();
    expect(h.alerts.facts.alerts.map((a: { kind: string }) => a.kind)).toEqual([
      'stock_low',
      'kasbon_due',
    ]);
    expect(
      (await inbox(till.auth)).items.map((m: { kind: string }) => m.kind),
    ).toEqual(['alerts']);

    const boss = await createCashier(app, s, ['sales.create', 'reports.view']);
    const hb = await home(boss.auth);
    expect(hb.summary.body).toBeTruthy();
    expect(hb.alerts.body).toBeTruthy();
    expect(hb.alerts.facts.alerts).toHaveLength(3);
    expect(hb.quota).toBeNull();
  });

  it('a failed message costs nothing, is tried again later, and the owner’s Coba lagi charges only when it is made', async () => {
    const s = await shop();
    await put(s, { ...SETTINGS, alerts: false }).expect(200);
    router.fail = true;
    await auto.runNow(s.tenantId);
    const [failed] = await rows(s);
    expect(failed).toMatchObject({
      kind: 'summary',
      status: 'failed',
      credits: 0,
      attempts: 1,
    });
    expect(await charges(s)).toHaveLength(0);
    const [{ holds }] =
      await admin`select count(*)::int as holds from pos.ai_credit_holds
                                     where tenant_id = ${s.tenantId}`;
    expect(holds).toBe(0);
    expect((await home(s.auth)).summary.status).toBe('failed');
    const boss = await createCashier(app, s, ['sales.create', 'reports.view']);
    expect((await home(boss.auth)).summary).toBeNull();
    await http()
      .post(`/assistant/auto/messages/${failed.id}/retry`)
      .set('Authorization', boss.auth)
      .expect(403);

    router.fail = false;
    const again = (
      await http()
        .post(`/assistant/auto/messages/${failed.id}/retry`)
        .set('Authorization', s.auth)
        .expect(200)
    ).body;
    expect(again).toMatchObject({ status: 'ready', credits: 1 });
    expect((await charges(s)).map((c) => Number(c.delta))).toEqual([-1]);
    // A ready message is not made again.
    await http()
      .post(`/assistant/auto/messages/${failed.id}/retry`)
      .set('Authorization', s.auth)
      .expect(404);
  });

  it('keeps 30 credits for questions: the summary pauses, the alerts still show from the rules', async () => {
    const s = await shop();
    await put(s, SETTINGS).expect(200);
    await http()
      .get('/assistant/quota')
      .set('Authorization', s.auth)
      .expect(200);
    await admin`update pos.ai_credit_accounts set free_credits = 30, paid_credits = 0
                 where tenant_id = ${s.tenantId}`;
    await auto.runNow(s.tenantId);
    expect(modelCalls()).toHaveLength(0);
    const made = await rows(s);
    expect(made.map((r) => [r.kind, r.status, r.reason, r.body])).toEqual([
      ['alerts', 'ready', 'quota', null],
      ['summary', 'paused', 'quota', null],
    ]);
    expect(await charges(s)).toHaveLength(0);
    const h = await home(s.auth);
    expect(h.summary).toMatchObject({ status: 'paused', reason: 'quota' });
    expect(h.alerts).toMatchObject({ status: 'ready', body: null });
  });

  it('stops at the owner’s monthly cap', async () => {
    const s = await shop();
    await put(s, { ...SETTINGS, monthlyCap: 1 }).expect(200);
    await auto.runNow(s.tenantId);
    const made = await rows(s);
    expect(made.map((r) => [r.kind, r.status, r.reason])).toEqual([
      ['alerts', 'ready', 'cap'],
      ['summary', 'ready', null],
    ]);
    expect((await charges(s)).map((c) => Number(c.delta))).toEqual([-1]);
  });

  it('the ide promo is a voucher draft for the owner only, 2 credits, saved only by Simpan', async () => {
    const s = await shop();
    await put(s, {
      ...SETTINGS,
      summary: false,
      alerts: false,
      promo: true,
    }).expect(200);
    await auto.runNow(s.tenantId);
    const [promo] = await rows(s);
    expect(promo).toMatchObject({ kind: 'promo', status: 'ready', credits: 2 });
    expect(promo.draft_id).toBeTruthy();
    const h = await home(s.auth);
    expect(h.promo.draft).toMatchObject({
      tool: 'create_voucher',
      status: 'pending',
    });
    const [{ n }] =
      await admin`select count(*)::int as n from pos.vouchers where tenant_id = ${s.tenantId}`;
    expect(n).toBe(0);
    const boss = await createCashier(app, s, [
      'sales.create',
      'reports.view',
      'vouchers.manage',
    ]);
    expect((await home(boss.auth)).promo).toBeNull();
  });

  it('another store reaches none of it', async () => {
    const a = await shop();
    await put(a, SETTINGS).expect(200);
    router.fail = true;
    await auto.runNow(a.tenantId);
    const [msg] = await rows(a);
    const b = await createStore();
    expect((await inbox(b.auth)).items).toHaveLength(0);
    await http()
      .post(`/assistant/auto/messages/${msg.id}/retry`)
      .set('Authorization', b.auth)
      .expect(404);
    await http()
      .post('/assistant/auto/messages/not-an-id/retry')
      .set('Authorization', b.auth)
      .expect(404);
  });
});
