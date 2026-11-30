import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

// UMK-2153: a cashier adds a customer at the till. Name and phone only, the code is made by the server, nothing else
// about members opens up.
describe('quick customer at the till (UMK-2153)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('adds a customer with the next code and no typed code', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, [
      'sales.create',
      'members.add',
    ]);
    const a = await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Pak Joko', phone: '0812-5550-1234' })
      .expect(201);
    expect(a.body).toMatchObject({ name: 'Pak Joko', code: 'PLG001' });
    const b = await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Bu Sari' })
      .expect(201);
    expect(b.body.code).toBe('PLG002');
    // The cashier's picker finds both by name.
    const picked = await http()
      .get('/members/picker?q=Joko')
      .set('Authorization', cashier.auth)
      .expect(200);
    const names = (picked.body as { data: { name: string }[] }).data.map(
      (m) => m.name,
    );
    expect(names).toEqual(['Pak Joko']);
  });

  it('refuses a typed code or other fields (422)', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, [
      'sales.create',
      'members.add',
    ]);
    await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Pak Joko', code: 'X1' })
      .expect(422);
    await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: '  ' })
      .expect(422);
  });

  it('two requests racing with one new number make one customer, not two', async () => {
    const s = await createStore();
    const send = (name: string, phone: string) =>
      http()
        .post('/members')
        .set('Authorization', s.auth)
        .send({ name, phone });
    const spellings = [
      '0812-5557-0001',
      '+62 812 5557 0001',
      '081255570001',
      '62 812-5557-0001',
    ];
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        send(`Bu Ani ${i}`, spellings[i % spellings.length]),
      ),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((c) => c === 201)).toHaveLength(1);
    expect(statuses.filter((c) => c === 409)).toHaveLength(11);
  });

  it('names the customer who already has the phone (409 PHONE_DUPLICATE), in any spelling of the number', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, [
      'sales.create',
      'members.add',
    ]);
    await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Bu Sari', phone: '0812-5550-1234' })
      .expect(201);
    const dup = await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Pak Joko', phone: '0812 5550 1234' })
      .expect(409);
    expect(dup.body.code).toBe('PHONE_DUPLICATE');
    expect(dup.body.existing.name).toBe('Bu Sari');
    // The cashier confirms the person by name, phone and code (no points exist for members yet).
    expect(dup.body.existing.phone).toBe('0812-5550-1234');
    expect(dup.body.existing.code).toMatch(/^PLG\d{3,}$/);
    expect(dup.body.errors.phone).toContain('Bu Sari');
  });

  it('only adds: a cashier with members.add cannot list, read, change or delete customers', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, [
      'sales.create',
      'members.add',
    ]);
    const m = await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Pak Joko' })
      .expect(201);
    await http().get('/members').set('Authorization', cashier.auth).expect(403);
    await http()
      .get(`/members/${m.body.id}`)
      .set('Authorization', cashier.auth)
      .expect(403);
    await http()
      .patch(`/members/${m.body.id}`)
      .set('Authorization', cashier.auth)
      .send({ name: 'X' })
      .expect(403);
    await http()
      .delete(`/members/${m.body.id}`)
      .set('Authorization', cashier.auth)
      .expect(403);
  });

  it('a cashier without members.add gets 403', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, ['sales.create']);
    await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Pak Joko' })
      .expect(403);
  });

  it('cross-tenant: store B neither sees nor collides with store A customers', async () => {
    const a = await createStore();
    const b = await createStore();
    const ca = await createCashier(app, a, ['sales.create', 'members.add']);
    const cb = await createCashier(app, b, ['sales.create', 'members.add']);
    await http()
      .post('/members/quick')
      .set('Authorization', ca.auth)
      .send({ name: 'Pak Joko', phone: '0812-5550-1234' })
      .expect(201);
    // The same phone and the first code are free in store B, and A's customer is not in B's picker.
    const mine = await http()
      .post('/members/quick')
      .set('Authorization', cb.auth)
      .send({ name: 'Bu Rina', phone: '0812-5550-1234' })
      .expect(201);
    expect(mine.body.code).toBe('PLG001');
    const picked = await http()
      .get('/members/picker?q=Joko')
      .set('Authorization', cb.auth)
      .expect(200);
    expect(picked.body.data).toEqual([]);
  });

  it('two cashiers adding at once get two different codes', async () => {
    const s = await createStore();
    const c1 = await createCashier(app, s, ['sales.create', 'members.add']);
    const c2 = await createCashier(app, s, ['sales.create', 'members.add']);
    const [x, y] = await Promise.all([
      http()
        .post('/members/quick')
        .set('Authorization', c1.auth)
        .send({ name: 'A' }),
      http()
        .post('/members/quick')
        .set('Authorization', c2.auth)
        .send({ name: 'B' }),
    ]);
    expect([x.status, y.status]).toEqual([201, 201]);
    expect(new Set([x.body.code, y.body.code]).size).toBe(2);
  });

  it('a long manual code like PLG99999999999 does not break the next quick add', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, [
      'sales.create',
      'members.add',
    ]);
    await http()
      .post('/members')
      .set('Authorization', s.auth)
      .send({ name: 'Lama', code: 'PLG99999999999' })
      .expect(201);
    const added = await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Baru' })
      .expect(201);
    expect(added.body.code).toBe('PLG001');
  });

  it('treats +62, 62 and 0 as one phone number', async () => {
    const s = await createStore();
    const cashier = await createCashier(app, s, [
      'sales.create',
      'members.add',
    ]);
    await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Bu Sari', phone: '0812-5550-9999' })
      .expect(201);
    const dup = await http()
      .post('/members/quick')
      .set('Authorization', cashier.auth)
      .send({ name: 'Pak Joko', phone: '+62 812 5550 9999' })
      .expect(409);
    expect(dup.body.code).toBe('PHONE_DUPLICATE');
  });

  it('lets the owner add a customer without a code (the next PLG code) and keeps the code on an empty edit', async () => {
    const s = await createStore();
    const a = await http()
      .post('/members')
      .set('Authorization', s.auth)
      .send({ name: 'Bu Sari', code: '', phone: null })
      .expect(201);
    expect(a.body.code).toBe('PLG001');
    const b = await http()
      .post('/members')
      .set('Authorization', s.auth)
      .send({ name: 'Pak Joko' })
      .expect(201);
    expect(b.body.code).toBe('PLG002');
    const typed = await http()
      .post('/members')
      .set('Authorization', s.auth)
      .send({ name: 'Bu Ani', code: 'vip1' })
      .expect(201);
    expect(typed.body.code).toBe('VIP1');
    const edited = await http()
      .patch(`/members/${b.body.id}`)
      .set('Authorization', s.auth)
      .send({ name: 'Pak Joko B', code: null })
      .expect(200);
    expect(edited.body).toMatchObject({ name: 'Pak Joko B', code: 'PLG002' });
  });

  it('refuses a phone another customer has on the owner form too, but not the customer own number on edit', async () => {
    const s = await createStore();
    const a = await http()
      .post('/members')
      .set('Authorization', s.auth)
      .send({ name: 'Bu Sari', phone: '0812-5551-0000' })
      .expect(201);
    const dup = await http()
      .post('/members')
      .set('Authorization', s.auth)
      .send({ name: 'Pak Joko', phone: '+62 812 5551 0000' })
      .expect(409);
    expect((dup.body as { code: string }).code).toBe('PHONE_DUPLICATE');
    const b = await http()
      .post('/members')
      .set('Authorization', s.auth)
      .send({ name: 'Pak Joko', phone: '0812-5551-1111' })
      .expect(201);
    await http()
      .patch(`/members/${(b.body as { id: string }).id}`)
      .set('Authorization', s.auth)
      .send({ phone: '0812 5551 0000' })
      .expect(409);
    await http()
      .patch(`/members/${(a.body as { id: string }).id}`)
      .set('Authorization', s.auth)
      .send({ name: 'Bu Sari B', phone: '0812-5551-0000' })
      .expect(200);
  });
});
