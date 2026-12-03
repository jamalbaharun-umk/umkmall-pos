import './support/env';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import postgres from 'postgres';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ADMIN_DATABASE_URL } from './support/env';
import { CANCEL, createStore, Store } from './support/fixtures';
import { XenditStub } from './support/xendit-stub';

const KEY = 'xnd_development_0123456789abcdefghij';
const TOKEN = 'callback-token-0123456789';
const XENDIT = '/merchant-accounts/xendit';

// The whole road with Xendit as the gateway: the real app, the real adapter and client, and a stand-in for
// Xendit's HTTP API on a local socket (test/support/xendit-stub.ts).
describe('Xendit as the payment gateway (e2e)', () => {
  const xendit = new XenditStub();
  let app: INestApplication;
  let sql: postgres.Sql;

  beforeAll(async () => {
    process.env.PAYMENT_GATEWAY_MODE = 'sandbox';
    process.env.XENDIT_SECRET_KEY = KEY;
    process.env.XENDIT_WEBHOOK_TOKEN = TOKEN;
    process.env.XENDIT_API_URL = await xendit.start();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    sql = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });
  });

  afterAll(async () => {
    await app.close();
    await sql.end();
    await xendit.stop();
  });

  const hook = (path: string, body: object, token = TOKEN) =>
    request(app.getHttpServer())
      .post(path)
      .set('Content-Type', 'application/json')
      .set('X-Callback-Token', token)
      .send(body);

  /** A store walked through onboarding: draft, submit (test mode verifies at once), QRIS switched on. */
  async function onboarded(): Promise<Store & { accountId: string }> {
    const store = createStore(app, { merchant: false });
    await request(app.getHttpServer())
      .put(XENDIT)
      .set('X-Payment-Service-Key', process.env.PAYMENT_SERVICE_KEY!)
      .set('X-Tenant-Id', store.tenantId)
      .send({
        businessType: 'individual',
        businessName: 'Toko Berkah',
        email: 'owner@example.com',
        phone: '081234567890',
      })
      .expect(200);
    const submitted = await store
      .post(`${XENDIT}/submit`, { termsAccepted: true, actorRef: 'owner-1' })
      .expect(200);
    expect(submitted.body).toMatchObject({
      provider: 'xendit',
      mode: 'sandbox',
      status: 'verified',
      verification: 'invite',
    });
    await request(app.getHttpServer())
      .put(`${XENDIT}/methods/xendit_qris`)
      .set('X-Payment-Service-Key', process.env.PAYMENT_SERVICE_KEY!)
      .set('X-Tenant-Id', store.tenantId)
      .send({ enabled: true, actorRef: 'owner-1' })
      .expect(200);
    const [row] = await sql<{ provider_account_id: string }[]>`
      select provider_account_id from payment.merchant_accounts where tenant_id = ${store.tenantId}`;
    return { ...store, accountId: row.provider_account_id };
  }

  const qris = async (store: Store) => {
    const res = await store.chargeRaw({ method: 'xendit_qris' }).expect(201);
    expect(res.body.status).toBe('pending');
    const bill = [...xendit.bills.values()].find(
      (b) => b.reference_id === res.body.id,
    )!;
    return {
      payment: res.body as { id: string; checkout: { qrString: string } },
      bill,
    };
  };

  it('offers Xendit with QRIS only, and no page address to ask for', async () => {
    const store = createStore(app, { merchant: false });
    const res = await store.get('/merchant-accounts').expect(200);
    expect(res.body.items).toEqual([
      expect.objectContaining({
        provider: 'xendit',
        mode: 'sandbox',
        status: 'not_submitted',
        verification: 'invite',
        methods: [
          {
            method: 'xendit_qris',
            enabled: false,
            chargeable: false,
            banks: [],
          },
        ],
      }),
    ]);
    await store.post(`${XENDIT}/verification-link`).expect(409);
  });

  it('a store that has not onboarded cannot charge QRIS', async () => {
    const store = createStore(app, { merchant: false });
    const res = await store.chargeRaw({ method: 'xendit_qris' }).expect(409);
    expect(res.body.code).toBe('merchant_not_active');
    expect(xendit.bills.size).toBe(0);
  });

  it('onboards, charges a QR for the store’s sub-account, and is paid by a verified notification', async () => {
    const store = await onboarded();
    const { payment, bill } = await qris(store);
    expect(payment.checkout.qrString).toContain(bill.payment_request_id);
    expect(bill).toMatchObject({
      forUserId: store.accountId,
      request_amount: 25_000,
      channel_properties: { expires_at: expect.any(String) },
    });
    // The secret key goes out as basic auth on every call, and never comes back in an answer.
    expect(
      xendit.seen.every(
        (s) => s.auth === `Basic ${Buffer.from(`${KEY}:`).toString('base64')}`,
      ),
    ).toBe(true);
    expect(JSON.stringify(payment)).not.toContain(store.accountId);

    xendit.pay(bill);
    const notification = {
      event: 'payment.capture',
      data: { payment_id: bill.latest_payment_id, reference_id: payment.id },
    };
    await hook('/webhooks/xendit', notification, 'wrong-token').expect(401);
    expect((await store.read(payment.id)).status).toBe('pending');
    const first = await hook('/webhooks/xendit', notification).expect(200);
    expect(first.body).toMatchObject({ duplicate: false });
    // Xendit retries a delivery: the same bytes are the same event.
    const again = await hook('/webhooks/xendit', notification).expect(200);
    expect(again.body).toMatchObject({ duplicate: true });
    expect((await store.read(payment.id)).status).toBe('paid');
  });

  it('a paid bill whose payment id comes later is paid once: no receipt before the id, no second receipt after', async () => {
    const store = await onboarded();
    const { payment, bill } = await qris(store);
    xendit.pay(bill);
    xendit.hidePaymentId = true;
    try {
      await store.post(`/payments/${payment.id}/sync`).expect(200);
      // Paid at Xendit, no receipt yet: the payment waits, and nothing is booked under the bill's id.
      expect((await store.read(payment.id)).status).toBe('pending');
    } finally {
      xendit.hidePaymentId = false;
    }
    await hook('/webhooks/xendit', {
      event: 'payment.capture',
      data: { payment_id: bill.latest_payment_id, reference_id: payment.id },
    }).expect(200);
    expect((await store.read(payment.id)).status).toBe('paid');
    await store.post(`/payments/${payment.id}/sync`).expect(200);
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from payment.unmatched_receipts where payment_id = ${payment.id}`;
    expect(n).toBe(0);
    expect(
      xendit.refunds.filter((r) => r.payment_id === bill.latest_payment_id),
    ).toEqual([]);
    expect((await store.read(payment.id)).status).toBe('paid');
  });

  it('a QR that would outlive the expiry we asked for is closed at Xendit and never shown', async () => {
    const store = await onboarded();
    xendit.ignoreExpiry = true;
    try {
      const res = await store.chargeRaw({ method: 'xendit_qris' }).expect(201);
      expect(res.body.status).toBe('failed');
      expect(res.body.checkout ?? null).toBeNull();
      const bill = [...xendit.bills.values()].find(
        (b) => b.reference_id === res.body.id,
      )!;
      expect(bill.status).toBe('CANCELED');
    } finally {
      xendit.ignoreExpiry = false;
    }
  });

  it('a notification is never trusted: one that claims a payment Xendit does not show changes nothing', async () => {
    const store = await onboarded();
    const { payment } = await qris(store);
    await hook('/webhooks/xendit', {
      event: 'payment.capture',
      data: { reference_id: payment.id, status: 'SUCCEEDED' },
    }).expect(200);
    expect((await store.read(payment.id)).status).toBe('pending');
  });

  it('refunds a paid QR once, and learns the outcome from Xendit', async () => {
    const store = await onboarded();
    const { payment, bill } = await qris(store);
    xendit.pay(bill);
    await store.post(`/payments/${payment.id}/sync`).expect(200);

    const asked = await store
      .post(`/payments/${payment.id}/refund`, CANCEL)
      .expect(200);
    expect(asked.body.status).toBe('refund_pending');
    await store.post(`/payments/${payment.id}/refund`, CANCEL).expect(200);
    const refunds = xendit.refunds.filter(
      (r) => r.payment_id === bill.latest_payment_id,
    );
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({
      amount: 25_000,
      metadata: { payment_ref: payment.id },
    });

    refunds[0].status = 'SUCCEEDED';
    await hook('/webhooks/xendit', {
      event: 'refund.succeeded',
      data: {
        refund_id: refunds[0].refund_id,
        reference_id: refunds[0].reference_id,
        metadata: refunds[0].metadata,
      },
    }).expect(200);
    expect((await store.read(payment.id)).status).toBe('refunded');
  });

  it('closes an unpaid QR at Xendit when the cashier cancels', async () => {
    const store = await onboarded();
    const { payment, bill } = await qris(store);
    await store
      .post(`/payments/${payment.id}/cancel`, { actorRef: 'cashier-1' })
      .expect(200);
    expect(bill.status).toBe('CANCELED');
    expect((await store.read(payment.id)).status).toBe('cancelled');
  });

  it('an account notification makes payment-api ask Xendit about that account', async () => {
    xendit.newAccountStatus = 'REGISTERED';
    const store = createStore(app, { merchant: false });
    await request(app.getHttpServer())
      .put(XENDIT)
      .set('X-Payment-Service-Key', process.env.PAYMENT_SERVICE_KEY!)
      .set('X-Tenant-Id', store.tenantId)
      .send({
        businessType: 'company',
        businessName: 'PT Berkah',
        email: 'pt@example.com',
        phone: '081234567891',
      })
      .expect(200);
    const submitted = await store
      .post(`${XENDIT}/submit`, { termsAccepted: true, actorRef: 'owner-1' })
      .expect(200);
    xendit.newAccountStatus = 'LIVE';
    expect(submitted.body.status).toBe('submitted');
    const [row] = await sql<{ provider_account_id: string }[]>`
      select provider_account_id from payment.merchant_accounts where tenant_id = ${store.tenantId}`;
    xendit.accounts.set(row.provider_account_id, {
      status: 'LIVE',
      updated: new Date(Date.now() + 1000).toISOString(),
    });
    const notification = {
      event: 'account.activated',
      data: { user_id: row.provider_account_id },
    };
    await hook('/webhooks/xendit/accounts', notification, 'wrong').expect(401);
    await hook('/webhooks/xendit/accounts', notification).expect(200);
    const after = await store.get('/merchant-accounts').expect(200);
    expect(after.body.items[0].status).toBe('verified');
  });
});
