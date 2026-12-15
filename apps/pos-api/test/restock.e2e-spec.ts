import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;
type RestockRow = {
  productId: string;
  name: string;
  onHand: number;
  status: string;
  supplierId: string | null;
  buyUnit: { id: string | null; name: string; qty: number } | null;
  suggestedCount: number;
  suggestedBaseQty: number;
  lastPrice: number | null;
  estimate: number | null;
  cheaper: {
    supplierId: string;
    supplierName: string;
    unitCost: number;
  } | null;
};

/** G1a "Daftar belanja" (plan 2026-12-15-001): GET /restock. */
describe('restock list (G1a)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const post = (store: Store, path: string, body: object, status = 201) =>
    http()
      .post(path)
      .set('Authorization', store.auth)
      .send(body)
      .expect(status)
      .then((r) => r.body as Record<string, unknown> & { id: string });

  async function product(
    store: Store,
    categoryId: string,
    name: string,
    extra: Record<string, unknown> = {},
  ) {
    return (
      await post(store, '/catalog/products', {
        categoryId,
        name,
        costPrice: 2000,
        sellingPrice: 5000,
        lowStockThreshold: 5,
        ...extra,
      })
    ).id;
  }

  const supplier = async (store: Store, name: string, phone?: string) =>
    (await post(store, '/suppliers', { name, ...(phone ? { phone } : {}) })).id;

  async function bought(store: Store, supplierId: string, lines: object[]) {
    const o = await post(store, '/purchasing/orders', { supplierId, lines });
    await post(store, `/purchasing/orders/${o.id}/approve`, {}, 200);
  }

  const sell = (store: Store, productId: string, qty: number) =>
    http()
      .post('/sales')
      .set('Authorization', store.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ productId, qty }], paid: 10_000_000 })
      .expect(201);

  const list = (store: { auth: string }, query = '') =>
    http().get(`/restock${query}`).set('Authorization', store.auth);
  type Group = {
    supplierId: string | null;
    name: string | null;
    phone: string | null;
    products: number;
    estimate: number;
    rows: RestockRow[];
  };
  const rowsOf = (body: { data: Group[] }) => body.data.flatMap((g) => g.rows);

  async function shop() {
    const store = await createStore();
    await post(store, '/shifts/open', { openingCash: 0 });
    const cat = (await post(store, '/catalog/categories', { name: 'Sembako' }))
      .id;
    const grosir = await supplier(store, 'Grosir Sinar Jaya', '081234567890');
    const agen = await supplier(store, 'Agen Makmur');

    // Beras: bought from Agen Makmur at 58.000 first, then from Sinar Jaya at 60.000 (the last purchase).
    const beras = await product(store, cat, 'Beras 5 kg');
    await bought(store, agen, [{ productId: beras, qty: 1, unitCost: 58_000 }]);
    await bought(store, grosir, [
      { productId: beras, qty: 10, unitCost: 60_000 },
    ]);
    await sell(store, beras, 9); // 2 left, 9 used in 28 days

    // Gula: bought per dus of 12 from Sinar Jaya, all sold.
    const gula = await product(store, cat, 'Gula 1 kg', {
      units: [{ name: 'Dus', unitQty: 12, price: 200_000 }],
    });
    const unitId = (
      await http()
        .get(`/catalog/products/${gula}`)
        .set('Authorization', store.auth)
        .expect(200)
    ).body.units[0].id as string;
    await bought(store, grosir, [
      { productId: gula, unitId, unitCount: 1, unitPrice: 180_000 },
    ]);
    await sell(store, gula, 12);

    // Kopi: opening stock only, never bought from a supplier.
    const kopi = await product(store, cat, 'Kopi sachet');
    await post(store, '/stock/opening', { productId: kopi, qty: 1 });

    // Teh: plenty on the shelf, so it is not on the list.
    const teh = await product(store, cat, 'Teh celup');
    await post(store, '/stock/opening', { productId: teh, qty: 100 });

    return { store, grosir, agen, beras, gula, unitId, kopi, teh };
  }

  it('lists what to buy per supplier, with buying units, prices and a cheaper supplier', async () => {
    const s = await shop();
    const res = await list(s.store).expect(200);
    const rows = rowsOf(res.body);
    expect(rows.map((r) => r.name)).toEqual([
      'Gula 1 kg', // Grosir Sinar Jaya, empty shelf first
      'Beras 5 kg',
      'Kopi sachet', // no supplier, last
    ]);
    const [gula, beras, kopi] = rows;

    // 9 used in 28 days over 7 days = 3 (rounded up); 3 + threshold 5 - 2 on hand = 6.
    expect(beras).toMatchObject({
      onHand: 2,
      status: 'low',
      supplierId: s.grosir,
      buyUnit: null,
      suggestedCount: 6,
      suggestedBaseQty: 6,
      lastPrice: 60_000,
      priceSource: 'purchase',
      estimate: 360_000,
      cheaper: {
        supplierId: s.agen,
        supplierName: 'Agen Makmur',
        unitCost: 58_000,
      },
    });
    // 12 used: 3 a week + 5 - 0 = 8 base units -> one dus of 12 at the dus price paid.
    expect(gula).toMatchObject({
      onHand: 0,
      status: 'out',
      buyUnit: { id: s.unitId, name: 'Dus', qty: 12 },
      suggestedCount: 1,
      suggestedBaseQty: 12,
      lastPrice: 180_000,
      estimate: 180_000,
      cheaper: null,
    });
    // Never bought: priced at the product's cost price, no supplier.
    expect(kopi).toMatchObject({
      supplierId: null,
      suggestedCount: 4,
      lastPrice: 2000,
      priceSource: 'cost',
      estimate: 8000,
    });
    expect(rows.find((r) => r.productId === s.teh)).toBeUndefined();

    expect(
      (res.body.data as Group[]).map(({ rows: groupRows, ...g }) => ({
        ...g,
        rows: groupRows.length,
      })),
    ).toEqual([
      {
        supplierId: s.grosir,
        name: 'Grosir Sinar Jaya',
        phone: '081234567890',
        openDraft: null,
        products: 2,
        estimate: 540_000,
        rows: 2,
      },
      {
        supplierId: null,
        name: null,
        phone: null,
        openDraft: null,
        products: 1,
        estimate: 8000,
        rows: 1,
      },
    ]);
    expect(res.body.summary).toEqual({
      products: 3,
      out: 1,
      estimate: 548_000,
      unpriced: 0,
      suppliers: 1,
      withoutSupplier: 1,
    });
    expect(res.body).toMatchObject({ days: 7, total: 2, page: 1 });
  });

  it('names the newest open draft purchase of a supplier, so a reload does not order twice', async () => {
    const s = await shop();
    const first = await post(s.store, '/purchasing/orders', {
      supplierId: s.grosir,
      lines: [{ productId: s.beras, qty: 6, unitCost: 60_000 }],
    });
    const second = await post(s.store, '/purchasing/orders', {
      supplierId: s.grosir,
      lines: [{ productId: s.beras, qty: 7, unitCost: 60_000 }],
    });
    const res = await list(s.store).expect(200);
    const grosir = (res.body.data as Group[]).find(
      (g) => g.supplierId === s.grosir,
    ) as Group & { openDraft: { id: string; number: number } | null };
    expect(grosir.openDraft).toMatchObject({ id: second.id });
    expect(grosir.openDraft!.id).not.toBe(first.id);
    // An approved purchase is not a draft.
    await post(s.store, `/purchasing/orders/${second.id}/approve`, {}, 200);
    await post(s.store, `/purchasing/orders/${first.id}/approve`, {}, 200);
    const after = await list(s.store).expect(200);
    expect(
      (after.body.data as Group[]).every(
        (g) => (g as Group & { openDraft: unknown }).openDraft === null,
      ),
    ).toBe(true);
  });

  it('pages by supplier, never splitting one supplier across pages', async () => {
    const s = await shop();
    const res = await list(s.store, '?perPage=1&page=1').expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].rows).toHaveLength(2);
    expect(res.body.total).toBe(2);
    const second = await list(s.store, '?perPage=1&page=2').expect(200);
    expect(second.body.data[0]).toMatchObject({ supplierId: null });
    // The summary always counts the whole list.
    expect(second.body.summary.products).toBe(3);
  });

  it('buys for more days when asked', async () => {
    const s = await shop();
    const res = await list(s.store, '?days=28').expect(200);
    const beras = rowsOf(res.body).find((r) => r.productId === s.beras)!;
    // 9 over 28 days + 5 - 2 = 12.
    expect(beras.suggestedCount).toBe(12);
    expect(res.body.days).toBe(28);
  });

  it('drops a deleted supplier: its products wait for a new one', async () => {
    const s = await shop();
    await http()
      .delete(`/suppliers/${s.grosir}`)
      .set('Authorization', s.store.auth)
      .expect(204);
    const res = await list(s.store).expect(200);
    const rows = rowsOf(res.body);
    expect(rows.every((r) => r.supplierId === null)).toBe(true);
    // Beras was last bought from the deleted supplier: no cheaper-elsewhere hint without a supplier to compare.
    expect(rows.find((r) => r.productId === s.beras)!.cheaper).toBeNull();
    expect(res.body.data).toHaveLength(1);
  });

  it('refuses bad input with 422', async () => {
    const s = await shop();
    await list(s.store, '?days=0').expect(422);
    await list(s.store, '?days=61').expect(422);
    await list(s.store, '?tenantId=x').expect(422);
  });

  it('is for purchasing.manage only', async () => {
    const s = await shop();
    const cashier = await createCashier(app, s.store, ['sales.create']);
    await list(cashier).expect(403);
    const buyer = await createCashier(app, s.store, ['purchasing.manage']);
    await list(buyer).expect(200);
  });

  it('never shows another store its products or suppliers', async () => {
    await shop();
    const other = await createStore();
    const res = await list(other).expect(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.summary.products).toBe(0);
  });
});
