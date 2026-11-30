import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';

// a2-12: the sales history's search box finds a receipt by its number ("24" or "#24") or by the customer's name.
describe('sales history search (a2-12)', () => {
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
  const search = async (auth: string, q: string) => {
    const res = await http()
      .get(`/sales?q=${encodeURIComponent(q)}`)
      .set('Authorization', auth)
      .expect(200);
    return res.body as {
      data: { number: number; memberName: string | null }[];
      total: number;
      summary: { count: number };
    };
  };

  it('matches the receipt number exactly or part of the customer name, in this store only', async () => {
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
    const sari = await post(s.auth, '/members', {
      name: 'Bu Sari_Warung',
      code: `M${randomUUID().slice(0, 6)}`,
      phone: '081255590001',
    }).expect(201);
    const lines = [{ productId: p.body.id, qty: 1 }];
    for (let i = 0; i < 11; i++)
      await post(s.auth, '/sales', { lines, paid: 5000 }).expect(201);
    await post(s.auth, '/sales', {
      lines,
      paid: 5000,
      memberId: sari.body.id,
    }).expect(201);

    // Number 1 is not also 10 and 11: exact, with or without "#".
    expect((await search(s.auth, '1')).data.map((r) => r.number)).toEqual([1]);
    expect((await search(s.auth, '#11')).data.map((r) => r.number)).toEqual([
      11,
    ]);
    // Part of the name, any case; the summary counts only what was found.
    const byName = await search(s.auth, 'sari');
    expect(byName.data.map((r) => r.number)).toEqual([12]);
    expect(byName.summary.count).toBe(1);
    // "_" and "%" are letters here, not patterns.
    expect((await search(s.auth, 'i_w')).data).toHaveLength(1);
    expect((await search(s.auth, 'r%')).data).toHaveLength(0);
    // Nothing found is an empty page, and a blank search is no filter.
    expect((await search(s.auth, 'tidak ada')).data).toHaveLength(0);
    expect((await search(s.auth, '  ')).total).toBe(12);

    // Another store finds nothing of this one.
    const b = await createStore();
    expect((await search(b.auth, '12')).data).toHaveLength(0);
    expect((await search(b.auth, 'sari')).data).toHaveLength(0);

    // Too long is a 422, not a 500.
    await http()
      .get(`/sales?q=${'x'.repeat(61)}`)
      .set('Authorization', s.auth)
      .expect(422);
  });
});
