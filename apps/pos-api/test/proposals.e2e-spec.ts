import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { ProposalsService } from '../src/proposals/proposals.service';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;
type Auth = { auth: string };
type PriceCard = {
  key: string;
  productId: string;
  price: number;
  proposedPrice: number;
  marginNow: number;
  marginNew: number;
};
type Proposals = {
  priceTargetPercent: number | null;
  price: PriceCard[];
  winback: { customers: { memberId: string; goneDays: number }[] } | null;
  kasbon: {
    customers: { memberId: string; amount: number; overdueDays: number }[];
    youngCount: number;
  } | null;
  restock: { products: number } | null;
};

const uniquePhone = () =>
  `0812${Math.floor(Math.random() * 1e8)
    .toString()
    .padStart(8, '0')}`;

/** G2a "Usulan asisten" (plan 2026-12-15-002): GET /proposals and its actions. */
describe('assistant proposals (G2a)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  const post = (a: Auth, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', a.auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);
  const get = (a: Auth, path = '/proposals') =>
    http().get(path).set('Authorization', a.auth);
  const proposals = async (a: Auth) =>
    (await get(a).expect(200)).body as Proposals;

  /** Minyak (price 36.000) bought at 33.000 ten days ago and at 34.200 now; a Kasbon method; an open shift. */
  async function shop() {
    const s = await createStore();
    const cat = await post(s, '/catalog/categories', {
      name: 'Sembako',
    }).expect(201);
    const minyak = (
      await post(s, '/catalog/products', {
        categoryId: cat.body.id,
        name: 'Minyak goreng 2 L',
        costPrice: 33_000,
        sellingPrice: 36_000,
      }).expect(201)
    ).body.id as string;
    const supplier = (await post(s, '/suppliers', { name: 'Agen' }).expect(201))
      .body.id as string;
    const buy = async (unitCost: number) => {
      const o = await post(s, '/purchasing/orders', {
        supplierId: supplier,
        lines: [{ productId: minyak, qty: 50, unitCost }],
      }).expect(201);
      await post(s, `/purchasing/orders/${o.body.id}/approve`, {}).expect(200);
      return o.body.id as string;
    };
    const first = await buy(33_000);
    await admin`update pos.purchase_orders set approved_at = now() - interval '10 days',
                created_at = now() - interval '10 days' where id = ${first}`;
    await buy(34_200);
    const kasbon = (
      await post(s, '/payment-methods', {
        name: 'Kasbon',
        kind: 'credit',
      }).expect(201)
    ).body.id as string;
    await post(s, '/shifts/open', { openingCash: 0 }).expect(201);
    const member = async (name: string) =>
      (
        await post(s, '/members', {
          name,
          code: `M${randomUUID().slice(0, 6)}`,
          phone: uniquePhone(),
        }).expect(201)
      ).body.id as string;
    /** A cash sale to the member, dated `daysAgo` days back. */
    const visit = async (memberId: string, daysAgo: number) => {
      const sale = await post(s, '/sales', {
        lines: [{ productId: minyak, qty: 1 }],
        memberId,
        paid: 36_000,
      }).expect(201);
      await admin`update pos.sales set paid_at = now() - make_interval(days => ${daysAgo}),
                  created_at = now() - make_interval(days => ${daysAgo}) where id = ${sale.body.id}`;
    };
    /** A kasbon sale to the member, `overdue` days past its due date. */
    const owe = async (memberId: string, overdue: number) => {
      const sale = await post(s, '/sales', {
        lines: [{ productId: minyak, qty: 1 }],
        memberId,
        paymentMethodId: kasbon,
        paid: 0,
      }).expect(201);
      await admin`update pos.receivables set due_date = (now() at time zone 'Asia/Jakarta')::date - ${overdue}::int
                   where id = ${sale.body.receivableId}`;
    };
    return { ...s, minyak, member, visit, owe };
  }

  const priceOf = async (s: Store, productId: string) =>
    (
      await http()
        .get(`/catalog/products/${productId}`)
        .set('Authorization', s.auth)
        .expect(200)
    ).body.sellingPrice as number;

  it('proposes a price after a cost rise, applies it now and undoes it', async () => {
    const s = await shop();
    const p = await proposals(s);
    expect(p.priceTargetPercent).toBe(10);
    expect(p.price).toEqual([
      expect.objectContaining({
        productId: s.minyak,
        price: 36_000,
        proposedPrice: 38_000,
        marginNow: 5,
        marginNew: 10,
        key: `${s.minyak}:38000`,
      }),
    ]);

    const change = await post(s, '/proposals/price', {
      productId: s.minyak,
      price: 38_000,
      when: 'now',
    }).expect(201);
    expect(change.body).toMatchObject({
      status: 'applied',
      oldPrice: 36_000,
      newPrice: 38_000,
    });
    expect(await priceOf(s, s.minyak)).toBe(38_000);
    expect((await proposals(s)).price).toEqual([]);
    // The till tags it "Harga baru".
    const cashier = await createCashier(app, s, ['sales.create']);
    expect(
      (await get(cashier, '/proposals/price-changes/recent').expect(200)).body,
    ).toEqual({
      productIds: [s.minyak],
    });

    await post(s, `/proposals/price/${change.body.id}/undo`, {}).expect(200);
    expect(await priceOf(s, s.minyak)).toBe(36_000);
    // Undone twice: closed.
    await post(s, `/proposals/price/${change.body.id}/undo`, {}).expect(409);
  });

  it('sets a price for tomorrow morning and the job applies it when due', async () => {
    const s = await shop();
    const change = await post(s, '/proposals/price', {
      productId: s.minyak,
      price: 38_000,
      when: 'tomorrow',
    }).expect(201);
    expect(change.body.status).toBe('pending');
    expect(new Date(change.body.effectiveAt).getTime()).toBeGreaterThan(
      Date.now(),
    );
    // Pending: no card, price unchanged, the job leaves it.
    expect((await proposals(s)).price).toEqual([]);
    const job = app.get(ProposalsService);
    await job.applyDue();
    expect(await priceOf(s, s.minyak)).toBe(36_000);
    await admin`update pos.price_changes set effective_at = now() - interval '1 minute' where id = ${change.body.id}`;
    expect(await job.applyDue()).toBeGreaterThanOrEqual(1);
    expect(await priceOf(s, s.minyak)).toBe(38_000);
  });

  const audits = async (tenantId: string) =>
    (
      await admin`select event, actor_kind, details from pos.audit_log
                   where tenant_id = ${tenantId} and event like 'price_change%' order by seq`
    ).map((r) => ({
      event: r.event as string,
      kind: r.actor_kind as string,
      details: r.details as Record<string, unknown>,
    }));

  it('logs every price change, its undo and the job, in Log aktivitas', async () => {
    const s = await shop();
    const now = await post(s, '/proposals/price', {
      productId: s.minyak,
      price: 38_000,
      when: 'now',
    }).expect(201);
    await post(s, `/proposals/price/${now.body.id}/undo`, {}).expect(200);
    const later = await post(s, '/proposals/price', {
      productId: s.minyak,
      price: 38_000,
      when: 'tomorrow',
    }).expect(201);
    await admin`update pos.price_changes set effective_at = now() - interval '1 minute' where id = ${later.body.id}`;
    await app.get(ProposalsService).applyDue();
    expect(await audits(s.tenantId)).toEqual([
      {
        event: 'price_change',
        kind: 'owner',
        details: { oldPrice: 36_000, newPrice: 38_000, when: 'now' },
      },
      {
        event: 'price_change_undo',
        kind: 'owner',
        details: { oldPrice: 36_000, newPrice: 38_000, restored: 36_000 },
      },
      {
        event: 'price_change',
        kind: 'owner',
        details: { oldPrice: 36_000, newPrice: 38_000, when: 'tomorrow' },
      },
      {
        event: 'price_change',
        kind: 'owner',
        details: { oldPrice: 36_000, newPrice: 38_000, when: 'applied' },
      },
    ]);
  });

  it('drops a scheduled price when the owner changed the price by hand first', async () => {
    const s = await shop();
    const later = await post(s, '/proposals/price', {
      productId: s.minyak,
      price: 38_000,
      when: 'tomorrow',
    }).expect(201);
    await http()
      .patch(`/catalog/products/${s.minyak}`)
      .set('Authorization', s.auth)
      .send({ sellingPrice: 40_000 })
      .expect(200);
    await admin`update pos.price_changes set effective_at = now() - interval '1 minute' where id = ${later.body.id}`;
    await app.get(ProposalsService).applyDue();
    expect(await priceOf(s, s.minyak)).toBe(40_000);
    const [row] =
      await admin`select status from pos.price_changes where id = ${later.body.id}`;
    expect(row.status).toBe('undone');
  });

  it('shows win-back customers only to someone who may see customers', async () => {
    const s = await shop();
    const sri = await s.member('Bu Sri');
    for (const d of [46, 39, 32, 25]) await s.visit(sri, d);
    const reports = await createCashier(app, s, ['reports.view']);
    expect((await proposals(reports)).winback).toBeNull();
    await post(reports, '/proposals/outreach', {
      kind: 'winback',
      memberId: sri,
    }).expect(403);
    await post(reports, '/proposals/dismiss', {
      kind: 'winback',
      key: 'list',
    }).expect(403);
    const both = await createCashier(app, s, [
      'reports.view',
      'members.manage',
    ]);
    expect((await proposals(both)).winback!.customers).toHaveLength(1);
  });

  it('hides a card for 14 days and brings it back on Urungkan', async () => {
    const s = await shop();
    const key = `${s.minyak}:38000`;
    await post(s, '/proposals/dismiss', { kind: 'price', key }).expect(200);
    expect((await proposals(s)).price).toEqual([]);
    await post(s, '/proposals/dismiss/undo', { kind: 'price', key }).expect(
      200,
    );
    expect((await proposals(s)).price).toHaveLength(1);
  });

  it('finds regulars who stopped coming, once a month each', async () => {
    const s = await shop();
    const sri = await s.member('Bu Sri');
    for (const d of [46, 39, 32, 25]) await s.visit(sri, d);
    const fresh = await s.member('Pak Joko');
    for (const d of [20, 13, 6]) await s.visit(fresh, d);
    const p = await proposals(s);
    expect(p.winback!.customers).toEqual([
      expect.objectContaining({ memberId: sri, goneDays: 25 }),
    ]);

    const first = await post(s, '/proposals/outreach', {
      kind: 'winback',
      memberId: sri,
    }).expect(200);
    expect(first.body.first).toBe(true);
    const again = await post(s, '/proposals/outreach', {
      kind: 'winback',
      memberId: sri,
    }).expect(200);
    expect(again.body.first).toBe(false);
    expect((await proposals(s)).winback).toBeNull();
  });

  it('proposes kasbon reminders only past 7 days overdue, weekly per customer', async () => {
    const s = await shop();
    const darto = await s.member('Pak Darto');
    await s.owe(darto, 12);
    const andi = await s.member('Mas Andi');
    await s.owe(andi, 2);
    const p = await proposals(s);
    expect(p.kasbon).toMatchObject({
      customers: [{ memberId: darto, amount: 36_000, overdueDays: 12 }],
      youngCount: 1,
    });
    await post(s, '/proposals/outreach', {
      kind: 'kasbon',
      memberId: darto,
    }).expect(200);
    expect((await proposals(s)).kasbon).toBeNull();
  });

  it('shows a cashier only the kasbon card and refuses them prices', async () => {
    const s = await shop();
    const darto = await s.member('Pak Darto');
    await s.owe(darto, 12);
    const kasir = await createCashier(app, s, [
      'sales.create',
      'receivables.manage',
    ]);
    const p = await proposals(kasir);
    expect(p.price).toEqual([]);
    expect(p.winback).toBeNull();
    expect(p.restock).toBeNull();
    expect(p.priceTargetPercent).toBeNull();
    expect(p.kasbon!.customers).toHaveLength(1);
    await post(kasir, '/proposals/price', {
      productId: s.minyak,
      price: 38_000,
      when: 'now',
    }).expect(403);
    await post(kasir, '/proposals/dismiss', { kind: 'price', key: 'x' }).expect(
      403,
    );
    const seller = await createCashier(app, s, ['sales.create']);
    await get(seller).expect(403);
  });

  it('refuses bad input with 422', async () => {
    const s = await shop();
    await post(s, '/proposals/price', {
      productId: s.minyak,
      price: -1,
      when: 'now',
    }).expect(422);
    await post(s, '/proposals/price', {
      productId: s.minyak,
      price: 38_000,
      when: 'later',
    }).expect(422);
    await post(s, '/proposals/price', {
      productId: s.minyak,
      price: 38_000,
      when: 'now',
      tenantId: randomUUID(),
    }).expect(422);
    await post(s, '/proposals/dismiss', {
      kind: 'price',
      key: 'NOT OK',
    }).expect(422);
    await http()
      .put('/proposals/settings')
      .set('Authorization', s.auth)
      .send({ priceTargetPercent: 95 })
      .expect(422);
  });

  it('uses the store target', async () => {
    const s = await shop();
    await http()
      .put('/proposals/settings')
      .set('Authorization', s.auth)
      .send({ priceTargetPercent: 4 })
      .expect(200);
    // 5% now meets 4%: no proposal.
    expect((await proposals(s)).price).toEqual([]);
  });

  it("never shows or touches another store's proposals", async () => {
    const a = await shop();
    const sri = await a.member('Bu Sri');
    for (const d of [46, 39, 32, 25]) await a.visit(sri, d);
    await a.owe(sri, 12);
    const change = await post(a, '/proposals/price', {
      productId: a.minyak,
      price: 38_000,
      when: 'tomorrow',
    }).expect(201);
    const b = await createStore();
    expect(await proposals(b)).toMatchObject({
      price: [],
      winback: null,
      kasbon: null,
    });
    await post(b, '/proposals/price', {
      productId: a.minyak,
      price: 38_000,
      when: 'now',
    }).expect(404);
    await post(b, `/proposals/price/${change.body.id}/undo`, {}).expect(404);
    await post(b, '/proposals/outreach', {
      kind: 'kasbon',
      memberId: sri,
    }).expect(404);
    expect(
      (await get(b, '/proposals/price-changes/recent').expect(200)).body
        .productIds,
    ).toEqual([]);
    // A's change is still pending.
    expect(
      (
        await admin`select status from pos.price_changes where id = ${change.body.id}`
      )[0].status,
    ).toBe('pending');
  });
});
