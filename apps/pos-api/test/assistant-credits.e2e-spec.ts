import './support/payment-fake-env';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { parsePrice } from '../src/assistant/credits';
import {
  QuotaService,
  type ChargedModel,
} from '../src/assistant/quota.service';
import { PaymentSync } from '../src/payments-client/payment-sync.service';
import { PAYMENT_FETCH } from '../src/payments-client/payments.client';
import { signSession } from '../src/tenancy/session';
import { allowAgent } from './support/agent-access';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { PaymentApi, startPaymentApi } from './support/payment-api';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;
type Purchase = {
  id: string;
  package: string;
  amount: number;
  credits: number;
  status: string;
  paidAt: string | null;
  creditsExpireAt: string | null;
  receiptNumber: string | null;
  payment: {
    qrString: string | null;
    expiresAt: string | null;
    expired: boolean;
  } | null;
};
type Call = { url: string; init: RequestInit };

const MINUTES = 60_000;
// USD 2 in / 10 out per million tokens: 1,000 output tokens are one credit at the default credit cost.
const MODEL: ChargedModel = {
  provider: 'anthropic',
  model: 'claude-sonnet-5-5',
  price: parsePrice('2/10'),
};
const creditsOf = (n: number) => ({ input: 0, output: n * 1000 });

/**
 * Buying assistant credits (plan 2026-12-11-005, unit A4): pos-api against the REAL payment-api with its local fake
 * gateway. The test plays the owner's banking app through payment-api's `/dev/fake-gateway` controls and moves
 * payment-api's clock instead of waiting. No store here has a gateway account: the money is UMKMall's.
 */
