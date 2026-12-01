import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

describe('offline snapshot of customers for the till', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });
  const post = (auth: string, url: string, body: object) =>
    http().post(url).set('Authorization', auth).send(body);
  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);

  it('lists customers with a limit or a balance and the newest 40, amounts only, paged', async () => {
    const s = await createStore();
    const limited = await post(s.auth, '/members', {
      name: 'Bu Batas',
      creditLimit: 30_000,
    }).expect(201);
    // 45 plain customers: only the newest 40 are kept besides the limited one.
    const plain: string[] = [];
    for (let i = 0; i < 45; i++) {
      const m = await post(s.auth, '/members', { name: `Biasa ${i}` }).expect(
        201,
      );
      plain.push(m.body.id as string);
    }
    const first = await get(s.auth, '/members/offline-snapshot').expect(200);
    const all = first.body.data as {
      id: string;
      name: string;
      owed: number;
      creditLimit: number | null;
      defaultDueDays: number;
    }[];
    expect(first.body.next).toBeNull();
    expect(all).toHaveLength(41);
    const row = all.find((r) => r.id === limited.body.id);
    expect(row).toMatchObject({
      name: 'Bu Batas',
      owed: 0,
      creditLimit: 30_000,
    });
    // The five oldest plain customers are left out.
    const kept = new Set(all.map((r) => r.id));
    expect(plain.slice(0, 4).some((id) => kept.has(id))).toBe(false);
    expect(plain.slice(-40).every((id) => kept.has(id))).toBe(true);
    // Amounts only: no phone, address or note.
    expect(Object.keys(all[0]).sort()).toEqual(
      [
        'code',
        'creditLimit',
        'defaultDueDays',
        'id',
        'name',
        'overdueDays',
        'owed',
      ].sort(),
    );
  });

  it('shows the open balance of a customer who owes', async () => {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', { name: 'M' }).expect(
      201,
    );
    const p = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Kopi',
      costPrice: 1000,
      sellingPrice: 5000,
    }).expect(201);
    await post(s.auth, '/stock/opening', { productId: p.body.id, qty: 10 });
    await post(s.auth, '/shifts/open', { openingCash: 100_000 }).expect(201);
    const kasbon = await post(s.auth, '/payment-methods', {
      name: 'Kasbon',
      kind: 'credit',
    }).expect(201);
    const m = await post(s.auth, '/members', { name: 'Pak Utang' }).expect(201);
    await http()
      .post('/sales')
      .set('Authorization', s.auth)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        lines: [{ productId: p.body.id, qty: 2 }],
        memberId: m.body.id,
        paymentMethodId: kasbon.body.id,
        paid: 0,
      })
      .expect(201);
    // Make Pak Utang old news: 45 newer customers push him out of the newest 40; the balance keeps him in.
    for (let i = 0; i < 45; i++)
      await post(s.auth, '/members', { name: `Baru ${i}` }).expect(201);
    const r = await get(s.auth, '/members/offline-snapshot').expect(200);
    const row = (r.body.data as { id: string; owed: number }[]).find(
      (x) => x.id === m.body.id,
    );
    expect(row?.owed).toBe(10_000);
  });

  it('pages by id with a cursor', async () => {
    const s = await createStore();
    for (let i = 0; i < 3; i++)
      await post(s.auth, '/members', {
        name: `L${i}`,
        creditLimit: 1000,
      }).expect(201);
    const r1 = await get(s.auth, '/members/offline-snapshot').expect(200);
    expect(r1.body.data).toHaveLength(3);
    await get(s.auth, '/members/offline-snapshot?after=not-an-id').expect(422);
    const last = r1.body.data[0].id as string;
    const r2 = await get(
      s.auth,
      `/members/offline-snapshot?after=${last}`,
    ).expect(200);
    expect(r2.body.data).toHaveLength(2);
  });

  it('is open to a cashier, shut to staff without sales.create, and never crosses stores', async () => {
    const a = await createStore();
    const b = await createStore();
    await post(a.auth, '/members', {
      name: 'Hanya A',
      creditLimit: 5000,
    }).expect(201);
    const cashier = await createCashier(app, a, ['sales.create']);
    const asCashier = await get(
      cashier.auth,
      '/members/offline-snapshot',
    ).expect(200);
    expect(asCashier.body.data).toHaveLength(1);
    const noRight = await createCashier(app, a, ['expenses.manage']);
    await get(noRight.auth, '/members/offline-snapshot').expect(403);
    const other = await get(b.auth, '/members/offline-snapshot').expect(200);
    expect(other.body.data).toEqual([]);
  });
});
