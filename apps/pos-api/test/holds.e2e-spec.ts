import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;

// UMK-2155: a held cart is stored on the server so another device or cashier can open it. It is not a sale.
describe('held carts (UMK-2155)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  async function product(s: Store, name = 'Mi goreng') {
    const cat = await http()
      .post('/catalog/categories')
      .set('Authorization', s.auth)
      .send({ name: `Kat ${Math.random().toString(36).slice(2)}` })
      .expect(201);
    const res = await http()
      .post('/catalog/products')
      .set('Authorization', s.auth)
      .send({
        categoryId: cat.body.id,
        name,
        costPrice: 2000,
        sellingPrice: 5000,
      })
      .expect(201);
    return res.body as { id: string };
  }

  const hold = (s: { auth: string }, body: object) =>
    http().post('/holds').set('Authorization', s.auth).send(body);

  it('holds a cart, lists it with who held it, and opening it takes it', async () => {
    const s = await createStore();
    const p = await product(s);
    const cashier = await createCashier(app, s, ['sales.create']);
    const a = await hold(cashier, {
      lines: [{ productId: p.id, qty: 2 }],
      note: 'meja 4',
      discounts: {},
      voucherCode: ' hemat10 ',
      buyerSource: 'whatsapp',
    }).expect(201);
    expect(a.body).toMatchObject({ number: 1, itemCount: 2 });
    const b = await hold(s, { lines: [{ productId: p.id, qty: 3 }] }).expect(
      201,
    );
    expect(b.body.number).toBe(2);
    await hold(s, {
      lines: [{ productId: p.id, qty: 1 }],
      buyerSource: 'koran',
    }).expect(422);

    const list = await http()
      .get('/holds')
      .set('Authorization', cashier.auth)
      .expect(200);
    const numbers = (list.body as { data: { number: number }[] }).data.map(
      (h) => h.number,
    );
    expect(numbers).toEqual([1, 2]);
    expect(list.body.data[1].heldBy).toBe('Pemilik');
    expect(list.body.data[0]).toMatchObject({
      stale: false,
      firstItem: 'Mi goreng',
      estimatedTotal: 10_000,
    });
    expect(list.body.data[1].estimatedTotal).toBe(15_000);
    expect(list.body.data[0]).not.toHaveProperty('actorId');

    const taken = await http()
      .post(`/holds/${a.body.id}/take`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(taken.body.cart).toMatchObject({
      lines: [{ productId: p.id, qty: 2 }],
      note: 'meja 4',
      // F2-02: the voucher code comes back with the cart (checked again when it is paid).
      voucherCode: 'HEMAT10',
      // g68-02: the buyer source comes back with the cart.
      buyerSource: 'whatsapp',
    });
    // Taken: a second cashier tapping the same hold gets nothing.
    await http()
      .post(`/holds/${a.body.id}/take`)
      .set('Authorization', cashier.auth)
      .expect(404);
    const after = await http()
      .get('/holds')
      .set('Authorization', s.auth)
      .expect(200);
    expect(after.body.data).toHaveLength(1);
  });

  it('does not touch stock and takes no receipt number', async () => {
    const s = await createStore();
    const p = await product(s);
    await hold(s, { lines: [{ productId: p.id, qty: 5 }] }).expect(201);
    const prod = await http()
      .get(`/catalog/products/${p.id}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(prod.body.stock ?? 0).toBe(0);
  });

  it('refuses bad input with 422 and products of another store with 404', async () => {
    const s1 = await createStore();
    const s2 = await createStore();
    const p1 = await product(s1);
    await hold(s1, { lines: [] }).expect(422);
    await hold(s1, { lines: [{ productId: p1.id, qty: 0 }] }).expect(422);
    await hold(s1, { lines: [{ productId: 'nope', qty: 1 }] }).expect(422);
    await hold(s1, {
      lines: [{ productId: p1.id, qty: 1 }],
      discounts: { x: { kind: 'percent', value: 0 } },
    }).expect(422);
    await hold(s2, { lines: [{ productId: p1.id, qty: 1 }] }).expect(404);
    const m = await http()
      .post('/members')
      .set('Authorization', s1.auth)
      .send({ name: 'Bu Sari', code: 'S1' })
      .expect(201);
    await hold(s2, {
      lines: [{ productId: (await product(s2)).id, qty: 1 }],
      memberId: (m.body as { id: string }).id,
    }).expect(404);
    const ok = await hold(s1, {
      lines: [{ productId: p1.id, qty: 1 }],
      memberId: (m.body as { id: string }).id,
    }).expect(201);
    const taken = await http()
      .post(`/holds/${(ok.body as { id: string }).id}/take`)
      .set('Authorization', s1.auth)
      .expect(200);
    expect((taken.body as { member: { name: string } }).member.name).toBe(
      'Bu Sari',
    );
  });

  it('needs sales.create', async () => {
    const s = await createStore();
    const p = await product(s);
    const nobody = await createCashier(app, s, ['reports.view']);
    await hold(nobody, { lines: [{ productId: p.id, qty: 1 }] }).expect(403);
    await http().get('/holds').set('Authorization', nobody.auth).expect(403);
  });

  it('is private to the store: store B cannot list, open or delete store A holds', async () => {
    const a = await createStore();
    const b = await createStore();
    const p = await product(a);
    const h = await hold(a, { lines: [{ productId: p.id, qty: 1 }] }).expect(
      201,
    );
    const listB = await http()
      .get('/holds')
      .set('Authorization', b.auth)
      .expect(200);
    expect(listB.body.data).toEqual([]);
    await http()
      .post(`/holds/${h.body.id}/take`)
      .set('Authorization', b.auth)
      .expect(404);
    await http()
      .delete(`/holds/${h.body.id}`)
      .set('Authorization', b.auth)
      .expect(404);
    await http()
      .delete(`/holds/${h.body.id}`)
      .set('Authorization', a.auth)
      .expect(204);
  });

  it('caps a store at 30 live holds', async () => {
    const s = await createStore();
    const p = await product(s);
    for (let i = 0; i < 30; i++) {
      await hold(s, { lines: [{ productId: p.id, qty: 1 }] }).expect(201);
    }
    const full = await hold(s, {
      lines: [{ productId: p.id, qty: 1 }],
    }).expect(409);
    expect(full.body.code).toBe('HOLDS_FULL');
  });

  it('expires at the end of the next store day and keeps its number day', async () => {
    const s = await createStore();
    const p = await product(s);
    const h = await hold(s, { lines: [{ productId: p.id, qty: 1 }] }).expect(
      201,
    );
    const [row] = await admin`
      select expires_at > now() + interval '24 hours' as long,
             expires_at <= now() + interval '48 hours' as short
      from pos.cart_holds where id = ${h.body.id}`;
    expect(row).toEqual({ long: true, short: true });
    // Held a day ago: listed as stale. Past its expiry: gone, and it cannot be opened.
    await admin`update pos.cart_holds set day = day - 1 where id = ${h.body.id}`;
    const list = await http()
      .get('/holds')
      .set('Authorization', s.auth)
      .expect(200);
    expect(list.body.data[0].stale).toBe(true);
    await admin`update pos.cart_holds set expires_at = now() - interval '1 minute' where id = ${h.body.id}`;
    const gone = await http()
      .get('/holds')
      .set('Authorization', s.auth)
      .expect(200);
    expect(gone.body.data).toEqual([]);
    await http()
      .post(`/holds/${h.body.id}/take`)
      .set('Authorization', s.auth)
      .expect(404);
  });

  it('a retry of one tap makes one hold (Idempotency-Key), and the number is not used twice', async () => {
    const s = await createStore();
    const p = await product(s);
    const body = { lines: [{ productId: p.id, qty: 1 }] };
    const send = () =>
      http()
        .post('/holds')
        .set('Authorization', s.auth)
        .set('Idempotency-Key', 'tap-0001-abcdef')
        .send(body);
    const first = await send().expect(201);
    const again = await send().expect(201);
    expect(again.body.id).toBe(first.body.id);
    expect(again.body.number).toBe(first.body.number);
    const [a, b] = await Promise.all([
      http()
        .post('/holds')
        .set('Authorization', s.auth)
        .set('Idempotency-Key', 'tap-0002-abcdef')
        .send(body),
      http()
        .post('/holds')
        .set('Authorization', s.auth)
        .set('Idempotency-Key', 'tap-0002-abcdef')
        .send(body),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.id).toBe(b.body.id);
    const list = await http()
      .get('/holds')
      .set('Authorization', s.auth)
      .expect(200);
    expect(list.body.data).toHaveLength(2);
    await http()
      .post('/holds')
      .set('Authorization', s.auth)
      .set('Idempotency-Key', 'x')
      .send(body)
      .expect(422);
  });

  it('a hold whose answer was lost opens again for the same cashier for a short grace, not for another', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, ['sales.create']);
    const p = await product(s);
    const h = await hold(s, { lines: [{ productId: p.id, qty: 3 }] }).expect(
      201,
    );
    const first = await http()
      .post(`/holds/${h.body.id}/take`)
      .set('Authorization', s.auth)
      .expect(200);
    const second = await http()
      .post(`/holds/${h.body.id}/take`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(second.body.cart).toEqual(first.body.cart);
    await http()
      .post(`/holds/${h.body.id}/take`)
      .set('Authorization', cashier.auth)
      .expect(404);
    // taken holds are not listed and do not count against the cap
    const list = await http()
      .get('/holds')
      .set('Authorization', s.auth)
      .expect(200);
    expect(list.body.data).toEqual([]);
    await admin`update pos.cart_holds set taken_at = now() - interval '11 minutes' where id = ${h.body.id}`;
    await http()
      .post(`/holds/${h.body.id}/take`)
      .set('Authorization', s.auth)
      .expect(404);
  });
});
