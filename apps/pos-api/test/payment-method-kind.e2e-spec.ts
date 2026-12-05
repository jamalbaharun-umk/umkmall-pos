import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';

/**
 * Security audit 2026-12-04 (payment-methods mutable kind): shift cash and a void's money back read a sale's kind from
 * its payment method, so a method that a sale used keeps its kind, and every change of a method is audited.
 */
describe('payment method kind is fixed once used', () => {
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
  const patch = (auth: string, url: string, body: object) =>
    http().patch(url).set('Authorization', auth).send(body);

  async function storeWithProduct() {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Minuman',
    }).expect(201);
    const p = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Kopi',
      costPrice: 1000,
      sellingPrice: 5000,
    }).expect(201);
    await post(s.auth, '/stock/opening', {
      productId: p.body.id,
      qty: 10,
    }).expect(201);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    return { ...s, productId: p.body.id as string };
  }

  it('refuses a kind change on a used method, keeps shift cash, and audits every change', async () => {
    const s = await storeWithProduct();
    const unused = await post(s.auth, '/payment-methods', {
      name: 'Dana',
      kind: 'wallet',
    }).expect(201);
    const ovo = await post(s.auth, '/payment-methods', {
      name: 'OVO',
      kind: 'wallet',
    }).expect(201);
    await http()
      .post('/sales')
      .set('Authorization', s.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        lines: [{ productId: s.productId, qty: 1 }],
        paymentMethodId: ovo.body.id,
        paid: 5000,
      })
      .expect(201);
    const expected = async () =>
      (
        await http()
          .get('/shifts/current')
          .set('Authorization', s.auth)
          .expect(200)
      ).body.expectedCash as number;
    const before = await expected();

    const refused = await patch(s.auth, `/payment-methods/${ovo.body.id}`, {
      kind: 'cash',
    }).expect(409);
    expect(refused.body.errors?.kind ?? refused.body.message).toBeTruthy();
    expect(await expected()).toBe(before);

    // A rename of a used method and a kind change of an unused one still work.
    await patch(s.auth, `/payment-methods/${ovo.body.id}`, {
      name: 'OVO Toko',
    }).expect(200);
    await patch(s.auth, `/payment-methods/${unused.body.id}`, {
      kind: 'debit',
    }).expect(200);
    await http()
      .delete(`/payment-methods/${unused.body.id}`)
      .set('Authorization', s.auth)
      .expect(204);

    const log = await http()
      .get('/audit-log?days=1')
      .set('Authorization', s.auth)
      .expect(200);
    const events = (
      log.body.data as { event: string; group: string; details: object }[]
    ).filter((r) => r.event.startsWith('payment_method_'));
    expect(events.map((r) => r.event).sort()).toEqual([
      'payment_method_delete',
      'payment_method_update',
      'payment_method_update',
    ]);
    expect(events.every((r) => r.group === 'money')).toBe(true);
    expect(events.map((r) => r.details)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kindFrom: 'wallet', kindTo: 'debit' }),
        expect.objectContaining({ renamed: true }),
      ]),
    );
  });
});
