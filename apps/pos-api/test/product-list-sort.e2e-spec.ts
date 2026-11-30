import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';

type Store = Awaited<ReturnType<typeof createStore>>;

// a6-04 sort and page size of the product list; a6-06 the "Segera kedaluwarsa" filter.
describe('product list order and expiring filter (a6-04, a6-06)', () => {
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

  const post = (auth: string, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);
  const names = async (s: Store, query: string) =>
    (
      await http()
        .get(`/catalog/products?${query}`)
        .set('Authorization', s.auth)
        .expect(200)
    ).body as { data: { name: string }[]; stockCounts: Record<string, number> };

  async function day(plus: number) {
    const [r] = await admin`
      select to_char((now() at time zone 'Asia/Jakarta')::date + ${plus}::int, 'YYYY-MM-DD') as d`;
    return r.d as string;
  }

  it('orders by name, lowest stock (untracked last) or lowest price; filters what expires within 30 days', async () => {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Toko',
    }).expect(201);
    const make = async (
      name: string,
      sellingPrice: number,
      qty: number | null,
      expiresAt?: string,
    ) => {
      const p = await post(s.auth, '/catalog/products', {
        categoryId: cat.body.id,
        name,
        costPrice: 100,
        sellingPrice,
        ...(qty === null ? { type: 'service' } : {}),
      }).expect(201);
      if (qty)
        await post(s.auth, '/stock/opening', {
          productId: p.body.id,
          qty,
          ...(expiresAt ? { expiresAt } : {}),
        }).expect(201);
    };
    await make('beras', 12_000, 40, await day(60));
    await make('Air mineral', 3_000, 2, await day(5));
    await make('Cukur', 15_000, null);
    await make('Telur', 2_000, 9, await day(30));

    const order = async (sort: string) =>
      (await names(s, `sort=${sort}`)).data.map((p) => p.name);
    expect(await order('name')).toEqual([
      'Air mineral',
      'beras',
      'Cukur',
      'Telur',
    ]);
    expect(await order('stock')).toEqual([
      'Air mineral',
      'Telur',
      'beras',
      'Cukur',
    ]);
    expect(await order('price')).toEqual([
      'Telur',
      'Air mineral',
      'beras',
      'Cukur',
    ]);
    expect(await order('newest')).toEqual([
      'Telur',
      'Cukur',
      'Air mineral',
      'beras',
    ]);

    const expiring = await names(s, 'stock=expiring&sort=name');
    expect(expiring.data.map((p) => p.name)).toEqual(['Air mineral', 'Telur']);
    expect(expiring.stockCounts.expiring).toBe(2);
    const page = await names(s, 'perPage=2&sort=name&page=2');
    expect(page.data.map((p) => p.name)).toEqual(['Cukur', 'Telur']);
    await http()
      .get('/catalog/products?sort=random')
      .set('Authorization', s.auth)
      .expect(422);
  });
});
