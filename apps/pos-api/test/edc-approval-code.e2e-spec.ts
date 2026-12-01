import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';

// a3-03: a debit/card sale keeps the approval code the EDC terminal printed; it is shown in the history and on the
// receipt. Optional, letters and digits only, refused for any other method.
describe('EDC approval code (a3-03)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const post = (auth: string, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  async function store() {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Umum',
    }).expect(201);
    const p = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Teh',
      costPrice: 1000,
      sellingPrice: 5000,
    }).expect(201);
    await post(s.auth, '/stock/opening', {
      productId: p.body.id,
      qty: 50,
    }).expect(201);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const debit = await post(s.auth, '/payment-methods', {
      name: 'Kartu BCA',
      kind: 'debit',
    }).expect(201);
    return {
      s,
      lines: [{ productId: p.body.id, qty: 1 }],
      debit: debit.body.id as string,
    };
  }

  it('keeps the code of a debit sale and shows it in the history and on the receipt', async () => {
    const { s, lines, debit } = await store();
    const sale = await post(s.auth, '/sales', {
      lines,
      paid: 5000,
      paymentMethodId: debit,
      edcApprovalCode: ' ab12cd ',
    }).expect(201);
    const one = await http()
      .get(`/sales/${sale.body.id}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(one.body.edcApprovalCode).toBe('AB12CD');
    const receipt = await http()
      .get(`/sales/${sale.body.id}/receipt`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(receipt.body.edcApprovalCode).toBe('AB12CD');
    // Optional: a debit sale without one is fine.
    const none = await post(s.auth, '/sales', {
      lines,
      paid: 5000,
      paymentMethodId: debit,
    }).expect(201);
    const plain = await http()
      .get(`/sales/${none.body.id}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(plain.body.edcApprovalCode).toBeNull();
  });

  it('refuses a code on cash, and a code that is not letters and digits', async () => {
    const { s, lines, debit } = await store();
    const cash = await post(s.auth, '/sales', {
      lines,
      paid: 5000,
      edcApprovalCode: 'AB12',
    }).expect(422);
    expect(cash.body.errors.edcApprovalCode).toMatch(/kartu debit/);
    for (const bad of ['AB 12', 'x'.repeat(21), '12-34'])
      await post(s.auth, '/sales', {
        lines,
        paid: 5000,
        paymentMethodId: debit,
        edcApprovalCode: bad,
      }).expect(422);
  });
});
