import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = { auth: string; tenantId: string; userId: string };

// Feature 61 (UMK-2169, UMK-2164): "Simpan pembelian" writes, receives and pays a purchase at once, and a line can be
// bought per dus with the invoice's money kept exactly.
describe('purchases saved at once, per dus (feature 61)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);
  const post = (auth: string, url: string, body: object = {}) =>
    http().post(url).set('Authorization', auth).send(body);
  const received = (auth: string, body: object, key = randomUUID()) =>
    http()
      .post('/purchasing/orders/received')
      .set('Authorization', auth)
      .set('Idempotency-Key', key)
      .send(body);

  /** A stocked product sold per pcs and per "Dus" of `perDus` pcs; answers its id and the dus unit's id. */
  async function product(s: Store, perDus = 40) {
    const cat = await post(s.auth, '/catalog/categories', {
      name: `Kategori ${Math.random()}`,
    }).expect(201);
    const res = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: `Indomie ${Math.random()}`,
      costPrice: 2_500,
      sellingPrice: 3_500,
      units: [{ name: 'Dus', unitQty: perDus, price: 130_000 }],
    }).expect(201);
    const detail = await get(s.auth, `/catalog/products/${res.body.id}`).expect(
      200,
    );
    return {
      id: res.body.id as string,
      dusId: (detail.body.units as { id: string; name: string }[])[0].id,
    };
  }

  const supplier = async (s: Store) =>
    (
      await post(s.auth, '/suppliers', { name: 'Toko Grosir Makmur' }).expect(
        201,
      )
    ).body.id as string;

  const stockOf = async (s: Store, id: string) =>
    (await get(s.auth, `/stock/products/${id}`).expect(200)).body
      .onHand as number;

  it('per dus: 2 dus of 40 at Rp110.000 is 80 pcs, Rp2.750 each, Rp220.000 owed when paid later', async () => {
    const s = await createStore();
    const p = await product(s);
    const res = await received(s.auth, {
      supplierId: await supplier(s),
      lines: [
        { productId: p.id, unitId: p.dusId, unitCount: 2, unitPrice: 110_000 },
      ],
    }).expect(201);
    expect(res.body).toMatchObject({
      status: 'approved',
      total: 220_000,
      remaining: 220_000,
    });
    expect(res.body.lines[0]).toMatchObject({
      qty: 80,
      unitCost: 2_750,
      unitName: 'Dus',
      unitQty: 40,
      unitCount: 2,
      unitPrice: 110_000,
      lineTotal: 220_000,
    });
    expect(await stockOf(s, p.id)).toBe(80);
  });

  it('R9 a7-01: an ingredient counted in gram is bought per kg: 5 kg at Rp15.000 is 5.000 gram at Rp15', async () => {
    const s = await createStore();
    const flour = await post(s.auth, '/catalog/products', {
      name: `Tepung ${Math.random()}`,
      unit: 'gram',
      type: 'ingredient',
      sellingPrice: 15,
      costPrice: 15,
    }).expect(201);
    const sup = await supplier(s);
    const res = await received(s.auth, {
      supplierId: sup,
      lines: [
        {
          productId: flour.body.id,
          measure: 'kg',
          unitCount: 5,
          unitPrice: 15_000,
        },
      ],
    }).expect(201);
    expect(res.body.total).toBe(75_000);
    expect(res.body.lines[0]).toMatchObject({
      qty: 5_000,
      unitCost: 15,
      unitName: 'kg',
      unitQty: 1_000,
      unitCount: 5,
      unitPrice: 15_000,
      lineTotal: 75_000,
    });
    expect(await stockOf(s, flour.body.id)).toBe(5_000);

    // A product counted in pcs is never bought per kg, and a line names one unit only.
    const p = await product(s);
    const wrong = await received(s.auth, {
      supplierId: sup,
      lines: [
        { productId: p.id, measure: 'kg', unitCount: 1, unitPrice: 1_000 },
      ],
    }).expect(422);
    expect(JSON.stringify(wrong.body)).toContain('tidak bisa dibeli per kg');
    await received(s.auth, {
      supplierId: sup,
      lines: [
        {
          productId: p.id,
          unitId: p.dusId,
          measure: 'kg',
          unitCount: 1,
          unitPrice: 1_000,
        },
      ],
    }).expect(422);
  });

  it('a rounded cost per pcs never changes the invoice total', async () => {
    const s = await createStore();
    const p = await product(s, 3);
    const res = await received(s.auth, {
      supplierId: await supplier(s),
      lines: [
        { productId: p.id, unitId: p.dusId, unitCount: 1, unitPrice: 10_000 },
      ],
    }).expect(201);
    // 10.000 / 3 = 3.333,3: the batch costs 3.334 per pcs (rounded up), the purchase stays Rp10.000.
    expect(res.body.lines[0]).toMatchObject({ qty: 3, unitCost: 3_334 });
    expect(res.body.total).toBe(10_000);
  });

  it('paid from the drawer: lunas in the same step, the drawer pays, and a retry pays nothing twice', async () => {
    const s = await createStore();
    const p = await product(s);
    await post(s.auth, '/shifts/open', { openingCash: 500_000 }).expect(201);
    const body = {
      supplierId: await supplier(s),
      paymentMethod: 'Tunai',
      lines: [
        { productId: p.id, unitId: p.dusId, unitCount: 2, unitPrice: 110_000 },
      ],
      payment: { source: 'drawer' },
    };
    const key = randomUUID();
    const first = await received(s.auth, body, key).expect(201);
    expect(first.body).toMatchObject({ paid: 220_000, remaining: 0 });
    expect(first.body.payments).toHaveLength(1);
    const again = await received(s.auth, body, key).expect(201);
    expect(again.body.id).toBe(first.body.id);
    expect(again.body.payments).toHaveLength(1);
    expect(await stockOf(s, p.id)).toBe(80);
    const shift = await get(s.auth, '/shifts/current').expect(200);
    expect(shift.body.shift.expectedCash).toBe(280_000);
  });

  it('refuses the whole save, stock included, when the drawer cannot pay', async () => {
    const s = await createStore();
    // A store with staff: the owner's shift is not opened automatically.
    await createCashier(app, s);
    const p = await product(s);
    const res = await received(s.auth, {
      supplierId: await supplier(s),
      lines: [{ productId: p.id, qty: 5, unitCost: 2_000 }],
      payment: { source: 'drawer' },
    }).expect(422);
    expect(res.body.code).toBe('SHIFT_REQUIRED');
    expect(await stockOf(s, p.id)).toBe(0);
    const list = await get(s.auth, '/purchasing/orders').expect(200);
    expect(list.body.data).toHaveLength(0);
  });

  it('paid outside the drawer needs no shift', async () => {
    const s = await createStore();
    await createCashier(app, s);
    const p = await product(s);
    const res = await received(s.auth, {
      supplierId: await supplier(s),
      lines: [{ productId: p.id, qty: 5, unitCost: 2_000 }],
      payment: { source: 'outside' },
    }).expect(201);
    expect(res.body).toMatchObject({
      total: 10_000,
      paid: 10_000,
      remaining: 0,
    });
  });

  it('422 for a unit of another product, a line with both shapes, or one with neither', async () => {
    const s = await createStore();
    const a = await product(s);
    const b = await product(s);
    const supplierId = await supplier(s);
    const bad = async (line: object, path: string) => {
      const res = await received(s.auth, { supplierId, lines: [line] }).expect(
        422,
      );
      expect(JSON.stringify(res.body)).toContain(path);
    };
    await bad(
      { productId: a.id, unitId: b.dusId, unitCount: 1, unitPrice: 1_000 },
      'lines.0.unitId',
    );
    await bad(
      {
        productId: a.id,
        unitId: a.dusId,
        unitCount: 1,
        unitPrice: 1_000,
        qty: 2,
      },
      'qty',
    );
    await bad({ productId: a.id }, 'qty');
    expect(await stockOf(s, a.id)).toBe(0);
  });

  it('another store gets 422 for this store unit and supplier, and 404 on its purchase', async () => {
    const a = await createStore();
    const b = await createStore();
    const p = await product(a);
    const res = await received(a.auth, {
      supplierId: await supplier(a),
      lines: [
        { productId: p.id, unitId: p.dusId, unitCount: 1, unitPrice: 100_000 },
      ],
    }).expect(201);
    const theirs = await product(b);
    // B's product with A's unit: the unit lookup filters B's tenant.
    await received(b.auth, {
      supplierId: await supplier(b),
      lines: [
        {
          productId: theirs.id,
          unitId: p.dusId,
          unitCount: 1,
          unitPrice: 1_000,
        },
      ],
    }).expect(422);
    await get(b.auth, `/purchasing/orders/${res.body.id}`).expect(404);
  });

  it('a cashier without purchasing.manage cannot save a purchase', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s);
    await received(cashier.auth, {
      supplierId: randomUUID(),
      lines: [],
    }).expect(403);
  });
});
