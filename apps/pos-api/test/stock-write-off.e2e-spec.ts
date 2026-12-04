import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;

// a6-07 "Kurangi stok": units leave the shelf for a reason (rusak, hilang, kedaluwarsa, dipakai sendiri), FIFO, and
// their batch cost counts in "Susut stok" of the profit and loss report.
describe('stock write-off (a6-07)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const post = (
    auth: string,
    path: string,
    body: object,
    key: string = randomUUID(),
  ) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', key)
      .send(body);
  const get = (auth: string, path: string) =>
    http().get(path).set('Authorization', auth);

  async function product(s: Store, name: string, type?: string) {
    const cat = await post(s.auth, '/catalog/categories', {
      name: `Kat ${name}`,
    }).expect(201);
    const p = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name,
      costPrice: 1000,
      sellingPrice: 2000,
      ...(type ? { type } : {}),
    }).expect(201);
    return p.body.id as string;
  }
  const writeOff = (s: Store, id: string, body: object, key?: string) =>
    post(s.auth, `/stock/products/${id}/write-offs`, body, key);

  it('takes units out FIFO for a reason, shows it in the history and counts its cost in Susut stok', async () => {
    const s = await createStore();
    const id = await product(s, 'Roti');
    await post(s.auth, '/stock/opening', {
      productId: id,
      qty: 5,
      unitCost: 1_000,
    }).expect(201);
    const before = await get(s.auth, '/reports/profit-loss').expect(200);
    expect(before.body.current.shrinkage).toBe(0);

    const key = randomUUID();
    const res = await writeOff(
      s,
      id,
      { qty: 3, reason: 'expired', note: ' jamur ' },
      key,
    ).expect(201);
    expect(res.body).toMatchObject({
      qty: 3,
      reason: 'expired',
      reasonLabel: 'Kedaluwarsa',
      note: 'jamur',
      costTotal: 3_000,
      onHand: 2,
    });
    // A retry with the same key answers the first write-off and takes nothing more.
    const again = await writeOff(
      s,
      id,
      { qty: 3, reason: 'expired', note: ' jamur ' },
      key,
    ).expect(201);
    expect(again.body).toMatchObject({ id: res.body.id, onHand: 2 });
    await writeOff(s, id, { qty: 1, reason: 'lost' }, key).expect(422);

    const history = await get(s.auth, `/stock/products/${id}/movements`).expect(
      200,
    );
    expect(history.body.data[0]).toMatchObject({
      delta: -3,
      reason: 'write_off',
      detail: 'Kedaluwarsa: jamur',
    });
    const pl = await get(s.auth, '/reports/profit-loss').expect(200);
    expect(pl.body.current.shrinkage).toBe(3_000);
    expect(pl.body.current.netProfit).toBe(-3_000);
  });

  it('refuses more than the stock, a product without stock, a bad reason, and a missing key', async () => {
    const s = await createStore();
    const id = await product(s, 'Susu');
    await post(s.auth, '/stock/opening', { productId: id, qty: 2 }).expect(201);
    const tooMany = await writeOff(s, id, { qty: 3, reason: 'damaged' }).expect(
      422,
    );
    expect(tooMany.body.message).toContain('tidak cukup (sisa 2)');
    const service = await product(s, 'Jasa potong', 'service');
    await writeOff(s, service, { qty: 1, reason: 'damaged' }).expect(422);
    const bad = await writeOff(s, id, { qty: 1, reason: 'stolen' }).expect(422);
    expect(bad.body.errors.reason).toBe('Pilihan tidak valid');
    await http()
      .post(`/stock/products/${id}/write-offs`)
      .set('Authorization', s.auth)
      .send({ qty: 1, reason: 'damaged' })
      .expect(422);
    const left = await get(s.auth, `/stock/products/${id}`).expect(200);
    expect(left.body.onHand).toBe(2);
  });

  it('needs catalog.manage, and store B gets 404 on store A`s product', async () => {
    const a = await createStore();
    const b = await createStore();
    const id = await product(a, 'Teh');
    await post(a.auth, '/stock/opening', { productId: id, qty: 4 }).expect(201);
    const cashier = await createCashier(app, a);
    await post(cashier.auth, `/stock/products/${id}/write-offs`, {
      qty: 1,
      reason: 'own_use',
    }).expect(403);
    await writeOff(b, id, { qty: 1, reason: 'own_use' }).expect(404);
    await get(b.auth, `/stock/products/${id}/movements`).expect(404);
    const left = await get(a.auth, `/stock/products/${id}`).expect(200);
    expect(left.body.onHand).toBe(4);
  });
});
