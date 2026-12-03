/* eslint-disable @typescript-eslint/no-unsafe-call -- supertest answers `any` bodies; the specs read them as JSON */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

// V3-13 (design 70): "Tampilkan di Etalase" per product and for several at once.
describe('storefront (V3-13)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(() => app.close());

  async function shop() {
    const s = await createStore();
    const create = (body: object) =>
      http()
        .post('/catalog/products')
        .set('Authorization', s.auth)
        .send({
          name: `P ${randomUUID().slice(0, 6)}`,
          sellingPrice: 10_000,
          ...body,
        });
    const patch = (id: string, body: object) =>
      http()
        .patch(`/catalog/products/${id}`)
        .set('Authorization', s.auth)
        .send(body);
    const batch = (auth: string, body: object) =>
      http().put('/storefront/products').set('Authorization', auth).send(body);
    const ready = async () =>
      (
        await http()
          .get('/catalog/products?storefront=ready&perPage=100')
          .set('Authorization', s.auth)
          .expect(200)
      ).body.data.map((p: { name: string }) => p.name) as string[];
    return { ...s, create, patch, batch, ready };
  }

  it('starts off, refuses a product that cannot be shown, and lists only ready products', async () => {
    const s = await shop();
    const plain = (await s.create({ name: 'Teh es' }).expect(201)).body;
    expect(plain.storefront).toBe(false);
    const mi = (
      await s.create({ name: 'Mi goreng', storefront: true }).expect(201)
    ).body;
    expect(mi.storefront).toBe(true);

    const gula = await s
      .create({ name: 'Gula', type: 'ingredient', storefront: true })
      .expect(422);
    expect(gula.body).toMatchObject({ code: 'STOREFRONT_NOT_ALLOWED' });
    expect(gula.body.errors.storefront).toMatch(/Bahan baku/);
    const off = await s
      .create({ name: 'Kopi', isActive: false, storefront: true })
      .expect(422);
    expect(off.body.errors.storefront).toMatch(/tidak aktif/);

    expect(await s.ready()).toEqual(['Mi goreng']);
    // Switching the product off keeps the choice but takes it off the list; on again, it is back.
    await s.patch(mi.id, { isActive: false }).expect(200);
    expect(await s.ready()).toEqual([]);
    const refused = await s
      .patch(plain.id, { isActive: false, storefront: true })
      .expect(422);
    expect(refused.body.code).toBe('STOREFRONT_NOT_ALLOWED');
    await s.patch(mi.id, { isActive: true }).expect(200);
    expect(await s.ready()).toEqual(['Mi goreng']);
    await s.patch(plain.id, { storefront: true }).expect(200);
    expect((await s.ready()).sort()).toEqual(['Mi goreng', 'Teh es']);
  });

  it("shows several at once, says why some could not, and never touches another store's products", async () => {
    const s = await shop();
    const a = (await s.create({ name: 'A' }).expect(201)).body.id as string;
    const b = (await s.create({ name: 'B' }).expect(201)).body.id as string;
    const c = (await s.create({ name: 'C', isActive: false }).expect(201)).body
      .id as string;
    const other = await shop();
    const theirs = (await other.create({ name: 'Milik B' }).expect(201)).body
      .id as string;

    const shown = (
      await s
        .batch(s.auth, { productIds: [a, b, c, theirs], show: true })
        .expect(200)
    ).body;
    expect(shown).toEqual({
      show: true,
      changed: 2,
      already: 0,
      refused: { inactive: 1, ingredient: 0, no_price: 0 },
      missing: 1,
    });
    // g70-12: showing a product that is already ready changes nothing and says so.
    const again = (
      await s.batch(s.auth, { productIds: [a], show: true }).expect(200)
    ).body;
    expect(again).toMatchObject({ changed: 0, already: 1 });
    expect((await s.ready()).sort()).toEqual(['A', 'B']);
    expect(await other.ready()).toEqual([]);

    const hidden = (
      await s.batch(s.auth, { productIds: [a, c], show: false }).expect(200)
    ).body;
    // C was never shown: hiding it is no change.
    expect(hidden).toMatchObject({ changed: 1, already: 1, missing: 0 });
    expect(await s.ready()).toEqual(['B']);

    // Store B acting on store A's ids changes nothing.
    const cross = (
      await other
        .batch(other.auth, { productIds: [b], show: false })
        .expect(200)
    ).body;
    expect(cross).toMatchObject({ changed: 0, missing: 1 });
    expect(await s.ready()).toEqual(['B']);

    await s.batch(s.auth, { productIds: [], show: true }).expect(422);
    await s.batch(s.auth, { productIds: ['x'], show: true }).expect(422);
    await s.batch(s.auth, { productIds: [a] }).expect(422);
    const cashier = await createCashier(app, s);
    await s.batch(cashier.auth, { productIds: [a], show: true }).expect(403);
  });
});