describe('buying assistant credits (A4)', () => {
  let pay: PaymentApi;
  let app: INestApplication;
  let sync: PaymentSync;
  let quota: QuotaService;
  let link: 'ok' | 'down' = 'ok';
  /** payment-api's answer to a matching call, made up by the test; the call never reaches payment-api. */
  let answerInstead: ((c: Call) => Response | null) | null = null;
  /** Rewrites every payment payment-api answers. */
  let mangle: ((payment: Record<string, unknown>) => void) | null = null;
  let calls: Call[] = [];
  const tenants: string[] = [];
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    pay = await startPaymentApi({ fakeGateway: true });
    const env: Record<string, string> = {
      PAYMENT_API_URL: pay.url,
      PAYMENT_SERVICE_KEY: pay.serviceKey,
      POS_PAYMENT_RECONCILE_INTERVAL_SECONDS: '0',
      AI_CREDIT_PAYMENT_METHOD: 'fake_qris',
    };
    const saved = Object.fromEntries(
      Object.keys(env).map((k) => [k, process.env[k]]),
    );
    Object.assign(process.env, env);
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PAYMENT_FETCH)
        .useValue(async (url: string, init: RequestInit) => {
          const call = { url, init };
          calls.push(call);
          if (link === 'down') throw new TypeError('fetch failed');
          const made = answerInstead?.(call);
          if (made) return made;
          let res = await fetch(url, init);
          if (mangle && res.ok) {
            const body = (await res.json()) as Record<string, unknown>;
            const items = Array.isArray(body.items)
              ? (body.items as Record<string, unknown>[])
              : [body];
            for (const p of items) if ('orderRef' in p) mangle(p);
            res = new Response(JSON.stringify(body), {
              status: res.status,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return res;
        })
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
    } finally {
      for (const [k, v] of Object.entries(saved))
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    sync = app.get(PaymentSync);
    quota = app.get(QuotaService);
  }, 60_000);

  afterAll(async () => {
    let waiting: readonly unknown[] = [];
    try {
      link = 'ok';
      // Nothing is left for the job of a later suite.
      await sync.tick(later());
      waiting = await admin`
        select id from pos.ai_credit_purchases
        where status = 'awaiting_payment' and tenant_id in ${admin(tenants)}`;
    } finally {
      await app.close();
      await pay.close();
      await admin.end();
    }
    expect(waiting).toEqual([]);
  });
  beforeEach(() => {
    link = 'ok';
    answerInstead = null;
    mangle = null;
    calls = [];
  });

  const later = () => new Date(Date.now() + 10 * MINUTES);
  const store = async () => {
    const s = await createStore();
    tenants.push(s.tenantId);
    return s;
  };
  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);
  const post = (auth: string, url: string, body: object = {}, key?: string) => {
    const req = http().post(url).set('Authorization', auth);
    if (key) req.set('Idempotency-Key', key);
    return req.send(body);
  };
  const buy = (s: Store, pack = 'k100', key: string = randomUUID()) =>
    post(s.auth, '/assistant/credits/purchases', { package: pack }, key);
  const bought = async (s: Store, pack = 'k100') => {
    const res = await buy(s, pack).expect(201);
    expect(res.body.status).toBe('awaiting_payment');
    return res.body as Purchase;
  };
  const poll = async (s: Store, id: string) =>
    (await get(s.auth, `/assistant/credits/purchases/${id}`).expect(200))
      .body as Purchase;
  const balance = async (s: Store) =>
    (await get(s.auth, '/assistant/quota').expect(200)).body as {
      freeCredits: number;
      paidCredits: number;
      availableCredits: number;
    };
  const billOf = async (purchaseId: string) => {
    const [row] = await pay.sql<
      {
        id: string;
        status: string;
        payee: string;
        provider_ref: string;
        idempotency_key: string;
        amount: string;
        method: string;
        tenant_id: string;
      }[]
    >`select id, status, payee, provider_ref, idempotency_key, amount, method, tenant_id
      from payment.payments where order_ref = ${`aicredit:${purchaseId}`}`;
    return row;
  };
  async function gateway(tenantId: string, path: string, expected = 200) {
    const res = await fetch(`${pay.url}/dev/fake-gateway${path}`, {
      method: 'POST',
      headers: {
        'X-Payment-Service-Key': pay.serviceKey,
        'X-Tenant-Id': tenantId,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    expect(res.status).toBe(expected);
  }
  /** The owner pays the QR in their banking app. */
  const payQr = async (s: Store, purchaseId: string) => {
    const bill = await billOf(purchaseId);
    await gateway(s.tenantId, `/payments/${bill.provider_ref}/pay`);
  };
  const paid = async (s: Store, pack = 'k100') => {
    const p = await bought(s, pack);
    await payQr(s, p.id);
    const after = await poll(s, p.id);
    expect(after.status).toBe('paid');
    return after;
  };
  const ledger = (tenantId: string) =>
    admin<{ kind: string; paid_delta: number; ref: string | null }[]>`
      select kind, paid_delta, ref from pos.ai_credit_ledger
      where tenant_id = ${tenantId} and kind <> 'grant' order by created_at, id`;
  const owner = (s: Store) => ({
    tenantId: s.tenantId,
    kind: 'owner' as const,
    id: s.userId,
  });
  const use = async (s: Store, n: number) => {
    const h = await quota.hold(owner(s), n);
    return quota.settle(owner(s), h.holdId, creditsOf(n), MODEL);
  };

  describe('packages', () => {
    it('offers the three packages with their tax lines to the owner', async () => {
      const s = await store();
      const res = await get(s.auth, '/assistant/credits/packages').expect(200);
      expect(res.body).toEqual({
        enabled: true,
        taxPerCent: 11,
        validMonths: 12,
        packages: [
          { code: 'k100', price: 10_000, credits: 100, dpp: 9_009, ppn: 991 },
          {
            code: 'k300',
            price: 25_000,
            credits: 300,
            dpp: 22_523,
            ppn: 2_477,
          },
          {
            code: 'k700',
            price: 50_000,
            credits: 700,
            dpp: 45_045,
            ppn: 4_955,
          },
        ],
      });
    });
  });

  describe('a purchase', () => {
    it('makes a QRIS bill paid to UMKMall for a store that has no gateway account, and grants the credits when it is paid', async () => {
      const s = await store();
      const p = await bought(s, 'k300');
      expect(p).toMatchObject({
        package: 'k300',
        amount: 25_000,
        credits: 300,
        paidAt: null,
        receiptNumber: null,
        payment: {
          qrString: expect.stringContaining('FAKEQRIS.'),
          expiresAt: expect.any(String),
        },
      });
      // Nothing about the bill but the QR and its times reaches the screen.
      expect(Object.keys(p.payment!).sort()).toEqual([
        'expired',
        'expiresAt',
        'lastSyncedAt',
        'qrString',
      ]);
      const bill = await billOf(p.id);
      expect(bill).toMatchObject({
        payee: 'platform',
        status: 'pending',
        idempotency_key: `aicredit:${p.id}:1`,
        amount: '25000',
        method: 'fake_qris',
        tenant_id: s.tenantId,
      });
      expect(JSON.stringify(p)).not.toContain(bill.id);
      const accounts = await pay.sql`
        select 1 from payment.merchant_accounts where tenant_id = ${s.tenantId}`;
      expect(accounts.length).toBe(0);
      // The charge said who is paid: the store's own sales never send a payee.
      const charge = calls.find(
        (c) => c.init.method === 'POST' && c.url.endsWith('/payments'),
      )!;
      expect(JSON.parse(charge.init.body as string)).toMatchObject({
        orderRef: `aicredit:${p.id}`,
        payee: 'platform',
        attempt: 1,
      });

      // Not paid yet: a poll grants nothing.
      expect((await poll(s, p.id)).status).toBe('awaiting_payment');
      expect((await balance(s)).paidCredits).toBe(0);

      await payQr(s, p.id);
      const after = await poll(s, p.id);
      expect(after).toMatchObject({
        status: 'paid',
        payment: null,
        receiptNumber: expect.stringMatching(/^KA-\d{8}-[0-9A-F]{8}$/),
      });
      expect(await balance(s)).toMatchObject({
        freeCredits: 30,
        paidCredits: 300,
        availableCredits: 330,
      });
      expect(await ledger(s.tenantId)).toEqual([
        { kind: 'purchase', paid_delta: 300, ref: p.id },
      ]);
      // 12 months of validity, counted from the payment.
      const [row] = await admin<{ ok: boolean; credits_left: number }[]>`
        select credits_expire_at = paid_at + interval '12 months' as ok, credits_left
        from pos.ai_credit_purchases where id = ${p.id}`;
      expect(row).toEqual({ ok: true, credits_left: 300 });
      // The audit row was written with the grant: ids and amounts, the buyer as the actor.
      const audit = await admin<
        { actor_id: string; target_id: string; details: object }[]
      >`select actor_id, target_id, details from pos.audit_log
        where tenant_id = ${s.tenantId} and event = 'ai_credit_purchase'`;
      expect(audit).toEqual([
        {
          actor_id: s.userId,
          target_id: p.id,
          details: { package: 'k300', credits: 300, amount: 25_000 },
        },
      ]);
    });

    it('answers the first purchase and the same bill to a repeat of the request', async () => {
      const s = await store();
      const key = randomUUID();
      const first = await buy(s, 'k100', key).expect(201);
      const again = await buy(s, 'k100', key).expect(200);
      expect(again.body.id).toBe(first.body.id);
      expect(again.body.payment.qrString).toBe(first.body.payment.qrString);
      const rows = await pay.sql`
        select 1 from payment.payments where tenant_id = ${s.tenantId}`;
      expect(rows.length).toBe(1);
      // The same key for another package is refused, and nothing new is written.
      const other = await buy(s, 'k700', key).expect(409);
      expect(other.body.code).toBe('idempotency_key_reused');
      const mine = await admin`
        select 1 from pos.ai_credit_purchases where tenant_id = ${s.tenantId}`;
      expect(mine.length).toBe(1);
      await post(
        s.auth,
        `/assistant/credits/purchases/${first.body.id}/cancel`,
      ).expect(200);
    });

    it('grants the credits once when polls, checks and the job all learn of the payment together', async () => {
      const s = await store();
      const p = await bought(s, 'k700');
      await payQr(s, p.id);
      const url = `/assistant/credits/purchases/${p.id}`;
      const answers = await Promise.all([
        ...Array.from({ length: 10 }, () => get(s.auth, url)),
        ...Array.from({ length: 4 }, () => post(s.auth, `${url}/check`)),
        sync.tick(later()).then(() => ({ status: 200, body: {} })),
      ]);
      expect(answers.map((a) => a.status)).toEqual(answers.map(() => 200));
      expect((await poll(s, p.id)).status).toBe('paid');
      expect((await balance(s)).paidCredits).toBe(700);
      expect(await ledger(s.tenantId)).toEqual([
        { kind: 'purchase', paid_delta: 700, ref: p.id },
      ]);
      const audit = await admin`
        select 1 from pos.audit_log where tenant_id = ${s.tenantId} and event = 'ai_credit_purchase'`;
      expect(audit.length).toBe(1);
      // A second purchase adds to the balance; each has its own grant.
      await paid(s, 'k100');
      expect((await balance(s)).paidCredits).toBe(800);
    });

    it('shows the receipt of a paid purchase: UMKMall sells, the store buys, DPP and PPN add up to the total', async () => {
      const s = await store();
      const p = await paid(s, 'k300');
      const res = await get(
        s.auth,
        `/assistant/credits/purchases/${p.id}/receipt`,
      ).expect(200);
      expect(res.body).toMatchObject({
        id: p.id,
        number: p.receiptNumber,
        seller: 'UMKMall',
        buyer: null,
        package: 'k300',
        credits: 300,
        total: 25_000,
        taxPerCent: 11,
        dpp: 22_523,
        ppn: 2_477,
      });
      expect(res.body.dpp + res.body.ppn).toBe(res.body.total);
      // A purchase that is not paid has no receipt.
      const waiting = await bought(s, 'k100');
      const none = await get(
        s.auth,
        `/assistant/credits/purchases/${waiting.id}/receipt`,
      ).expect(409);
      expect(none.body.code).toBe('not_a_receipt');
      await post(
        s.auth,
        `/assistant/credits/purchases/${waiting.id}/cancel`,
      ).expect(200);
    });
  });

  describe('a purchase that is not paid', () => {
    it('expires with its QR, grants nothing, and money that comes late is payment-api’s to return', async () => {
      const s = await store();
      // The bill is made 20 minutes ago by payment-api's clock: its 15 minutes are over.
      pay.clock.advance(-20 * MINUTES);
      let p: Purchase;
      try {
        p = await bought(s);
      } finally {
        pay.clock.advance(20 * MINUTES);
      }
      expect(p.payment).toMatchObject({ expired: true });
      // payment-api still waits for money on its way: the purchase is not ended by the POS's own clock.
      const open = await post(
        s.auth,
        `/assistant/credits/purchases/${p.id}/check`,
      ).expect(200);
      expect(open.body).toMatchObject({
        status: 'awaiting_payment',
        payment: { expired: true },
      });
      pay.clock.advance(11 * MINUTES);
      try {
        const res = await post(
          s.auth,
          `/assistant/credits/purchases/${p.id}/check`,
        ).expect(200);
        expect(res.body).toMatchObject({ status: 'expired', payment: null });
      } finally {
        pay.clock.advance(-11 * MINUTES);
      }
      const bill = await billOf(p.id);
      expect(bill.status).toBe('expired');
      await gateway(s.tenantId, `/payments/${bill.provider_ref}/late-pay`);
      await sync.tick(later());
      expect((await poll(s, p.id)).status).toBe('expired');
      expect((await balance(s)).paidCredits).toBe(0);
      expect(await ledger(s.tenantId)).toEqual([]);
      const unmatched = await pay.sql`
        select kind from payment.unmatched_receipts where tenant_id = ${s.tenantId}`;
      expect(unmatched).toEqual([{ kind: 'late_payment' }]);
      // "Buat QR baru" is a new purchase with its own bill.
      const next = await paid(s);
      expect(next.id).not.toBe(p.id);
      expect((await balance(s)).paidCredits).toBe(100);
    });

    it('is cancelled by the owner once its bill is closed, and a bill paid first makes it paid instead', async () => {
      const s = await store();
      const p = await bought(s);
      const res = await post(
        s.auth,
        `/assistant/credits/purchases/${p.id}/cancel`,
      ).expect(200);
      expect(res.body).toMatchObject({ status: 'cancelled', payment: null });
      expect((await billOf(p.id)).status).toBe('cancelled');
      // A second cancel answers the same.
      await post(s.auth, `/assistant/credits/purchases/${p.id}/cancel`)
        .expect(200)
        .expect((r) => expect(r.body.status).toBe('cancelled'));

      const q = await bought(s);
      await payQr(s, q.id);
      const late = await post(
        s.auth,
        `/assistant/credits/purchases/${q.id}/cancel`,
      ).expect(200);
      expect(late.body.status).toBe('paid');
      expect((await balance(s)).paidCredits).toBe(100);
    });

    it('fails when payment-api refuses to make the bill: the charge key is closed and nothing can be paid on it', async () => {
      const s = await store();
      answerInstead = (c) =>
        c.init.method === 'POST' && c.url.endsWith('/payments')
          ? new Response(
              JSON.stringify({ message: 'Live is off', code: 'live_disabled' }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            )
          : null;
      const res = await buy(s).expect(201);
      expect(res.body).toMatchObject({ status: 'failed', payment: null });
      // payment-api's own words never reach the screen.
      expect(JSON.stringify(res.body)).not.toContain('Live is off');
      answerInstead = null;
      expect((await billOf(res.body.id)).status).toBe('cancelled');
      expect((await balance(s)).paidCredits).toBe(0);
    });

    it('stays waiting when payment-api gives no answer (503), and the same request gets the bill later', async () => {
      const s = await store();
      const key = randomUUID();
      link = 'down';
      const res = await buy(s, 'k100', key).expect(503);
      expect(res.body.code).toBe('payment_unavailable');
      const [row] = await admin<{ id: string; status: string }[]>`
        select id, status from pos.ai_credit_purchases where tenant_id = ${s.tenantId}`;
      expect(row.status).toBe('awaiting_payment');
      // A poll without payment-api shows what the POS knows.
      expect(await poll(s, row.id)).toMatchObject({
        status: 'awaiting_payment',
        payment: null,
      });
      await post(s.auth, `/assistant/credits/purchases/${row.id}/check`).expect(
        503,
      );
      link = 'ok';
      const again = await buy(s, 'k100', key).expect(200);
      expect(again.body).toMatchObject({
        id: row.id,
        status: 'awaiting_payment',
        payment: { qrString: expect.any(String) },
      });
      await paid(s);
      await payQr(s, row.id);
      expect((await poll(s, row.id)).status).toBe('paid');
      expect((await balance(s)).paidCredits).toBe(200);
    });

    it('the job closes the charge key of a purchase whose charge never arrived, so a late charge cannot be paid', async () => {
      const s = await store();
      const key = randomUUID();
      link = 'down';
      await buy(s, 'k100', key).expect(503);
      link = 'ok';
      const [row] = await admin<{ id: string }[]>`
        select id from pos.ai_credit_purchases where tenant_id = ${s.tenantId}`;
      // A poll finds no payment and concludes nothing.
      expect((await poll(s, row.id)).status).toBe('awaiting_payment');
      // Too young for the job.
      await sync.tick(new Date());
      expect((await poll(s, row.id)).status).toBe('awaiting_payment');
      await sync.tick(later());
      expect((await poll(s, row.id)).status).toBe('cancelled');
      expect((await billOf(row.id)).status).toBe('cancelled');
      // The owner's request arrives after all: it answers the ended purchase and makes no bill.
      const late = await buy(s, 'k100', key).expect(200);
      expect(late.body).toMatchObject({ id: row.id, status: 'cancelled' });
    });

    it('grants nothing on a payment that is not this purchase’s amount', async () => {
      const s = await store();
      const p = await bought(s);
      await payQr(s, p.id);
      mangle = (payment) => (payment.amount = 1);
      const res = await get(
        s.auth,
        `/assistant/credits/purchases/${p.id}`,
      ).expect(409);
      expect(res.body.code).toBe('credit_purchase_refused');
      expect((await balance(s)).paidCredits).toBe(0);
      mangle = null;
      expect((await poll(s, p.id)).status).toBe('paid');
    });
  });

  describe('who may buy', () => {
    it('store B gets 404 on store A’s purchase: read, check, cancel and receipt, and lists only its own', async () => {
      const a = await store();
      const b = await store();
      const p = await paid(a);
      const waiting = await bought(a);
      for (const id of [p.id, waiting.id]) {
        const url = `/assistant/credits/purchases/${id}`;
        await get(b.auth, url).expect(404);
        await post(b.auth, `${url}/check`).expect(404);
        await post(b.auth, `${url}/cancel`).expect(404);
        await get(b.auth, `${url}/receipt`).expect(404);
      }
      const list = await get(b.auth, '/assistant/credits/purchases').expect(
        200,
      );
      expect(list.body).toMatchObject({ items: [], total: 0 });
      // Store A's purchases did not move.
      expect((await poll(a, waiting.id)).status).toBe('awaiting_payment');
      expect((await balance(b)).paidCredits).toBe(0);
      await post(
        a.auth,
        `/assistant/credits/purchases/${waiting.id}/cancel`,
      ).expect(200);
      await get(a.auth, '/assistant/credits/purchases/not-a-uuid').expect(404);
      await get(a.auth, `/assistant/credits/purchases/${randomUUID()}`).expect(
        404,
      );
    });

    it('is for payments.manage only: a cashier and UMKMall’s agent are refused on every route', async () => {
      const s = await store();
      const p = await bought(s);
      const cashier = await createCashier(app, s, ['sales.create']);
      await allowAgent(s.userId);
      const agent = `Bearer ${await signSession(
        {
          tenantId: s.tenantId,
          actorId: s.userId,
          kind: 'agent',
          agentScopes: ['pos.read', 'pos.write'],
        },
        process.env.POS_SESSION_SECRET!,
      )}`;
      const url = `/assistant/credits/purchases/${p.id}`;
      for (const auth of [cashier.auth, agent]) {
        await get(auth, '/assistant/credits/packages').expect(403);
        await post(
          auth,
          '/assistant/credits/purchases',
          { package: 'k100' },
          randomUUID(),
        ).expect(403);
        await get(auth, '/assistant/credits/purchases').expect(403);
        await get(auth, url).expect(403);
        await post(auth, `${url}/check`).expect(403);
        await post(auth, `${url}/cancel`).expect(403);
        await get(auth, `${url}/receipt`).expect(403);
      }
      await http().get(url).expect(401);
      expect((await poll(s, p.id)).status).toBe('awaiting_payment');
      // A cashier whose role holds payments.manage may buy.
      const manager = await createCashier(app, s, ['payments.manage']);
      await get(manager.auth, url).expect(200);
      await post(manager.auth, `${url}/cancel`).expect(200);
    });

    it('refuses bad input with 422 and writes nothing', async () => {
      const s = await store();
      const unknown = await buy(s, 'k999').expect(422);
      expect(unknown.body.errors.package).toBeDefined();
      await post(s.auth, '/assistant/credits/purchases', {
        package: 'k100',
      }).expect(422);
      await post(
        s.auth,
        '/assistant/credits/purchases',
        { package: 'k100' },
        'short',
      ).expect(422);
      await post(
        s.auth,
        '/assistant/credits/purchases',
        { package: 'k100', amount: 1, tenantId: randomUUID() },
        randomUUID(),
      ).expect(422);
      await get(s.auth, '/assistant/credits/purchases?perPage=1000').expect(
        422,
      );
      const rows = await admin`
        select 1 from pos.ai_credit_purchases where tenant_id = ${s.tenantId}`;
      expect(rows.length).toBe(0);
    });

    it('lists the store’s purchases newest first, a page at a time', async () => {
      const s = await store();
      const first = await paid(s, 'k100');
      const second = await bought(s, 'k300');
      await post(
        s.auth,
        `/assistant/credits/purchases/${second.id}/cancel`,
      ).expect(200);
      const third = await paid(s, 'k700');
      const page1 = await get(
        s.auth,
        '/assistant/credits/purchases?perPage=2',
      ).expect(200);
      expect(page1.body).toMatchObject({ page: 1, perPage: 2, total: 3 });
      expect(
        (page1.body.items as Purchase[]).map((i) => [i.id, i.status]),
      ).toEqual([
        [third.id, 'paid'],
        [second.id, 'cancelled'],
      ]);
      const page2 = await get(
        s.auth,
        '/assistant/credits/purchases?perPage=2&page=2',
      ).expect(200);
      expect((page2.body.items as Purchase[]).map((i) => i.id)).toEqual([
        first.id,
      ]);
      expect(page2.body.items[0].payment).toBeNull();
    });
  });

  describe('spending and expiry', () => {
    it('spends free credits first, then paid ones from the purchase that expires first', async () => {
      const s = await store();
      const old = await paid(s, 'k100');
      const young = await paid(s, 'k300');
      // The first purchase was paid a month before the second.
      await admin`update pos.ai_credit_purchases
        set paid_at = paid_at - interval '1 month', credits_expire_at = credits_expire_at - interval '1 month',
            created_at = created_at - interval '1 month'
        where id = ${old.id}`;
      const left = async () =>
        Object.fromEntries(
          (
            await admin<{ id: string; credits_left: number }[]>`
              select id, credits_left from pos.ai_credit_purchases where tenant_id = ${s.tenantId}`
          ).map((r) => [r.id, r.credits_left]),
        );
      // 30 free credits: a call of 20 touches no paid credit.
      await use(s, 20);
      expect(await balance(s)).toMatchObject({
        freeCredits: 10,
        paidCredits: 400,
      });
      expect(await left()).toEqual({ [old.id]: 100, [young.id]: 300 });
      // 10 free, then 60 from the older purchase.
      await use(s, 70);
      expect(await balance(s)).toMatchObject({
        freeCredits: 0,
        paidCredits: 340,
      });
      expect(await left()).toEqual({ [old.id]: 40, [young.id]: 300 });
      // The rest of the older purchase, then the younger one.
      await use(s, 90);
      expect(await balance(s)).toMatchObject({ paidCredits: 250 });
      expect(await left()).toEqual({ [old.id]: 0, [young.id]: 250 });
    });

    it('expires what is left of a purchase 12 months after it was paid, and not a day earlier', async () => {
      const s = await store();
      const p = await paid(s, 'k300');
      const keep = await paid(s, 'k100');
      await use(s, 80); // 30 free + 50 of the first purchase paid
      const age = (interval: string) => admin`
        update pos.ai_credit_purchases
        set paid_at = now() - ${interval}::interval,
            credits_expire_at = now() - ${interval}::interval + interval '12 months',
            created_at = now() - ${interval}::interval
        where id = ${p.id}`;
      await age('12 months -1 day');
      expect(await balance(s)).toMatchObject({ paidCredits: 350 });
      await age('12 months 1 minute');
      expect(await balance(s)).toMatchObject({
        paidCredits: 100,
        availableCredits: 100,
      });
      expect(await ledger(s.tenantId)).toEqual([
        { kind: 'purchase', paid_delta: 300, ref: p.id },
        { kind: 'purchase', paid_delta: 100, ref: keep.id },
        { kind: 'usage', paid_delta: -50, ref: expect.any(String) },
        { kind: 'expiry', paid_delta: -250, ref: p.id },
      ]);
      // Read again: nothing expires twice, and the ledger adds up to the balance.
      await balance(s);
      const rows = await ledger(s.tenantId);
      expect(rows.length).toBe(4);
      expect(rows.reduce((n, r) => n + r.paid_delta, 0)).toBe(100);
      const [lot] = await admin<{ credits_left: number; status: string }[]>`
        select credits_left, status from pos.ai_credit_purchases where id = ${p.id}`;
      expect(lot).toEqual({ credits_left: 0, status: 'paid' });
      // An expired purchase keeps its receipt.
      await get(s.auth, `/assistant/credits/purchases/${p.id}/receipt`).expect(
        200,
      );
      // A call that needs more than what is left is refused.
      await expect(quota.hold(owner(s), 101)).rejects.toMatchObject({
        status: 402,
      });
    });
  });
});

describe('buying assistant credits without payment-api', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(() => app.close());

  it('says buying is off and refuses a purchase (409 credit_purchase_unavailable)', async () => {
    const s = await createStore();
    const packs = await request(app.getHttpServer())
      .get('/assistant/credits/packages')
      .set('Authorization', s.auth)
      .expect(200);
    expect(packs.body.enabled).toBe(false);
    const res = await request(app.getHttpServer())
      .post('/assistant/credits/purchases')
      .set('Authorization', s.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ package: 'k100' })
      .expect(409);
    expect(res.body.code).toBe('credit_purchase_unavailable');
  });
});
