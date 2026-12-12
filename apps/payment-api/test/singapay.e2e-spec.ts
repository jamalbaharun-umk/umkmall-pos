import './support/env';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import postgres from 'postgres';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ADMIN_DATABASE_URL } from './support/env';
import { CANCEL, createStore, Store } from './support/fixtures';
import { SingapayStub, STUB_CREDENTIALS } from './support/singapay-stub';

const SINGAPAY = '/merchant-accounts/singapay';
const PLATFORM_ACCOUNT = '01K946KF851RK7FX075GJHBVKF';

// The whole road with Singapay as the gateway: the real app, the real adapter and client, and a stand-in for
// Singapay's HTTP API on a local socket (test/support/singapay-stub.ts).
describe('Singapay as the payment gateway (e2e)', () => {
  const singapay = new SingapayStub();
  let app: INestApplication;
  let sql: postgres.Sql;

  beforeAll(async () => {
    process.env.PAYMENT_GATEWAY_MODE = 'sandbox';
    process.env.SINGAPAY_CLIENT_ID = STUB_CREDENTIALS.clientId;
    process.env.SINGAPAY_CLIENT_SECRET = STUB_CREDENTIALS.clientSecret;
    process.env.SINGAPAY_API_KEY = STUB_CREDENTIALS.apiKey;
    process.env.SINGAPAY_ACCOUNT_ID = PLATFORM_ACCOUNT;
    process.env.SINGAPAY_API_URL = await singapay.start();
    singapay.accounts.set(PLATFORM_ACCOUNT, {
      id: PLATFORM_ACCOUNT,
      name: 'UMKMall',
      status: 'active',
      account_type: 'owned',
      kyb_status: null,
      kyb_rejection_reason: null,
      kyb_onboarding_url: null,
    });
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
    await singapay.stop();
  });

  /** A notification as Singapay signs it for the URL it was sent to. */
  const hook = (path: string, body: object, signedFor = path) => {
    const sent = singapay.notification(signedFor, body);
    return request(app.getHttpServer())
      .post(path)
      .set('Content-Type', 'application/json')
      .set(sent.headers)
      .send(body);
  };

  const accountOf = async (store: Store) => {
    const [row] = await sql<{ provider_account_id: string }[]>`
      select provider_account_id from payment.merchant_accounts where tenant_id = ${store.tenantId}`;
    return row.provider_account_id;
  };

  /** A store that sent its draft: a sub-account exists and waits for the owner on Singapay's KYB page. */
  async function submitted(): Promise<Store & { accountId: string }> {
    const store = createStore(app, { merchant: false });
    await request(app.getHttpServer())
      .put(SINGAPAY)
      .set('X-Payment-Service-Key', process.env.PAYMENT_SERVICE_KEY!)
      .set('X-Tenant-Id', store.tenantId)
      .send({
        businessType: 'individual',
        businessName: 'Toko Berkah',
        email: 'owner@example.com',
        phone: '081234567890',
      })
      .expect(200);
    const res = await store
      .post(`${SINGAPAY}/submit`, { termsAccepted: true, actorRef: 'owner-1' })
      .expect(200);
    expect(res.body).toMatchObject({
      provider: 'singapay',
      mode: 'sandbox',
      status: 'submitted',
      verification: 'hosted',
    });
    return { ...store, accountId: await accountOf(store) };
  }

  /** Walked through onboarding: KYB approved by Singapay, both methods switched on. */
  async function onboarded(): Promise<Store & { accountId: string }> {
    const store = await submitted();
    singapay.review(store.accountId, 'approve');
    await hook('/webhooks/singapay/accounts', {
      event: 'kyb.approved',
      data: { account: { id: store.accountId } },
    }).expect(200);
    for (const method of ['singapay_qris', 'singapay_va'])
      await request(app.getHttpServer())
        .put(`${SINGAPAY}/methods/${method}`)
        .set('X-Payment-Service-Key', process.env.PAYMENT_SERVICE_KEY!)
        .set('X-Tenant-Id', store.tenantId)
        .send({ enabled: true, actorRef: 'owner-1' })
        .expect(200);
    return store;
  }

  const qris = async (store: Store) => {
    const res = await store.chargeRaw({ method: 'singapay_qris' }).expect(201);
    expect(res.body.status).toBe('pending');
    const bill = singapay.qris.find((b) => b.merchant_reff_no === res.body.id)!;
    return {
      payment: res.body as { id: string; checkout: { qrString: string } },
      bill,
    };
  };

  const paidNotice = (reference: string) => ({
    event: 'qris-acquirer-transaction',
    data: {
      transaction: {
        id: 1,
        merchant_reff_no: reference,
        status: 'paid',
        total_amount: { value: 25_000, currency: 'IDR' },
      },
    },
  });

  it('offers Singapay with QRIS and virtual accounts at its twelve banks', async () => {
    const store = createStore(app, { merchant: false });
    const res = await store.get('/merchant-accounts').expect(200);
    expect(res.body.items).toEqual([
      expect.objectContaining({
        provider: 'singapay',
        mode: 'sandbox',
        status: 'not_submitted',
        verification: 'hosted',
        methods: [
          {
            method: 'singapay_qris',
            enabled: false,
            chargeable: false,
            banks: [],
          },
          expect.objectContaining({ method: 'singapay_va', enabled: false }),
        ],
      }),
    ]);
    const banks = res.body.items[0].methods[1].banks as { code: string }[];
    expect(banks).toHaveLength(12);
    expect(banks.map((b) => b.code)).toEqual(
      expect.arrayContaining(['BCA', 'BRI', 'MANDIRI', 'BSI']),
    );
  });

  it('a store that has not onboarded cannot charge', async () => {
    const store = createStore(app, { merchant: false });
    const before = singapay.qris.length;
    const res = await store.chargeRaw({ method: 'singapay_qris' }).expect(409);
    expect(res.body.code).toBe('merchant_not_active');
    expect(singapay.qris.length).toBe(before);
  });

  it('makes a managed sub-account from the business name only, and hands out Singapay’s KYB page', async () => {
    const store = await submitted();
    const account = singapay.accounts.get(store.accountId)!;
    expect(account).toMatchObject({
      name: 'Toko Berkah',
      account_type: 'business_managed',
      status: 'inactive',
    });
    // Nothing of the owner but the business name went to Singapay.
    expect(JSON.stringify(account)).not.toMatch(/owner@example|0812/);
    const link = await store.post(`${SINGAPAY}/verification-link`).expect(200);
    expect(link.body.url).toBe(account.kyb_onboarding_url);
    // The account reference never leaves payment-api.
    const view = await store.get('/merchant-accounts').expect(200);
    expect(JSON.stringify(view.body)).not.toContain(store.accountId);
  });

  it('a KYB notification is checked by its signature and then asked about at Singapay', async () => {
    const store = await submitted();
    const rejected = {
      event: 'kyb.rejected',
      data: { account: { id: store.accountId }, stage: 'document' },
    };
    singapay.review(store.accountId, 'reject', 'KTP tidak terbaca');
    // Signed for another URL, the same body does not verify.
    await hook(
      '/webhooks/singapay/accounts',
      rejected,
      '/webhooks/singapay',
    ).expect(401);
    await hook('/webhooks/singapay/accounts', rejected).expect(200);
    const view = await store.get('/merchant-accounts').expect(200);
    expect(view.body.items[0]).toMatchObject({
      status: 'needs_fix',
      statusReason: 'KTP tidak terbaca',
    });
    // The same page stays open for the correction.
    await store.post(`${SINGAPAY}/verification-link`).expect(200);

    // A notification that claims an approval Singapay does not show changes nothing.
    await hook('/webhooks/singapay/accounts', {
      event: 'kyb.approved',
      data: { account: { id: store.accountId } },
    }).expect(200);
    const still = await store.get('/merchant-accounts').expect(200);
    expect(still.body.items[0].status).toBe('needs_fix');
  });

  it('charges a QR on the store’s sub-account and is paid by a verified notification', async () => {
    const store = await onboarded();
    const tokens = singapay.tokensIssued;
    const { payment, bill } = await qris(store);
    expect(payment.checkout.qrString).toBe(bill.qr_data);
    expect(bill).toMatchObject({ account: store.accountId, amount: 25_000 });
    expect(JSON.stringify(payment)).not.toContain(store.accountId);
    // One access token serves every call until it ends.
    expect(singapay.tokensIssued).toBe(tokens);

    singapay.payQris(bill);
    const notice = paidNotice(payment.id);
    const forged = singapay.notification('/webhooks/singapay', notice);
    await request(app.getHttpServer())
      .post('/webhooks/singapay')
      .set('Content-Type', 'application/json')
      .set({ ...forged.headers, 'X-Signature': 'ab'.repeat(64) })
      .send(notice)
      .expect(401);
    // An old notification replayed later is refused too.
    const old = singapay.notification(
      '/webhooks/singapay',
      notice,
      new Date(Date.now() - 301_000),
    );
    await request(app.getHttpServer())
      .post('/webhooks/singapay')
      .set('Content-Type', 'application/json')
      .set(old.headers)
      .send(notice)
      .expect(401);
    expect((await store.read(payment.id)).status).toBe('pending');

    const first = await hook('/webhooks/singapay', notice).expect(200);
    expect(first.body).toMatchObject({ duplicate: false });
    // Singapay retries a delivery: the same bytes are the same event.
    const again = await hook('/webhooks/singapay', notice).expect(200);
    expect(again.body).toMatchObject({ duplicate: true });
    expect((await store.read(payment.id)).status).toBe('paid');
  });

  it('a notification is never trusted: one that claims a payment Singapay does not show changes nothing', async () => {
    const store = await onboarded();
    const { payment } = await qris(store);
    await hook('/webhooks/singapay', paidNotice(payment.id)).expect(200);
    expect((await store.read(payment.id)).status).toBe('pending');
    // Events that share the URL and name no payment of ours are acknowledged.
    await hook('/webhooks/singapay', {
      event: 'payment-link-transaction',
      data: {},
    }).expect(200);
  });

  it('a charge whose answer was lost finds its QR again and never makes a second one', async () => {
    const store = await onboarded();
    singapay.failNextGenerate = 500;
    const res = await store.chargeRaw({ method: 'singapay_qris' }).expect(201);
    expect(res.body.status).toBe('pending');
    const bills = singapay.qris.filter(
      (b) => b.merchant_reff_no === res.body.id,
    );
    expect(bills).toHaveLength(1);
    expect(res.body.checkout.qrString).toBe(bills[0].qr_data);
  });

  it('a QR that would outlive the expiry we asked for is never shown', async () => {
    const store = await onboarded();
    singapay.ignoreExpiry = true;
    try {
      const res = await store
        .chargeRaw({ method: 'singapay_qris' })
        .expect(201);
      expect(res.body.status).toBe('failed');
      expect(res.body.checkout ?? null).toBeNull();
    } finally {
      singapay.ignoreExpiry = false;
    }
  });

  it('Singapay refuses an amount: the charge fails and its words stay out of the answer', async () => {
    const store = await onboarded();
    const res = await store
      .chargeRaw({ method: 'singapay_qris', amount: 500 })
      .expect(201);
    expect(res.body.status).toBe('failed');
    expect(JSON.stringify(res.body)).not.toContain('refused');
  });

  it('a refund is never sent to Singapay: it is refused at once, for the owner to return by hand', async () => {
    const store = await onboarded();
    const { payment, bill } = await qris(store);
    singapay.payQris(bill);
    await store.post(`/payments/${payment.id}/sync`).expect(200);
    expect((await store.read(payment.id)).status).toBe('paid');
    const before = singapay.seen.length;
    const asked = await store
      .post(`/payments/${payment.id}/refund`, CANCEL)
      .expect(200);
    expect(asked.body.status).toBe('refund_failed');
    expect(
      singapay.seen.slice(before).filter((call) => !call.startsWith('GET ')),
    ).toEqual([]);
  });

  it('a cancelled QR stays payable at Singapay: money that lands on it later waits for review', async () => {
    const store = await onboarded();
    const { payment, bill } = await qris(store);
    await store
      .post(`/payments/${payment.id}/cancel`, { actorRef: 'cashier-1' })
      .expect(200);
    expect((await store.read(payment.id)).status).toBe('cancelled');
    expect(bill.status).toBe('open');
    singapay.payQris(bill);
    await hook('/webhooks/singapay', paidNotice(payment.id)).expect(200);
    const after = await store.read(payment.id);
    expect(after.status).toBe('cancelled');
    expect(after.unmatchedReceipts).toMatchObject([
      { kind: 'late_payment', grossAmount: 25_000, refundStatus: 'failed' },
    ]);
    // The fee Singapay took is kept with the receipt.
    const [row] = await sql<{ fee_amount: number }[]>`
      select fee_amount from payment.unmatched_receipts where payment_id = ${payment.id}`;
    expect(Number(row.fee_amount)).toBe(175);
  });

  it('makes a virtual account at the chosen bank, is paid by transfer, and reports the fee', async () => {
    const store = await onboarded();
    await store.chargeRaw({ method: 'singapay_va' }).expect(422);
    const res = await store
      .chargeRaw({ method: 'singapay_va', bank: 'BCA' })
      .expect(201);
    expect(res.body.status).toBe('pending');
    const va = singapay.vas.find((v) => v.merchant_reff_no === res.body.id)!;
    expect(va).toMatchObject({
      account: store.accountId,
      bank_code: 'BCA',
      amount: 25_000,
      name: 'Pelanggan',
    });
    expect(res.body.checkout).toEqual({
      vaNumber: va.number,
      bank: 'BCA',
      accountName: 'Pelanggan',
    });

    singapay.payVa(va);
    await hook('/webhooks/singapay', {
      event: 'va-transaction',
      data: { transaction: { reff_no: res.body.id, status: 'paid' } },
    }).expect(200);
    expect((await store.read(res.body.id)).status).toBe('paid');
  });

  it('closes an unpaid virtual account at Singapay when the cashier cancels', async () => {
    const store = await onboarded();
    const res = await store
      .chargeRaw({ method: 'singapay_va', bank: 'BRI' })
      .expect(201);
    const va = singapay.vas.find((v) => v.merchant_reff_no === res.body.id)!;
    await store
      .post(`/payments/${res.body.id}/cancel`, { actorRef: 'cashier-1' })
      .expect(200);
    expect(va.status).toBe('deleted');
    expect((await store.read(res.body.id)).status).toBe('cancelled');
  });

  it('a platform bill is made on UMKMall’s own account, never on a store’s', async () => {
    const store = createStore(app, { merchant: false });
    const res = await store
      .chargeRaw({ method: 'singapay_qris', payee: 'platform' })
      .expect(201);
    expect(res.body.status).toBe('pending');
    expect(
      singapay.qris.find((b) => b.merchant_reff_no === res.body.id)!.account,
    ).toBe(PLATFORM_ACCOUNT);
  });
});
