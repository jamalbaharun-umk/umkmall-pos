import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

/** G4a "Modal usaha" (plan 2026-12-15-004): the owner's facts for the calculator; no partner, no offer. */
describe('financing (G4a)', () => {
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

  const post = (a: { auth: string }, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', a.auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  it('gives the owner recorded months and last month profit, with no lending partner', async () => {
    const s = await createStore();
    const empty = await http()
      .get('/financing')
      .set('Authorization', s.auth)
      .expect(200);
    expect(empty.body).toMatchObject({
      recordedMonths: 0,
      lastMonthProfit: 0,
      partners: [],
    });

    const cat = await post(s, '/catalog/categories', {
      name: 'Sembako',
    }).expect(201);
    const p = await post(s, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Gula',
      costPrice: 15_000,
      sellingPrice: 18_000,
    }).expect(201);
    await post(s, '/stock/opening', {
      productId: p.body.id,
      qty: 10,
      unitCost: 15_000,
    }).expect(201);
    await post(s, '/shifts/open', { openingCash: 0 }).expect(201);
    const sale = await post(s, '/sales', {
      lines: [{ productId: p.body.id, qty: 2 }],
      paid: 36_000,
    }).expect(201);
    // Paid on the 10th of last month (store time), so it is last whole month's profit: 2 x (18.000 - 15.000).
    await admin`update pos.sales
                   set paid_at = (date_trunc('month', now() at time zone 'Asia/Jakarta') - interval '1 month'
                                  + interval '9 days 10 hours') at time zone 'Asia/Jakarta'
                 where id = ${sale.body.id}`;
    const got = await http()
      .get('/financing')
      .set('Authorization', s.auth)
      .expect(200);
    expect(got.body).toMatchObject({
      recordedMonths: 1,
      lastMonthProfit: 6_000,
    });
    expect(got.body.lastMonth).toMatch(/^\d{4}-\d{2}$/);
  });

  it('is the owner page only', async () => {
    const s = await createStore();
    const staff = await createCashier(app, s, [
      'reports.view',
      'payments.manage',
    ]);
    await http().get('/financing').set('Authorization', staff.auth).expect(403);
  });
});
