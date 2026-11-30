import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;

/** YYYY-MM-DD in the store's day (Asia/Jakarta, UTC+7), shifted by `days`. */
const jakartaDay = (days = 0) =>
  new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

// UMK-2166/2167/2168 (design 60): a kasbon's due days, the customer's credit limit approved by the owner's PIN, and
// a customer who still owes cannot be deleted.
describe('kasbon limit, due days and deleting a customer who owes (design 60)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const post = (auth: string, url: string, body: object) =>
    http().post(url).set('Authorization', auth).send(body);
  const sell = (auth: string, body: object) =>
    http()
      .post('/sales')
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  /** A store with a Rp10.000 product, a Kasbon method and one customer; `cashier` adds staff (no solo mode). */
  async function setup(withCashier = true) {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Makanan',
    }).expect(201);
    const p = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Nasi uduk',
      costPrice: 5000,
      sellingPrice: 10_000,
    }).expect(201);
    await post(s.auth, '/stock/opening', {
      productId: p.body.id,
      qty: 100,
    }).expect(201);
    const kasbon = await post(s.auth, '/payment-methods', {
      name: 'Kasbon',
      kind: 'credit',
    }).expect(201);
    const m = await post(s.auth, '/members', {
      name: 'Pak Joko',
      creditLimit: 25_000,
    }).expect(201);
    const cashier = withCashier
      ? await createCashier(app, s, ['sales.create'])
      : null;
    if (cashier)
      await post(cashier.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    else await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const kasbonSale = (auth: string, qty: number, extra: object = {}) =>
      sell(auth, {
        lines: [{ productId: p.body.id, qty }],
        paymentMethodId: kasbon.body.id,
        memberId: m.body.id,
        paid: 0,
        ...extra,
      });
    return { s, cashier, memberId: m.body.id as string, kasbonSale };
  }

  const setOwnerPin = (s: Store) =>
    http()
      .put('/void-pin')
      .set('Authorization', s.freshAuth)
      .send({ pin: '135790' })
      .expect(200);

  it('stores the limit and the default due days on the customer', async () => {
    const { s, memberId } = await setup(false);
    const m = await http()
      .get(`/members/${memberId}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(m.body).toMatchObject({ creditLimit: 25_000, defaultDueDays: 14 });
    const up = await http()
      .patch(`/members/${memberId}`)
      .set('Authorization', s.auth)
      .send({ creditLimit: null, defaultDueDays: 30 })
      .expect(200);
    expect(up.body).toMatchObject({ creditLimit: null, defaultDueDays: 30 });
    for (const bad of [
      { defaultDueDays: 0 },
      { defaultDueDays: 366 },
      { creditLimit: -1 },
      { creditLimit: 1.5 },
    ])
      await http()
        .patch(`/members/${memberId}`)
        .set('Authorization', s.auth)
        .send(bad)
        .expect(422);
  });

  it('a kasbon within the limit passes; past it, 409 with the limit, the debt and the most still allowed', async () => {
    const { cashier, memberId, kasbonSale } = await setup();
    await kasbonSale(cashier!.auth, 2).expect(201); // owes 20.000 of 25.000
    const over = await kasbonSale(cashier!.auth, 1).expect(409);
    expect(over.body).toMatchObject({
      code: 'credit_limit_exceeded',
      limit: 25_000,
      owed: 20_000,
      amount: 10_000,
      maxAllowed: 5_000,
    });
    // A down payment that brings this kasbon within the limit passes.
    await kasbonSale(cashier!.auth, 1, { paid: 5000 }).expect(201);
    const credit = await http()
      .get(`/members/${memberId}/credit`)
      .set('Authorization', cashier!.auth)
      .expect(200);
    expect(credit.body).toEqual({
      owed: 25_000,
      overdueDays: 0,
      creditLimit: 25_000,
      defaultDueDays: 14,
    });
  });

  it("past the limit with the owner's PIN: the sale passes and the audit log records the approval", async () => {
    const { s, cashier, kasbonSale } = await setup();
    await setOwnerPin(s);
    await kasbonSale(cashier!.auth, 3, { ownerPin: '000000' }).expect(422);
    const ok = await kasbonSale(cashier!.auth, 3, {
      ownerPin: '135790',
    }).expect(201);
    const log = await http()
      .get('/audit-log')
      .set('Authorization', s.auth)
      .expect(200);
    const row = (
      log.body.data as { event: string; details: Record<string, unknown> }[]
    ).find((r) => r.event === 'kasbon_limit_approval');
    expect(row?.details).toMatchObject({
      saleId: ok.body.id,
      amount: 30_000,
      approval: 'owner_pin',
    });
    expect(JSON.stringify(log.body)).not.toContain('135790');
  });

  it('the solo owner passes the limit without a PIN', async () => {
    const { s, kasbonSale } = await setup(false);
    await kasbonSale(s.auth, 3).expect(201);
  });

  it("due days: the customer's default, the till's choice for one sale, refused for a cash sale", async () => {
    const { s, memberId, kasbonSale } = await setup(false);
    await http()
      .patch(`/members/${memberId}`)
      .set('Authorization', s.auth)
      .send({ creditLimit: null, defaultDueDays: 7 })
      .expect(200);
    const a = await kasbonSale(s.auth, 1).expect(201);
    const b = await kasbonSale(s.auth, 1, { dueDays: 30 }).expect(201);
    const list = await http()
      .get(`/receivables?memberId=${memberId}`)
      .set('Authorization', s.auth)
      .expect(200);
    const due = new Map(
      (list.body.data as { saleId: string; dueDate: string }[]).map((r) => [
        r.saleId,
        r.dueDate,
      ]),
    );
    expect(due.get(a.body.id)).toBe(jakartaDay(7));
    expect(due.get(b.body.id)).toBe(jakartaDay(30));
    await kasbonSale(s.auth, 1, { dueDays: 0 }).expect(422);
    const p = await http()
      .get('/catalog/products')
      .set('Authorization', s.auth)
      .expect(200);
    const productId = (p.body.data as { id: string }[])[0].id;
    await sell(s.auth, {
      lines: [{ productId, qty: 1 }],
      paid: 10_000,
      dueDays: 7,
    }).expect(422);
  });

  it('a customer who still owes cannot be deleted; once paid, they can', async () => {
    const { s, memberId, kasbonSale } = await setup(false);
    const sale = await kasbonSale(s.auth, 1).expect(201);
    const refused = await http()
      .delete(`/members/${memberId}`)
      .set('Authorization', s.auth)
      .expect(409);
    expect(refused.body).toMatchObject({
      code: 'member_has_debt',
      owed: 10_000,
    });
    const list = await http()
      .get(`/receivables?memberId=${memberId}`)
      .set('Authorization', s.auth)
      .expect(200);
    const rid = (list.body.data as { id: string; saleId: string }[]).find(
      (r) => r.saleId === sale.body.id,
    )!.id;
    await http()
      .post(`/receivables/${rid}/payments`)
      .set('Authorization', s.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ amount: 10_000 })
      .expect(201);
    await http()
      .delete(`/members/${memberId}`)
      .set('Authorization', s.auth)
      .expect(204);
  });

  it("another store gets 404 on the customer's kasbon summary", async () => {
    const { memberId } = await setup(false);
    const b = await createStore();
    await http()
      .get(`/members/${memberId}/credit`)
      .set('Authorization', b.auth)
      .expect(404);
    await http()
      .delete(`/members/${memberId}`)
      .set('Authorization', b.auth)
      .expect(404);
  });
});
