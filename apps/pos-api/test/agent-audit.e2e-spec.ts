import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { allowAgent } from './support/agent-access';

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b50000000049454e44ae426082',
  'hex',
);

type Row = {
  event: string;
  group: string | null;
  actor: { kind: string };
  target: { type: string; id: string | null; label: string | null } | null;
  details: Record<string, unknown>;
};

// UMK-2171 (design 64): what UMKMall's agent did shows in Log aktivitas ("Asisten UMKMall", group `agent`), and the
// owner's switch is logged as an access change.
describe('agent actions and the agent switch in the audit log (design 64)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const agentAuth = async (userId: string) => {
    await allowAgent(userId);
    const r = await http()
      .post('/auth/dev/agent-session')
      .send({ userId, scopes: ['pos.read', 'pos.write'] })
      .expect(200);
    return `Bearer ${r.body.sessionToken as string}`;
  };
  const log = async (auth: string, query = '') =>
    (
      await http()
        .get(`/audit-log?days=1${query}`)
        .set('Authorization', auth)
        .expect(200)
    ).body.data as Row[];

  it('a product, a sale, goods received and a kasbon instalment by the agent are logged once each; the owner’s own are not', async () => {
    const s = await createStore();
    const agent = await agentAuth(s.userId);
    const cat = await http()
      .post('/catalog/categories')
      .set('Authorization', s.auth)
      .send({ name: 'Minuman' })
      .expect(201);
    const product = await http()
      .post('/catalog/products')
      .set('Authorization', agent)
      .send({
        categoryId: cat.body.id,
        name: 'Teh botol',
        costPrice: 3000,
        sellingPrice: 5000,
      })
      .expect(201);
    // The owner's own product writes no agent row.
    await http()
      .post('/catalog/products')
      .set('Authorization', s.auth)
      .send({
        categoryId: cat.body.id,
        name: 'Kopi',
        costPrice: 3000,
        sellingPrice: 6000,
      })
      .expect(201);
    const sup = await http()
      .post('/suppliers')
      .set('Authorization', s.auth)
      .send({ name: 'Grosir Makmur' })
      .expect(201);
    const key = randomUUID();
    const stockIn = (auth: string) =>
      http()
        .post('/purchasing/orders/stock-in')
        .set('Authorization', auth)
        .set('Idempotency-Key', key)
        .send({
          supplierId: sup.body.id,
          lines: [{ productId: product.body.id, qty: 20, unitCost: 3000 }],
        })
        .expect(201);
    await stockIn(agent);
    await stockIn(agent); // a replay receives nothing and logs nothing
    await http()
      .post('/shifts/open')
      .set('Authorization', s.auth)
      .send({ openingCash: 0 })
      .expect(201);
    const kasbon = await http()
      .post('/payment-methods')
      .set('Authorization', s.auth)
      .send({ name: 'Kasbon', kind: 'credit' })
      .expect(201);
    const member = await http()
      .post('/members')
      .set('Authorization', s.auth)
      .send({ name: 'Bu Rina' })
      .expect(201);
    const sale = await http()
      .post('/sales')
      .set('Authorization', agent)
      .set('Idempotency-Key', randomUUID())
      .send({
        lines: [{ productId: product.body.id, qty: 2 }],
        paymentMethodId: kasbon.body.id,
        memberId: member.body.id,
        paid: 0,
      })
      .expect(201);
    const receivables = await http()
      .get(`/receivables?memberId=${member.body.id}`)
      .set('Authorization', s.auth)
      .expect(200);
    const rid = (receivables.body.data as { id: string }[])[0].id;
    await http()
      .post(`/receivables/${rid}/payments`)
      .set('Authorization', agent)
      .set('Idempotency-Key', randomUUID())
      .send({ amount: 4000 })
      .expect(201);

    const rows = await log(s.auth, '&group=agent');
    expect(rows.map((r) => r.event).sort()).toEqual([
      'agent_product_create',
      'agent_receivable_payment',
      'agent_sale',
      'agent_stock_in',
    ]);
    expect(rows.every((r) => r.actor.kind === 'agent')).toBe(true);
    expect(rows.every((r) => r.group === 'agent')).toBe(true);
    const bySale = rows.find((r) => r.event === 'agent_sale')!;
    expect(bySale.target).toMatchObject({
      type: 'sale',
      id: sale.body.id,
      label: `#${sale.body.number}`,
    });
    expect(bySale.details).toMatchObject({ total: 10_000 });
    expect(
      rows.find((r) => r.event === 'agent_product_create')!.target,
    ).toMatchObject({ id: product.body.id, label: 'Teh botol' });
    expect(
      rows.find((r) => r.event === 'agent_receivable_payment')!.details,
    ).toMatchObject({ amount: 4000 });
  });

  it('turning the agent off and on is logged as access; a revoked agent is refused', async () => {
    const s = await createStore();
    const agent = await agentAuth(s.userId);
    await http()
      .post('/agent/access/revoke')
      .set('Authorization', s.auth)
      .expect(200);
    await http()
      .get('/catalog/categories')
      .set('Authorization', agent)
      .expect(401);
    await http()
      .post('/agent/access/enable')
      .set('Authorization', s.auth)
      .expect(200);
    const rows = await log(s.auth, '&group=access');
    expect(
      rows
        .filter((r) => r.event.startsWith('agent_access'))
        .map((r) => r.event),
    ).toEqual(['agent_access_on', 'agent_access_off']);
  });

  it('every write the Asisten screen lists is logged under the agent, without a customer name (g67-02)', async () => {
    const s = await createStore();
    const agent = await agentAuth(s.userId);
    const post = (auth: string, path: string, body: object) =>
      http().post(path).set('Authorization', auth).send(body);
    const cat = await post(agent, '/catalog/categories', {
      name: 'Camilan',
    }).expect(201);
    const product = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Keripik',
      costPrice: 3000,
      sellingPrice: 5000,
    }).expect(201);
    await http()
      .post(`/catalog/products/${product.body.id as string}/images`)
      .set('Authorization', agent)
      .attach('file', PNG, 'foto.png')
      .expect(201);
    await post(agent, '/members', {
      name: 'Bu Sari',
      phone: '081399900011',
    }).expect(201);
    await post(agent, '/suppliers', { name: 'Grosir Jaya' }).expect(201);
    await post(agent, '/vouchers/agent', {
      name: 'Promo agen',
      code: 'AGEN10',
      type: 'percentage',
      nominal: 10,
      kuota: 50,
      startDate: '2099-01-01',
      expired: '2099-01-31',
    }).expect(201);
    await post(agent, '/shifts/open', { openingCash: 0 }).expect(201);
    // The owner's own category writes no agent row.
    await post(s.auth, '/catalog/categories', { name: 'Minuman' }).expect(201);

    const rows = await log(s.auth, '&group=agent');
    expect(rows.map((r) => r.event).sort()).toEqual(
      [
        'agent_category_create',
        'agent_member_create',
        'agent_photo_add',
        'agent_supplier_create',
        'agent_voucher_create',
        'shift_open',
      ].sort(),
    );
    expect(rows.every((r) => r.actor.kind === 'agent')).toBe(true);
    const member = rows.find((r) => r.event === 'agent_member_create');
    expect(member?.target?.label ?? null).toBeNull();
    expect(JSON.stringify(member)).not.toMatch(/Sari|0813/);
  });
});
