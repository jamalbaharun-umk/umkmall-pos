import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';

type Store = Awaited<ReturnType<typeof createStore>>;

// UMK-2162 (design 66): a recipe with "Potong bahan saat terjual" on draws its ingredients FIFO when the product
// is sold, refuses a sale whose stocked ingredients run short, sells past ingredients whose stock was never filled,
// and gives the ingredients back on a void.
describe('recipe ingredients deducted on sale (UMK-2162)', () => {
  let app: INestApplication;
  let a: Store;
  let b: Store;
  const http = () => request(app.getHttpServer());
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });

  beforeAll(async () => {
    app = await createApp();
    a = await createStore();
    b = await createStore();
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  const post = (s: Store, path: string, body: object) =>
    http().post(path).set('Authorization', s.auth).send(body);

  const categories = new Map<string, string>();
  async function product(
    s: Store,
    name: string,
    extra: Record<string, unknown> = {},
  ) {
    let categoryId = categories.get(s.tenantId);
    if (!categoryId) {
      const cat = await post(s, '/catalog/categories', {
        name: 'Dapur',
      }).expect(201);
      categoryId = cat.body.id as string;
      categories.set(s.tenantId, categoryId);
    }
    const res = await post(s, '/catalog/products', {
      categoryId,
      name,
      sellingPrice: 15_000,
      ...extra,
    }).expect(201);
    return res.body.id as string;
  }
  const ingredient = (s: Store, name: string, unit: string, costPrice = 0) =>
    product(s, name, {
      type: 'ingredient',
      unit,
      sellingPrice: 100,
      costPrice,
    });
  const opening = (
    s: Store,
    productId: string,
    qty: number,
    unitCost: number,
  ) => post(s, '/stock/opening', { productId, qty, unitCost }).expect(201);
  /** A purchase received at once: a second batch after the opening one. */
  async function buy(
    s: Store,
    productId: string,
    qty: number,
    unitCost: number,
  ) {
    const sup = await post(s, '/suppliers', { name: 'Pasar' }).expect(201);
    const po = await post(s, '/purchasing/orders', {
      supplierId: sup.body.id,
      lines: [{ productId, qty, unitCost }],
    }).expect(201);
    await post(s, `/purchasing/orders/${po.body.id}/approve`, {}).expect(200);
  }
  const toggle = (s: Store, recipeId: string, enabled: boolean) =>
    http()
      .put(`/recipes/${recipeId}/deduct-on-sale`)
      .set('Authorization', s.auth)
      .send({ enabled });
  const sell = (s: Store, productId: string, qty: number) =>
    http()
      .post('/sales')
      .set('Authorization', s.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ productId, qty }], paid: 1_000_000 });
  const onHand = async (s: Store, productId: string) =>
    (
      await http()
        .get(`/stock/products/${productId}`)
        .set('Authorization', s.auth)
        .expect(200)
    ).body.onHand as number;
  const tile = async (s: Store, productId: string) => {
    const res = await http()
      .get('/catalog/products?perPage=100&use=sale')
      .set('Authorization', s.auth)
      .expect(200);
    return (res.body.data as Record<string, unknown>[]).find(
      (p) => p.id === productId,
    )!;
  };

  // Nasi telur: 2 portions take 3 eggs and 400 g rice. Telur comes in two batches (Rp2.000, then Rp2.500).
  let telur: string;
  let beras: string;
  let kecap: string;
  let nasi: string;
  let recipeId: string;

  beforeAll(async () => {
    telur = await ingredient(a, 'Telur', 'PCS');
    beras = await ingredient(a, 'Beras', 'GRAM');
    kecap = await ingredient(a, 'Kecap', 'ML', 50);
    nasi = await product(a, 'Nasi telur');
    const res = await post(a, '/recipes', {
      productId: nasi,
      yieldQty: 2,
      lines: [
        { ingredientId: telur, quantity: 3 },
        { ingredientId: beras, quantity: 400 },
      ],
    }).expect(201);
    recipeId = res.body.id;
  });

  it('is off by default, and on only when every ingredient has stock', async () => {
    const read = await http()
      .get(`/recipes/${recipeId}`)
      .set('Authorization', a.auth)
      .expect(200);
    expect(read.body.deductOnSale).toBe(false);

    const refused = await toggle(a, recipeId, true).expect(422);
    expect(refused.body.code).toBe('INGREDIENT_STOCK_MISSING');
    expect(refused.body.message).toContain('Isi stok bahan dulu');
    expect(refused.body.missing).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: telur }),
        expect.objectContaining({ id: beras }),
      ]),
    );

    await opening(a, telur, 2, 2_000);
    await opening(a, beras, 1_000, 10);
    await buy(a, telur, 4, 2_500);
    const on = await toggle(a, recipeId, true).expect(200);
    expect(on.body.deductOnSale).toBe(true);
    // The recipe shows each ingredient's stock in its own unit, and a price per pack (final persona round).
    await http()
      .patch(`/catalog/products/${telur}`)
      .set('Authorization', a.auth)
      .send({ units: [{ name: 'Rak', unitQty: 30, price: 80_000 }] })
      .expect(200);
    const lines = (
      await http()
        .get(`/recipes/${recipeId}`)
        .set('Authorization', a.auth)
        .expect(200)
    ).body.lines as {
      ingredientId: string;
      stock: number | null;
      pack: { name: string; qty: number; amount: number } | null;
    }[];
    expect(lines.map((l) => [l.ingredientId, l.stock])).toEqual([
      [telur, 6],
      [beras, 1_000],
    ]);
    // Telur last bought at Rp2.500 each: a rak of 30 is Rp75.000. Beras has no pack unit.
    expect(lines[0].pack).toEqual({ name: 'Rak', qty: 30, amount: 75_000 });
    expect(lines[1].pack).toBeNull();
  });

  it('refuses a product that still holds stock of its own', async () => {
    const empty = await product(a, 'Es batu');
    const r = await post(a, '/recipes', {
      productId: empty,
      yieldQty: 1,
      lines: [{ ingredientId: beras, quantity: 1 }],
    }).expect(201);
    await opening(a, empty, 3, 1_000);
    const own = await toggle(a, r.body.id, true).expect(422);
    expect(own.body.code).toBe('PRODUCT_HAS_STOCK');
    expect(own.body.onHand).toBe(3);
  });

  it('shows the till how many portions the stock makes', async () => {
    // 6 eggs ÷ 1.5 = 4 portions; 1.000 g ÷ 200 = 5: eggs decide.
    expect(await tile(a, nasi)).toMatchObject({
      deductsIngredients: true,
      madeInProduction: false,
      makeable: 4,
    });
  });

  it('draws the ingredients FIFO on a sale, rounded up per line, at their batch cost', async () => {
    // 3 portions: 4.5 eggs → 5 (2 at Rp2.000 + 3 at Rp2.500), 600 g rice at Rp10.
    const sale = await sell(a, nasi, 3).expect(201);
    expect(await onHand(a, telur)).toBe(1);
    expect(await onHand(a, beras)).toBe(400);
    const [line] = await admin<{ cost_total: number }[]>`
      select cost_total from pos.sale_lines where sale_id = ${sale.body.id}`;
    expect(Number(line.cost_total)).toBe(2 * 2_000 + 3 * 2_500 + 600 * 10);
    expect(await tile(a, nasi)).toMatchObject({ makeable: 0 });
  });

  it('refuses a sale an ingredient cannot cover, naming the ingredient and its unit, and changes nothing', async () => {
    const before = await admin`
      select count(*)::int as n from pos.stock_movements where tenant_id = ${a.tenantId}`;
    const res = await sell(a, nasi, 2).expect(422);
    expect(res.body).toMatchObject({
      code: 'INGREDIENT_SHORT',
      ingredient: 'Telur',
      unit: 'pcs',
      available: 1,
      needed: 3,
    });
    expect(res.body.errors['lines.0.qty']).toBe(
      'Telur tinggal 1 pcs, penjualan ini butuh 3 pcs',
    );
    const after = await admin`
      select count(*)::int as n from pos.stock_movements where tenant_id = ${a.tenantId}`;
    expect(after[0].n).toBe(before[0].n);
  });

  it('gives the ingredients back on a void', async () => {
    await buy(a, telur, 5, 2_000);
    await http()
      .put('/void-pin')
      .set('Authorization', a.freshAuth)
      .send({ pin: '135790' })
      .expect(200);
    const sale = await sell(a, nasi, 2).expect(201);
    expect(await onHand(a, telur)).toBe(3);
    expect(await onHand(a, beras)).toBe(0);
    await http()
      .post(`/sales/${sale.body.id}/void`)
      .set('Authorization', a.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        reasonCode: 'wrong_item_or_qty',
        approverId: a.userId,
        pin: '135790',
      })
      .expect(201);
    expect(await onHand(a, telur)).toBe(6);
    expect(await onHand(a, beras)).toBe(400);
  });

  it('sells past an ingredient whose stock was never filled, costing it at its known price', async () => {
    await http()
      .patch(`/recipes/${recipeId}`)
      .set('Authorization', a.auth)
      .send({
        lines: [
          { ingredientId: telur, quantity: 3 },
          { ingredientId: beras, quantity: 400 },
          { ingredientId: kecap, quantity: 30 },
        ],
      })
      .expect(200);
    // 1 portion: 1.5 eggs → 2 (FIFO: the last Rp2.500 egg, then one at Rp2.000), 200 g at Rp10, 15 ml kecap
    // not drawn, costed at Rp50.
    const sale = await sell(a, nasi, 1).expect(201);
    expect(await onHand(a, kecap)).toBe(0);
    const [line] = await admin<{ cost_total: number }[]>`
      select cost_total from pos.sale_lines where sale_id = ${sale.body.id}`;
    expect(Number(line.cost_total)).toBe(2_500 + 2_000 + 200 * 10 + 15 * 50);
  });

  it('answers null portions when no ingredient has ever had stock', async () => {
    const gula = await ingredient(a, 'Gula aren', 'GRAM');
    const es = await product(a, 'Es gula aren');
    const r = await post(a, '/recipes', {
      productId: es,
      yieldQty: 1,
      lines: [{ ingredientId: gula, quantity: 20 }],
    }).expect(201);
    await admin`update pos.recipes set deduct_on_sale = true where id = ${r.body.id}`;
    expect(await tile(a, es)).toMatchObject({
      deductsIngredients: true,
      makeable: null,
    });
    await sell(a, es, 2).expect(201);
  });

  it('keeps production off a recipe that deducts on sale', async () => {
    const res = await http()
      .post('/production-runs')
      .set('Authorization', a.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ recipeId, batches: 1, actualYield: 2 })
      .expect(422);
    expect(res.body.code).toBe('RECIPE_DEDUCTS_ON_SALE');
  });

  it('refuses stock in for the product itself while it deducts on sale', async () => {
    const opened = await post(a, '/stock/opening', {
      productId: nasi,
      qty: 5,
      unitCost: 1_000,
    }).expect(422);
    expect(opened.body.code).toBe('PRODUCT_DEDUCTS_INGREDIENTS');
    expect(opened.body.errors.productId).toContain('dijual dari bahannya');
    const sup = await post(a, '/suppliers', { name: 'Toko nasi' }).expect(201);
    const po = await post(a, '/purchasing/orders', {
      supplierId: sup.body.id,
      lines: [{ productId: nasi, qty: 5, unitCost: 1_000 }],
    }).expect(201);
    const approved = await post(
      a,
      `/purchasing/orders/${po.body.id}/approve`,
      {},
    ).expect(422);
    expect(approved.body.code).toBe('PRODUCT_DEDUCTS_INGREDIENTS');
    expect(await onHand(a, nasi)).toBe(0);
  });

  it('is turned off again, and the product sells from its own stock', async () => {
    const off = await toggle(a, recipeId, false).expect(200);
    expect(off.body.deductOnSale).toBe(false);
    // a7-02: made ahead in Produksi now, so the till sends an empty one to Produksi.
    expect(await tile(a, nasi)).toMatchObject({
      deductsIngredients: false,
      madeInProduction: true,
    });
    const eggs = await onHand(a, telur);
    await sell(a, nasi, 1).expect(422);
    expect(await onHand(a, telur)).toBe(eggs);
  });

  it("answers 404 to another store's recipe", async () => {
    await toggle(b, recipeId, true).expect(404);
    await toggle(b, recipeId, false).expect(404);
  });

  it('refuses a body that is not a yes or no', async () => {
    const res = await toggle(a, recipeId, 'ya' as unknown as boolean).expect(
      422,
    );
    expect(res.body.errors.enabled).toBe('Pilih nyala atau mati');
  });
});
