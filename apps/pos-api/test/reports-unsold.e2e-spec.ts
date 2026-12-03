import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { pdfText } from './support/pdf-text';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;

/** R10 a8-15 and r10-a8-02: the category filter of Laporan produk, and "Tidak laku 30 hari". */
describe('product report by category, unsold stock', () => {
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

  const get = (store: { auth: string }, path: string) =>
    http().get(path).set('Authorization', store.auth);

  const category = async (store: Store, name: string) =>
    (
      await http()
        .post('/catalog/categories')
        .set('Authorization', store.auth)
        .send({ name })
        .expect(201)
    ).body.id as string;

  /** A product with `stock` units at its cost, made 60 days ago (so it can be dead stock). */
  async function product(
    store: Store,
    categoryId: string,
    name: string,
    costPrice: number,
    stock: number,
  ) {
    const p = await http()
      .post('/catalog/products')
      .set('Authorization', store.auth)
      .send({ categoryId, name, costPrice, sellingPrice: costPrice * 2 })
      .expect(201);
    if (stock > 0)
      await http()
        .post('/stock/opening')
        .set('Authorization', store.auth)
        .send({ productId: p.body.id, qty: stock })
        .expect(201);
    await admin`update pos.products set created_at = now() - interval '60 days' where id = ${p.body.id}`;
    return p.body.id as string;
  }

  const sell = async (store: Store, productId: string, qty: number) =>
    (
      await http()
        .post('/sales')
        .set('Authorization', store.auth)
        .set('Idempotency-Key', randomUUID())
        .send({ lines: [{ productId, qty }], paid: 1_000_000 })
        .expect(201)
    ).body as { id: string };

  const today = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(
      new Date(),
    );

  async function shop() {
    const store = await createStore();
    await http()
      .post('/shifts/open')
      .set('Authorization', store.auth)
      .send({ openingCash: 0 })
      .expect(201);
    const drinks = await category(store, 'Minuman');
    const snacks = await category(store, 'Makanan ringan');
    return { store, drinks, snacks };
  }

  it('Laporan produk narrows its rows to one category and sums them apart from the store totals', async () => {
    const { store, drinks, snacks } = await shop();
    const teh = await product(store, drinks, 'Es Teh', 3000, 50);
    const keripik = await product(store, snacks, 'Keripik', 5000, 50);
    await sell(store, teh, 2); // 12.000, cost 6.000
    await sell(store, keripik, 1); // 10.000, cost 5.000
    const d = today();

    const all = await get(store, `/reports/products?from=${d}&to=${d}`).expect(
      200,
    );
    expect(all.body.category).toBeNull();
    expect(all.body.categories).toEqual([
      { id: snacks, name: 'Makanan ringan' },
      { id: drinks, name: 'Minuman' },
    ]);
    expect(all.body.rows).toHaveLength(2);

    const one = await get(
      store,
      `/reports/products?from=${d}&to=${d}&category=${drinks}`,
    ).expect(200);
    expect(one.body.category).toEqual({ id: drinks, name: 'Minuman' });
    expect((one.body.rows as { name: string }[]).map((r) => r.name)).toEqual([
      'Es Teh',
    ]);
    expect(one.body.rowTotals).toEqual({
      qty: 2,
      sales: 12_000,
      cost: 6_000,
      grossProfit: 6_000,
    });
    // The store's own totals do not move with the filter.
    expect(one.body.totals.revenue).toBe(all.body.totals.revenue);

    const csv = await get(
      store,
      `/reports/products/csv?from=${d}&to=${d}&category=${drinks}`,
    ).expect(200);
    expect(csv.text).toContain('Total Minuman');
    expect(csv.text).not.toContain('Keripik');
    expect(csv.text).not.toContain('Pajak');

    // g69-18: the PDF follows the category too: its rows, its own total, and no store-wide picture.
    const pdf = await get(
      store,
      `/reports/pdf/products?from=${d}&to=${d}&category=${drinks}`,
    )
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const flat = pdfText(pdf.body as Buffer).text.replace(/\s+/g, ' ');
    expect(flat).toContain('Kategori: Minuman');
    expect(flat).toContain('Es Teh');
    expect(flat).toContain('Rp12.000');
    expect(flat).not.toContain('Keripik');
    expect(flat).not.toContain('Penjualan per produk');

    const bad = await get(
      store,
      `/reports/products?from=${d}&to=${d}&category=abc`,
    ).expect(422);
    expect(bad.body.errors.category).toBe('Kategori tidak dikenal');
  });

  it('Tidak laku 30 hari: stock on hand, no net sale in 30 days, valued at batch cost, most valuable first', async () => {
    const { store, drinks, snacks } = await shop();
    await http()
      .put('/void-pin')
      .set('Authorization', store.freshAuth)
      .send({ pin: '135790' })
      .expect(200);
    const sold = await product(store, drinks, 'Es Teh', 3000, 50);
    const voided = await product(store, drinks, 'Kopi', 4000, 10);
    const old = await product(store, snacks, 'Keripik', 5000, 20);
    await product(store, snacks, 'Kosong', 1000, 0); // no stock: not listed
    const fresh = await http()
      .post('/catalog/products')
      .set('Authorization', store.auth)
      .send({
        categoryId: snacks,
        name: 'Baru',
        costPrice: 100,
        sellingPrice: 200,
      })
      .expect(201);
    await http()
      .post('/stock/opening')
      .set('Authorization', store.auth)
      .send({ productId: fresh.body.id, qty: 5 })
      .expect(201); // made today: not dead stock yet

    await sell(store, sold, 1);
    // Sold 40 days ago, then nothing: listed, with its last sale's date.
    const longAgo = await sell(store, old, 1);
    await admin`update pos.sales set paid_at = now() - interval '40 days' where id = ${longAgo.id}`;
    // Sold and voided inside the window: nets to nothing, so it did not sell.
    const v = await sell(store, voided, 1);
    await http()
      .post(`/sales/${v.id}/void`)
      .set('Authorization', store.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        reasonCode: 'wrong_item_or_qty',
        approverId: store.userId,
        pin: '135790',
      })
      .expect(201);

    const r = await get(store, '/reports/unsold').expect(200);
    expect(r.body.days).toBe(30);
    expect(r.body.rows).toEqual([
      expect.objectContaining({
        productId: old,
        name: 'Keripik',
        category: 'Makanan ringan',
        onHand: 19,
        value: 95_000,
        lastSoldAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      }),
      expect.objectContaining({
        productId: voided,
        onHand: 10,
        value: 40_000,
        lastSoldAt: null,
      }),
    ]);
    // Es Teh, Kopi, Keripik and Baru have stock; Kosong has none.
    expect(r.body).toMatchObject({ total: 2, stocked: 4, value: 135_000 });

    const drinksOnly = await get(
      store,
      `/reports/unsold?category=${drinks}`,
    ).expect(200);
    expect(
      (drinksOnly.body.rows as { name: string }[]).map((x) => x.name),
    ).toEqual(['Kopi']);

    const card = await get(store, '/reports/widgets/unsold?limit=1').expect(
      200,
    );
    expect(card.body.rows).toHaveLength(1);
    expect(card.body).toMatchObject({ total: 2, value: 135_000 });
  });

  it('cross-tenant: another store sees none of it, and a category of store A narrows store B to nothing', async () => {
    const a = await shop();
    await product(a.store, a.drinks, 'Es Teh', 3000, 50);
    const b = await createStore();
    const d = today();
    const r = await get(b, '/reports/unsold').expect(200);
    expect(r.body).toMatchObject({
      total: 0,
      stocked: 0,
      value: 0,
      rows: [],
    });
    const p = await get(
      b,
      `/reports/products?from=${d}&to=${d}&category=${a.drinks}`,
    ).expect(200);
    expect(p.body).toMatchObject({ category: null, categories: [], rows: [] });
    const u = await get(b, `/reports/unsold?category=${a.drinks}`).expect(200);
    expect(u.body.rows).toEqual([]);
  });

  it('needs reports.view', async () => {
    const store = await createStore();
    const plain = await createCashier(app, store, ['sales.create']);
    const viewer = await createCashier(app, store, ['reports.view']);
    for (const path of ['/reports/unsold', '/reports/widgets/unsold']) {
      await get(plain, path).expect(403);
      await get(viewer, path).expect(200);
    }
  });
});
