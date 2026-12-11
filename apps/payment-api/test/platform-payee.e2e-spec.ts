import './support/fake-env';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PaymentSettings } from '../src/config';
import { ADMIN_DATABASE_URL } from './support/env';
import { createStore, Payment, Store } from './support/fixtures';

const GW = '/dev/fake-gateway';

/**
 * Payee `platform`: a store pays UMKMall (AI credits), on UMKMall's own gateway account. Through the real app
 * with the local fake gateway; the store here never onboarded at any gateway.
 */
describe('payee platform', () => {
  let app: INestApplication;
  let settings: PaymentSettings;
  let defaults: object;
  let sql: postgres.Sql;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    settings = app.get(PaymentSettings);
    defaults = { ...settings };
    sql = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });
  });
  afterEach(() => {
    Object.assign(settings, defaults);
  });
  afterAll(async () => {
    await app.close();
    await sql.end();
  });

  const notOnboarded = () => createStore(app, { merchant: false });
  const credit = (over: Record<string, unknown> = {}) => ({
    orderRef: `aicredit:${randomUUID()}`,
    attempt: 1,
    method: 'fake_qris',
    amount: 25_000,
    actorRef: 'owner:1',
    payee: 'platform',
    ...over,
  });
  const charge = (s: Store, body: Record<string, unknown>) => s.chargeRaw(body);

  it('bills a store that has no gateway account, and the same store’s own sale is still refused', async () => {
    const s = notOnboarded();
    const res = await charge(s, credit()).expect(201);
    expect(res.body).toMatchObject({
      status: 'pending',
      payee: 'platform',
      method: 'fake_qris',
      amount: 25_000,
      checkout: { qrString: expect.stringContaining('FAKEQRIS.') },
    });
    const [row] = await sql<{ payee: string }[]>`
      select payee from payment.payments where id = ${res.body.id}`;
    expect(row.payee).toBe('platform');
    // No merchant account was made for it.
    const accounts = await sql`
      select 1 from payment.merchant_accounts where tenant_id = ${s.tenantId}`;
    expect(accounts.length).toBe(0);
    // A sale of the store (payee merchant, the default) still needs its own active account.
    const sale = await charge(s, { method: 'fake_qris' }).expect(409);
    expect(sale.body.code).toBe('merchant_not_active');
    const named = await charge(s, credit({ payee: 'merchant' })).expect(409);
    expect(named.body.code).toBe('merchant_not_active');
  });

  it('is not gated by the store’s account being suspended, of another mode, or with the method off', async () => {
    const s = notOnboarded();
    await sql`
      insert into payment.merchant_accounts (tenant_id, provider, mode, status, enabled_methods)
      values (${s.tenantId}, 'fake', 'sandbox', 'suspended', '{}')`;
    await charge(s, credit()).expect(201);
    expect(
      (await charge(s, { method: 'fake_qris' }).expect(409)).body.code,
    ).toBe('merchant_not_active');
  });

  it('becomes paid on the gateway’s word like any payment, and late money on a closed bill is unmatched', async () => {
    const s = notOnboarded();
    const p = (await charge(s, credit()).expect(201)).body as Payment;
    await s.post(`${GW}/payments/${p.providerRef}/pay`).expect(200);
    expect((await s.read(p.id)).status).toBe('paid');

    const closed = (await charge(s, credit()).expect(201)).body as Payment;
    await s
      .post(`/payments/${closed.id}/cancel`, { actorRef: 'owner:1' })
      .expect(200);
    await s.post(`${GW}/payments/${closed.providerRef}/late-pay`).expect(200);
    const after = await s.read(closed.id);
    expect(after.status).toBe('cancelled');
    expect(after.unmatchedReceipts).toEqual([
      expect.objectContaining({ kind: 'late_payment', grossAmount: 25_000 }),
    ]);
  });

  it('replays its key, and refuses the key for the same order paid to the store', async () => {
    const s = notOnboarded();
    const body = credit();
    const first = await charge(s, body).expect(201);
    const again = await charge(s, body).expect(200);
    expect(again.body.id).toBe(first.body.id);
    const other = await charge(s, { ...body, payee: 'merchant' }).expect(409);
    // The gate refuses a new merchant charge first; with an account it is the key that refuses.
    expect(other.body.code).toBe('idempotency_key_reused');
  });

  it('closes a platform charge key that has no payment, so a late charge never pays', async () => {
    const s = notOnboarded();
    const body = credit();
    const key = `${body.orderRef}:1`;
    const closed = await s.post('/payments/close', body, key).expect(201);
    expect(closed.body).toMatchObject({
      status: 'cancelled',
      payee: 'platform',
    });
    const late = await charge(s, body).expect(200);
    expect(late.body).toMatchObject({
      id: closed.body.id,
      status: 'cancelled',
    });
  });

  it('takes only a gateway method (422 payee_not_supported for cash) and only a known payee', async () => {
    const s = notOnboarded();
    const cash = await charge(s, credit({ method: 'cash' })).expect(422);
    expect(cash.body.code).toBe('payee_not_supported');
    expect(cash.body.errors.payee).toBeDefined();
    const unknown = await charge(s, credit({ payee: 'umkmall' })).expect(422);
    expect(unknown.body.errors.payee).toBeDefined();
    const rows = await sql`
      select 1 from payment.payments where tenant_id = ${s.tenantId}`;
    expect(rows.length).toBe(0);
  });

  it('stays behind the live switch: live mode without PAYMENT_LIVE_ENABLED refuses it', async () => {
    const s = notOnboarded();
    settings.gatewayMode = 'live';
    settings.liveEnabled = false;
    const res = await charge(s, credit()).expect(409);
    expect(res.body.code).toBe('live_disabled');
  });

  it('another store gets 404 on a platform payment: read, sync and cancel', async () => {
    const a = notOnboarded();
    const b = notOnboarded();
    const p = (await charge(a, credit()).expect(201)).body as Payment;
    await b.get(`/payments/${p.id}`).expect(404);
    await b.post(`/payments/${p.id}/sync`).expect(404);
    await b
      .post(`/payments/${p.id}/cancel`, { actorRef: 'owner:2' })
      .expect(404);
    // Store B's fake-gateway controls do not reach A's bill either.
    await b.post(`${GW}/payments/${p.providerRef}/pay`).expect(404);
    expect((await a.read(p.id)).status).toBe('pending');
    // Without the service key nothing answers.
    await request(app.getHttpServer())
      .get(`/payments/${p.id}`)
      .set('X-Tenant-Id', a.tenantId)
      .expect(401);
  });
});
