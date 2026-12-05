import { INestApplication } from '@nestjs/common';
import { existsSync } from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { ADMIN_DATABASE_URL } from './support/env';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;
type Page = { data: { id: string; name: string }[]; total: number };
const ids = (body: unknown) => (body as Page).data.map((r) => r.id);

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b50000000049454e44ae426082',
  'hex',
);

describe('catalog (U2)', () => {
  let app: INestApplication;
  let a: Store;
  let b: Store;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    a = await createStore();
    b = await createStore();
  });
  afterAll(async () => {
    await app.close();
  });

  async function category(store: Store, name = `Minuman ${Math.random()}`) {
    const res = await http()
      .post('/catalog/categories')
      .set('Authorization', store.auth)
      .send({ name })
      .expect(201);
    return res.body as { id: string; name: string };
  }

  async function product(store: Store, extra: Record<string, unknown> = {}) {
    const cat = await category(store);
    const res = await http()
      .post('/catalog/products')
      .set('Authorization', store.auth)
      .send({
        categoryId: cat.id,
        name: 'Es Teh Manis',
        costPrice: 2000,
        sellingPrice: 5000,
        ...extra,
      })
      .expect(201);
    return res.body as {
      id: string;
      sku: string;
      categoryId: string;
      barcodes: string[];
    };
  }

  describe('slice check', () => {
    it('Es Teh Manis in store A is invisible to store B', async () => {
      const s1 = await createStore();
      const s2 = await createStore();
      const p = await product(s1, { name: 'Es Teh Manis' });

      const listA = await http()
        .get('/catalog/products')
        .set('Authorization', s1.auth)
        .expect(200);
      expect((listA.body as Page).data.map((r) => r.name)).toEqual([
        'Es Teh Manis',
      ]);

      const listB = await http()
        .get('/catalog/products')
        .set('Authorization', s2.auth)
        .expect(200);
      expect(listB.body).toMatchObject({ data: [], total: 0 });
      await http()
        .get(`/catalog/products/${p.id}`)
        .set('Authorization', s2.auth)
        .expect(404);
    });
  });

  describe('categories', () => {
    it('creates, lists, renames and deletes', async () => {
      const store = await createStore();
      const c = await category(store, 'Makanan');
      const list = await http()
        .get('/catalog/categories')
        .set('Authorization', store.auth)
        .expect(200);
      expect(list.body.data).toEqual([
        expect.objectContaining({ id: c.id, name: 'Makanan' }),
      ]);
      const renamed = await http()
        .patch(`/catalog/categories/${c.id}`)
        .set('Authorization', store.auth)
        .send({ name: 'Makanan Berat' })
        .expect(200);
      expect(renamed.body.name).toBe('Makanan Berat');
      await http()
        .delete(`/catalog/categories/${c.id}`)
        .set('Authorization', store.auth)
        .expect(204);
      const after = await http()
        .get('/catalog/categories')
        .set('Authorization', store.auth);
      expect(after.body.data).toEqual([]);
    });

    it('refuses a duplicate name in the same store with 409, allows it in another', async () => {
      await category(a, 'Snack');
      await http()
        .post('/catalog/categories')
        .set('Authorization', a.auth)
        .send({ name: 'Snack' })
        .expect(409);
      await category(b, 'Snack');
    });

    it('refuses deleting a category that has products with 409', async () => {
      const p = await product(a);
      await http()
        .delete(`/catalog/categories/${p.categoryId}`)
        .set('Authorization', a.auth)
        .expect(409);
    });

    it('answers 422 on a bad body', async () => {
      for (const body of [
        {},
        { name: '' },
        { name: 5 },
        { name: 'x', extra: 1 },
      ])
        await http()
          .post('/catalog/categories')
          .set('Authorization', a.auth)
          .send(body)
          .expect(422);
    });
  });

  describe('products', () => {
    it('creates, reads, updates and soft-deletes', async () => {
      const p = await product(a, {
        name: 'Kopi Susu',
        unit: 'GELAS',
        type: 'non_stock',
        barcodes: ['899000111'],
      });
      const got = await http()
        .get(`/catalog/products/${p.id}`)
        .set('Authorization', a.auth)
        .expect(200);
      expect(got.body).toMatchObject({
        name: 'Kopi Susu',
        unit: 'GELAS',
        type: 'non_stock',
        costPrice: 2000,
        sellingPrice: 5000,
        isActive: true,
        barcodes: ['899000111'],
        images: [],
      });
      expect(got.body.category.id).toBe(p.categoryId);

      const upd = await http()
        .patch(`/catalog/products/${p.id}`)
        .set('Authorization', a.auth)
        .send({ sellingPrice: 6000, isActive: false, barcodes: ['899000222'] })
        .expect(200);
      expect(upd.body).toMatchObject({
        sellingPrice: 6000,
        isActive: false,
        barcodes: ['899000222'],
      });

      await http()
        .delete(`/catalog/products/${p.id}`)
        .set('Authorization', a.auth)
        .expect(204);
      await http()
        .get(`/catalog/products/${p.id}`)
        .set('Authorization', a.auth)
        .expect(404);
      // Its barcode is free again.
      await product(a, { barcodes: ['899000222'] });
    });

    it('searches by name, SKU and barcode, filters by category, paginates', async () => {
      const store = await createStore();
      const cat = await category(store, 'Minuman');
      const other = await category(store, 'Makanan');
      const make = (name: string, categoryId: string, extra = {}) =>
        http()
          .post('/catalog/products')
          .set('Authorization', store.auth)
          .send({ categoryId, name, sellingPrice: 1000, ...extra })
          .expect(201);
      await make('Es Jeruk', cat.id, { sku: 'JRK-1' });
      await make('Es Teh', cat.id, { barcodes: ['12345678'] });
      await make('Nasi Goreng', other.id);
      await make('Es Service', other.id, { type: 'service' });
      const list = (query: Record<string, string | number>) =>
        http()
          .get('/catalog/products')
          .query(query)
          .set('Authorization', store.auth)
          .expect(200)
          .then((r) => r.body as Page & { page: number; perPage: number });
      const names = (body: { data: { name: string }[] }) =>
        body.data.map((p) => p.name).sort();

      expect(names(await list({ q: 'es' }))).toEqual([
        'Es Jeruk',
        'Es Service',
        'Es Teh',
      ]);
      expect(names(await list({ q: 'jrk-1' }))).toEqual(['Es Jeruk']);
      expect(names(await list({ q: '345' }))).toEqual(['Es Teh']);
      // The till's scan lookup asks for the exact code: a fragment finds nothing, the whole code finds the product.
      expect(names(await list({ barcode: '345' }))).toEqual([]);
      expect(names(await list({ barcode: '12345678' }))).toEqual(['Es Teh']);
      const stranger = await createStore();
      await http()
        .get('/catalog/products')
        .query({ barcode: '12345678' })
        .set('Authorization', stranger.auth)
        .expect(200)
        .then((r) => expect(r.body.data).toEqual([]));
      expect(names(await list({ q: '%' }))).toEqual([]);
      // UMK-1967: the line pickers ask for stock-tracked products only, searched and paged.
      expect(names(await list({ q: 'es', type: 'product' }))).toEqual([
        'Es Jeruk',
        'Es Teh',
      ]);
      const picker = await list({ q: 'es', type: 'product', perPage: 1 });
      expect(picker).toMatchObject({ total: 2 });
      expect(picker.data).toHaveLength(1);
      expect(names(await list({ categoryId: other.id }))).toEqual([
        'Es Service',
        'Nasi Goreng',
      ]);
      const page = await list({ perPage: 2, page: 2 });
      expect(page).toMatchObject({ page: 2, perPage: 2, total: 4 });
      expect(page.data).toHaveLength(2);
      await http()
        .get('/catalog/products')
        .query({ perPage: 1000 })
        .set('Authorization', store.auth)
        .expect(422);
    });

    it('generates a SKU without spaces when blank, unique per store', async () => {
      const store = await createStore();
      const cat = await category(store, 'Min uman');
      const skus: string[] = [];
      for (const sku of [undefined, '', undefined]) {
        const res = await http()
          .post('/catalog/products')
          .set('Authorization', store.auth)
          .send({ categoryId: cat.id, name: 'Es Teh', sellingPrice: 1000, sku })
          .expect(201);
        skus.push(res.body.sku);
      }
      for (const sku of skus)
        expect(sku).toMatch(/^[A-Z0-9]+-[A-Z0-9]+-\d{4}$/);
      expect(skus[0]).toBe('MIN-EST-0001');
      expect(new Set(skus).size).toBe(3);
    });

    it('skips a generated SKU the owner already took by hand', async () => {
      const store = await createStore();
      const cat = await category(store, 'Minuman');
      const send = (sku?: string) =>
        http().post('/catalog/products').set('Authorization', store.auth).send({
          categoryId: cat.id,
          name: 'Es Teh',
          sellingPrice: 1000,
          sku,
        });
      await send('MIN-EST-0002').expect(201);
      const res = await send().expect(201);
      expect(res.body.sku).toBe('MIN-EST-0003');
    });

    it('refuses a duplicate SKU or barcode in the same store with 409', async () => {
      const store = await createStore();
      await product(store, { sku: 'DUP-1', barcodes: ['BC-0001'] });
      const cat = await category(store);
      const base = { categoryId: cat.id, name: 'Lain', sellingPrice: 1000 };
      await http()
        .post('/catalog/products')
        .set('Authorization', store.auth)
        .send({ ...base, sku: 'DUP-1' })
        .expect(409);
      await http()
        .post('/catalog/products')
        .set('Authorization', store.auth)
        .send({ ...base, barcodes: ['BC-0001'] })
        .expect(409);
      // Another store may use the same codes.
      await product(b, { sku: 'DUP-1', barcodes: ['BC-0001'] });
    });

    it('refuses fractional, negative or string prices and spaced SKUs with 422; an inverted price only warns', async () => {
      const cat = await category(a);
      const base = { categoryId: cat.id, name: 'Harga', sellingPrice: 5000 };
      for (const bad of [
        { sellingPrice: 1500.5 },
        { sellingPrice: -1 },
        { sellingPrice: '5000' },
        { costPrice: 0.1 },
        { sku: 'MIN-ES -0001' },
        { barcodes: ['AB 12'] },
        { barcodes: ['ABC1', 'ABC1'] },
        { type: 'gift' },
        { categoryId: 'nope' },
      ])
        await http()
          .post('/catalog/products')
          .set('Authorization', a.auth)
          .send({ ...base, ...bad })
          .expect(422);
      const p = await product(a);
      // a6-12: a cost above the price is saved (a clearance price) with the loss as a warning.
      const inverted = await http()
        .patch(`/catalog/products/${p.id}`)
        .set('Authorization', a.auth)
        .send({ costPrice: 9000 })
        .expect(200);
      expect(inverted.body.costPrice).toBe(9000);
      expect(inverted.body.warnings[0]).toMatchObject({
        code: 'selling_below_cost',
        field: 'sellingPrice',
      });
      await http()
        .patch(`/catalog/products/${p.id}`)
        .set('Authorization', a.auth)
        .send({ sellingPrice: 99.9 })
        .expect(422);
    });

    it('lets a cashier holding catalog.manage write the catalog', async () => {
      const { auth } = await createCashier(app, a, ['catalog.manage']);
      const p = await product(a);
      await http()
        .patch(`/catalog/products/${p.id}`)
        .set('Authorization', auth)
        .send({ name: 'Es Teh Tawar' })
        .expect(200);
    });

    it('lets a cashier read but not write the catalog', async () => {
      // A real PIN-signed cashier: the guard refuses cashier tokens without a live session (U4).
      const { auth: cashier } = await createCashier(app, a);
      const p = await product(a);
      await http()
        .get(`/catalog/products/${p.id}`)
        .set('Authorization', cashier)
        .expect(200);
      await http()
        .patch(`/catalog/products/${p.id}`)
        .set('Authorization', cashier)
        .send({ name: 'Murah' })
        .expect(403);
    });
  });

  describe('images', () => {
    it('stores under the tenant prefix and serves bytes only through the API', async () => {
      const p = await product(a);
      const up = await http()
        .post(`/catalog/products/${p.id}/images`)
        .set('Authorization', a.auth)
        .attach('file', PNG, { filename: 'x.html', contentType: 'text/html' })
        .expect(201);
      expect(up.body).toMatchObject({
        contentType: 'image/png',
        sizeBytes: PNG.length,
      });

      const got = await http()
        .get(`/catalog/products/${p.id}/images/${up.body.id}`)
        .set('Authorization', a.auth)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(got.headers['content-type']).toBe('image/png');
      expect(got.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(got.body as Buffer, PNG)).toBe(0);

      const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
      try {
        const [row] = await admin<{ storage_key: string }[]>`
          select storage_key from pos.product_images where id = ${up.body.id}`;
        expect(
          row.storage_key.startsWith(`tenants/${a.tenantId}/products/${p.id}/`),
        ).toBe(true);
        const file = path.join(process.env.POS_STORAGE_DIR!, row.storage_key);
        expect(existsSync(file)).toBe(true);

        const detail = await http()
          .get(`/catalog/products/${p.id}`)
          .set('Authorization', a.auth);
        expect(detail.body.images).toEqual([
          { id: up.body.id, contentType: 'image/png', sizeBytes: PNG.length },
        ]);

        await http()
          .delete(`/catalog/products/${p.id}/images/${up.body.id}`)
          .set('Authorization', a.auth)
          .expect(204);
        expect(existsSync(file)).toBe(false);
      } finally {
        await admin.end();
      }
    });

    it('refuses a non-image or a missing file with 422', async () => {
      const p = await product(a);
      await http()
        .post(`/catalog/products/${p.id}/images`)
        .set('Authorization', a.auth)
        .attach('file', Buffer.from('<script>alert(1)</script>'), {
          filename: 'x.png',
          contentType: 'image/png',
        })
        .expect(422);
      await http()
        .post(`/catalog/products/${p.id}/images`)
        .set('Authorization', a.auth)
        .expect(422);
    });
  });

  describe('lowStockThreshold (UMK-1966)', () => {
    it('defaults to 5, is set on create and changed on update', async () => {
      const dflt = await product(a);
      expect(dflt).toMatchObject({ lowStockThreshold: 5 });
      const custom = await product(a, { lowStockThreshold: 12 });
      expect(custom).toMatchObject({ lowStockThreshold: 12 });
      const upd = await http()
        .patch(`/catalog/products/${custom.id}`)
        .set('Authorization', a.auth)
        .send({ lowStockThreshold: 0 })
        .expect(200);
      expect(upd.body.lowStockThreshold).toBe(0);
      const list = await http()
        .get('/catalog/products')
        .set('Authorization', a.auth)
        .expect(200);
      const row = (
        list.body as { data: { id: string; lowStockThreshold: number }[] }
      ).data.find((r) => r.id === custom.id);
      expect(row?.lowStockThreshold).toBe(0);
    });

    it('answers 422 to a negative or fractional update', async () => {
      const p = await product(a);
      for (const lowStockThreshold of [-1, 1.5]) {
        await http()
          .patch(`/catalog/products/${p.id}`)
          .set('Authorization', a.auth)
          .send({ lowStockThreshold })
          .expect(422);
      }
    });

    it('?stock=low|out filters by on-hand against the threshold, with counts; B sees none of it', async () => {
      const store = await createStore();
      const mk = async (name: string, extra: Record<string, unknown> = {}) =>
        (await product(store, { name, ...extra })).id;
      const stockOf = (productId: string, qty: number) =>
        http()
          .post('/stock/opening')
          .set('Authorization', store.auth)
          .send({ productId, qty })
          .expect(201);
      const enough = await mk('Cukup');
      await stockOf(enough, 50);
      const low = await mk('Menipis');
      await stockOf(low, 3);
      const edge = await mk('Tepat batas', { lowStockThreshold: 10 });
      await stockOf(edge, 10);
      const out = await mk('Habis'); // no batches
      await mk('Jasa', { type: 'service' });
      // g67L-02: a hidden product at 0 is in no stock tab, like the summary that counts what is on sale.
      await mk('Disembunyikan', { isActive: false });
      const get = (auth: string, query: object) =>
        http().get('/catalog/products').query(query).set('Authorization', auth);
      const lowRes = await get(store.auth, { stock: 'low' }).expect(200);
      expect(ids(lowRes.body).sort()).toEqual([low, edge].sort());
      expect(lowRes.body.total).toBe(2);
      const outRes = await get(store.auth, { stock: 'out' }).expect(200);
      expect(ids(outRes.body)).toEqual([out]);
      const all = await get(store.auth, {}).expect(200);
      expect(all.body.total).toBe(6);
      expect(all.body.stockCounts).toEqual({ low: 2, out: 1, expiring: 0 });
      const summary = await http()
        .get('/summaries/products')
        .set('Authorization', store.auth)
        .expect(200);
      expect(summary.body.stock.out).toBe(all.body.stockCounts.out);
      expect(summary.body.attention).toBe(
        all.body.stockCounts.low + all.body.stockCounts.out,
      );
      // The counts ignore the stock filter itself.
      expect(lowRes.body.stockCounts).toEqual({ low: 2, out: 1, expiring: 0 });
      await get(store.auth, { stock: 'nope' }).expect(422);
      const other = await get(b.auth, { stock: 'out' }).expect(200);
      expect(ids(other.body)).not.toContain(out);
    });

    it('B cannot change the threshold of an A product (404)', async () => {
      const p = await product(a);
      await http()
        .patch(`/catalog/products/${p.id}`)
        .set('Authorization', b.auth)
        .send({ lowStockThreshold: 99 })
        .expect(404);
      const again = await http()
        .get(`/catalog/products/${p.id}`)
        .set('Authorization', a.auth);
      expect(again.body.lowStockThreshold).toBe(5);
    });
  });

  it('UMK-2176: a product without a category goes to "Umum", made once per store and never shared', async () => {
    const s = await createStore();
    const make = async (store: Store) =>
      (
        await http()
          .post('/catalog/products')
          .set('Authorization', store.auth)
          .send({ name: 'Kopi', sellingPrice: 3000 })
          .expect(201)
      ).body as { categoryId: string };
    const first = await make(s);
    const second = await make(s);
    expect(second.categoryId).toBe(first.categoryId);
    const list = await http()
      .get('/catalog/categories')
      .set('Authorization', s.auth)
      .expect(200);
    const umum = (list.body.data as { name: string }[]).filter(
      (c) => c.name === 'Umum',
    );
    expect(umum).toHaveLength(1);
    expect((await make(b)).categoryId).not.toBe(first.categoryId);
  });

  describe('cross-tenant: store B never reaches store A', () => {
    let pA: { id: string; categoryId: string };
    let imageA: string;

    beforeAll(async () => {
      pA = await product(a, { barcodes: [`X-${Date.now()}`] });
      const up = await http()
        .post(`/catalog/products/${pA.id}/images`)
        .set('Authorization', a.auth)
        .attach('file', PNG, 'p.png')
        .expect(201);
      imageA = up.body.id;
    });

    it('excludes A from B lists', async () => {
      const cats = await http()
        .get('/catalog/categories')
        .set('Authorization', b.auth);
      expect(ids(cats.body)).not.toContain(pA.categoryId);
      const prods = await http()
        .get('/catalog/products')
        .set('Authorization', b.auth);
      expect(ids(prods.body)).not.toContain(pA.id);
      const filtered = await http()
        .get('/catalog/products')
        .query({ categoryId: pA.categoryId })
        .set('Authorization', b.auth);
      expect(filtered.body).toMatchObject({ data: [], total: 0 });
      // UMK-1967: the picker's search (name, SKU, barcode) never finds A's product from B.
      const barcodeA = (
        await http()
          .get(`/catalog/products/${pA.id}`)
          .set('Authorization', a.auth)
      ).body as { name: string; sku: string; barcodes: string[] };
      for (const q of [barcodeA.name, barcodeA.sku, barcodeA.barcodes[0]]) {
        const found = await http()
          .get('/catalog/products')
          .query({ q, type: 'product' })
          .set('Authorization', b.auth)
          .expect(200);
        expect(ids(found.body)).not.toContain(pA.id);
      }
    });

    it('answers 404 to B on every route that names an A id', async () => {
      const cases: [string, string, object?][] = [
        ['patch', `/catalog/categories/${pA.categoryId}`, { name: 'Curian' }],
        ['delete', `/catalog/categories/${pA.categoryId}`],
        ['get', `/catalog/products/${pA.id}`],
        ['patch', `/catalog/products/${pA.id}`, { name: 'Curian' }],
        ['delete', `/catalog/products/${pA.id}`],
        ['get', `/catalog/products/${pA.id}/images/${imageA}`],
        ['delete', `/catalog/products/${pA.id}/images/${imageA}`],
      ];
      for (const [method, url, body] of cases) {
        const req = (
          http() as unknown as Record<string, (u: string) => request.Test>
        )
          [method](url)
          .set('Authorization', b.auth);
        const res = await (body ? req.send(body) : req);
        expect(`${method} ${url} ${res.status}`).toBe(`${method} ${url} 404`);
      }
      await http()
        .post(`/catalog/products/${pA.id}/images`)
        .set('Authorization', b.auth)
        .attach('file', PNG, 'p.png')
        .expect(404);
    });

    it('answers 404 to B on A image id under a B product', async () => {
      const pB = await product(b);
      await http()
        .get(`/catalog/products/${pB.id}/images/${imageA}`)
        .set('Authorization', b.auth)
        .expect(404);
    });

    it('refuses B attaching A category to its product with 422', async () => {
      await http()
        .post('/catalog/products')
        .set('Authorization', b.auth)
        .send({ categoryId: pA.categoryId, name: 'Curian', sellingPrice: 1 })
        .expect(422);
      const pB = await product(b);
      await http()
        .patch(`/catalog/products/${pB.id}`)
        .set('Authorization', b.auth)
        .send({ categoryId: pA.categoryId })
        .expect(422);
    });

    it('left A untouched', async () => {
      const got = await http()
        .get(`/catalog/products/${pA.id}`)
        .set('Authorization', a.auth)
        .expect(200);
      expect(got.body.name).toBe('Es Teh Manis');
      expect(got.body.images).toHaveLength(1);
    });
  });
});
