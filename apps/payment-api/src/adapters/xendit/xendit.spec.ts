import {
  GatewayUnreachableError,
  PaymentRef,
  WebhookSignatureError,
} from '../adapter';
import { XenditClient, XenditFetch } from './xendit.client';
import { XenditGateway } from './xendit.gateway';

const KEY = 'xnd_development_0123456789abcdefghij';
const TOKEN = 'callback-token-0123456789';
const ACCOUNT = '5cafeb170a2b18519b1b8762';
const BILL = 'pr-8877c08a-740d-4153-9816-3d744ed197a5';
const PAID = 'py-66269236-7447-450f-b0d8-ed4255b11d8a';
const QR = '00020101021226570011ID.CO.XENDIT.WWW';
const EXPIRES = new Date('2026-12-03T10:15:00.000Z');

interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | undefined;
}
type Answer = { status?: number; body?: unknown } | Error;

/** Xendit's HTTP API as a script: each call takes the next answer for its `METHOD path`. */
function xendit(script: Record<string, Answer[]>) {
  const calls: Call[] = [];
  const fetcher: XenditFetch = (url, init) => {
    const { pathname, search } = new URL(url);
    const call = {
      method: init.method ?? 'GET',
      path: pathname + search,
      headers: init.headers as Record<string, string>,
      body: init.body
        ? (JSON.parse(init.body as string) as Record<string, unknown>)
        : undefined,
    };
    calls.push(call);
    const answer = script[`${call.method} ${call.path}`]?.shift();
    if (!answer) return Promise.reject(new Error(`unscripted ${call.path}`));
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(
      new Response(JSON.stringify(answer.body ?? {}), {
        status: answer.status ?? 200,
      }),
    );
  };
  const accounts = {
    accountOf: jest.fn((tenantId: string) =>
      Promise.resolve(tenantId === 't1' ? ACCOUNT : null),
    ),
    merchantOf: jest.fn((id: string) =>
      Promise.resolve(id === ACCOUNT ? 'merchant-1' : null),
    ),
  };
  const gateway = new XenditGateway(
    new XenditClient(KEY, 'https://api.xendit.co', 1000, fetcher),
    accounts,
    TOKEN,
    'sandbox',
  );
  const [qris] = gateway.adapters();
  return { calls, accounts, gateway, qris, onboarding: gateway.onboarding() };
}

const payment = (patch: Partial<PaymentRef> = {}): PaymentRef => ({
  id: '0b0f6a52-6a2f-4b7e-9d50-2a3a3c0f8f11',
  tenantId: 't1',
  orderRef: 'sale-1:1',
  method: 'xendit_qris',
  amount: 25_000,
  providerRef: null,
  bank: null,
  payee: 'merchant',
  expiresAt: EXPIRES,
  ...patch,
});
const bill = (status: string, extra: Record<string, unknown> = {}) => ({
  payment_request_id: BILL,
  status,
  request_amount: 25_000,
  channel_properties: { expires_at: EXPIRES.toISOString() },
  actions: [
    { type: 'PRESENT_TO_CUSTOMER', descriptor: 'QR_STRING', value: QR },
  ],
  ...extra,
});
const context = {
  reasonCode: 'customer_cancelled',
  note: null,
  actorRef: 'cashier-1',
  approvedBy: 'owner-1',
};
const hook = (body: unknown, token: string | null = TOKEN) => ({
  headers: token === null ? {} : { 'x-callback-token': token },
  rawBody: Buffer.from(JSON.stringify(body)),
});

describe('Xendit QRIS adapter', () => {
  it('declares a refund-only, single-use QR of the xendit provider', () => {
    expect(xendit({}).qris).toMatchObject({
      method: 'xendit_qris',
      kind: 'online',
      provider: 'xendit',
      supportsVoid: false,
      supportsRefund: true,
      canCancel: true,
      singleUseQr: true,
      validity: 'qr',
    });
  });

  it('charges a PAY bill for the store’s sub-account, in integer rupiah, and answers the QR', async () => {
    const x = xendit({
      'POST /v3/payment_requests': [
        { status: 201, body: bill('REQUIRES_ACTION') },
      ],
    });
    await expect(x.qris.charge(payment())).resolves.toEqual({
      status: 'pending',
      providerRef: BILL,
      expiresAt: EXPIRES,
      checkout: { qrString: QR },
    });
    const [call] = x.calls;
    expect(call.headers).toMatchObject({
      authorization: `Basic ${Buffer.from(`${KEY}:`).toString('base64')}`,
      'api-version': '2024-11-11',
      'for-user-id': ACCOUNT,
    });
    expect(call.body).toEqual({
      reference_id: payment().id,
      type: 'PAY',
      country: 'ID',
      currency: 'IDR',
      request_amount: 25_000,
      capture_method: 'AUTOMATIC',
      channel_code: 'QRIS',
      channel_properties: { expires_at: EXPIRES.toISOString() },
    });
  });

  it('a platform bill is made on our own account: no for-user-id on any call, and the store’s sub-account is never read', async () => {
    const x = xendit({
      'POST /v3/payment_requests': [
        { status: 201, body: bill('REQUIRES_ACTION') },
      ],
      [`GET /v3/payment_requests/${BILL}`]: [
        { body: bill('SUCCEEDED', { latest_payment_id: PAID }) },
        { body: bill('SUCCEEDED', { latest_payment_id: PAID }) },
      ],
      [`GET /v3/payments/${PAID}`]: [
        { body: { status: 'SUCCEEDED', request_amount: 25_000 } },
        { body: { status: 'SUCCEEDED', request_amount: 25_000 } },
      ],
      [`GET /v3/refunds?payment_id=${PAID}`]: [
        { body: [] },
        { body: [] },
        { body: [] },
      ],
      'POST /v3/refunds': [{ body: { status: 'PENDING' } }],
      [`POST /v3/payment_requests/${BILL}/cancel`]: [{ body: {} }],
    });
    // `t2` has no sub-account: a store that never onboarded at Xendit still buys from the platform.
    const ref = payment({ tenantId: 't2', payee: 'platform' });
    await expect(x.qris.charge(ref)).resolves.toMatchObject({
      status: 'pending',
      providerRef: BILL,
      checkout: { qrString: QR },
    });
    const billed = { ...ref, providerRef: BILL };
    await expect(x.qris.getStatus(billed)).resolves.toMatchObject({
      status: 'paid',
      receipts: [{ id: PAID, grossAmount: 25_000 }],
    });
    await expect(
      x.qris.refund(
        billed,
        { key: 'refund-key-9', receiptId: null, amount: 25_000 },
        context,
      ),
    ).resolves.toEqual({ status: 'pending' });
    await x.qris.cancelPending!(billed);
    expect(x.calls.length).toBe(10);
    expect(x.calls.filter((c) => 'for-user-id' in c.headers)).toEqual([]);
    expect(
      x.calls.every((c) => c.headers.authorization?.startsWith('Basic ')),
    ).toBe(true);
    expect(x.accounts.accountOf).not.toHaveBeenCalled();
    // The same store's own sale is still refused without a sub-account, and nothing is sent for it.
    await expect(x.qris.charge(payment({ tenantId: 't2' }))).resolves.toEqual({
      status: 'failed',
    });
    expect(x.calls.length).toBe(10);
  });

  it('a charge Xendit refuses is failed; a store without a sub-account is never sent', async () => {
    const x = xendit({
      'POST /v3/payment_requests': [
        {
          status: 400,
          body: { error_code: 'API_VALIDATION_ERROR', message: 'x' },
        },
        { status: 400, body: { error_code: 'INVALID_VALUE_ERROR' } },
      ],
    });
    await expect(x.qris.charge(payment())).resolves.toEqual({
      status: 'failed',
    });
    await expect(x.qris.charge(payment())).resolves.toEqual({
      status: 'failed',
    });
    await expect(x.qris.charge(payment({ tenantId: 't2' }))).resolves.toEqual({
      status: 'failed',
    });
    expect(x.calls).toHaveLength(2);
  });

  it('tells "never reached" from "outcome unknown"', async () => {
    const refused = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'ECONNREFUSED' },
    });
    const x = xendit({
      'POST /v3/payment_requests': [
        refused,
        new Error('The operation was aborted due to timeout'),
        { status: 500, body: { error_code: 'SERVER_ERROR' } },
        { status: 409, body: { error_code: 'DUPLICATE_ERROR' } },
        // A rejected key or sub-account is our fault: an error to be seen, never a failed payment.
        { status: 401, body: { error_code: 'INVALID_API_KEY' } },
        { status: 403, body: { error_code: 'INVALID_MERCHANT_SETTINGS' } },
        { status: 201, body: bill('REQUIRES_ACTION', { actions: [] }) },
      ],
    });
    await expect(x.qris.charge(payment())).rejects.toBeInstanceOf(
      GatewayUnreachableError,
    );
    for (let i = 0; i < 6; i++) {
      const error: unknown = await x.qris.charge(payment()).catch((e) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(GatewayUnreachableError);
      // Neither the key nor Xendit's message is carried by an error.
      expect(String(error)).not.toContain(KEY);
    }
  });

  it('a bill it never got an id for is not found; so is one Xendit does not know', async () => {
    const x = xendit({
      [`GET /v3/payment_requests/${BILL}`]: [
        { status: 404, body: { error_code: 'DATA_NOT_FOUND' } },
      ],
    });
    await expect(x.qris.getStatus(payment())).resolves.toEqual({
      status: 'not_found',
    });
    await expect(
      x.qris.getStatus(payment({ providerRef: BILL })),
    ).resolves.toEqual({ status: 'not_found' });
  });

  it.each([
    ['REQUIRES_ACTION', 'pending'],
    ['ACCEPTING_PAYMENTS', 'pending'],
    ['FAILED', 'failed'],
    ['EXPIRED', 'expired'],
    ['CANCELED', 'cancelled'],
  ])('reads %s as %s, with no receipt', async (theirs, ours) => {
    const x = xendit({
      [`GET /v3/payment_requests/${BILL}`]: [{ body: bill(theirs) }],
    });
    await expect(
      x.qris.getStatus(payment({ providerRef: BILL })),
    ).resolves.toMatchObject({
      status: ours,
      receipts: [],
      expiresAt: EXPIRES,
    });
  });

  it('a paid bill reports its payment as the receipt, and its refunds by our key', async () => {
    const x = xendit({
      [`GET /v3/payment_requests/${BILL}`]: [
        { body: bill('SUCCEEDED', { latest_payment_id: PAID }) },
      ],
      [`GET /v3/payments/${PAID}`]: [
        {
          body: {
            payment_id: PAID,
            status: 'SUCCEEDED',
            request_amount: 25_000,
            captures: [{ capture_id: 'cptr-1', capture_amount: 25_000 }],
          },
        },
      ],
      [`GET /v3/refunds?payment_id=${PAID}`]: [
        { body: [{ reference_id: 'refund-key-1', status: 'PENDING' }] },
      ],
    });
    await expect(
      x.qris.getStatus(payment({ providerRef: BILL })),
    ).resolves.toMatchObject({
      status: 'paid',
      receipts: [{ id: PAID, grossAmount: 25_000, feeAmount: 0 }],
      refunds: { 'refund-key-1': 'pending' },
    });
    expect(x.calls.every((c) => c.headers['for-user-id'] === ACCOUNT)).toBe(
      true,
    );
  });

  it('refuses an amount that is not integer rupiah and a status it does not know', async () => {
    const x = xendit({
      [`GET /v3/payment_requests/${BILL}`]: [
        { body: bill('SUCCEEDED', { latest_payment_id: PAID }) },
        { body: bill('SOMETHING_NEW') },
      ],
      [`GET /v3/payments/${PAID}`]: [
        {
          body: {
            status: 'SUCCEEDED',
            captures: [{ capture_amount: 25000.5 }],
          },
        },
      ],
    });
    const ref = payment({ providerRef: BILL });
    await expect(x.qris.getStatus(ref)).rejects.toThrow(/integer rupiah/);
    await expect(x.qris.getStatus(ref)).rejects.toThrow(/unknown bill status/);
  });

  it('refunds the payment once per key: a repeat answers the refund that exists', async () => {
    const x = xendit({
      [`GET /v3/refunds?payment_id=${PAID}`]: [
        { body: [] },
        { body: [{ reference_id: 'refund-key-1', status: 'SUCCEEDED' }] },
      ],
      'POST /v3/refunds': [{ body: { refund_id: 'rfd-1', status: 'PENDING' } }],
    });
    const request = { key: 'refund-key-1', receiptId: PAID, amount: 25_000 };
    const ref = payment({ providerRef: BILL });
    await expect(x.qris.refund(ref, request, context)).resolves.toEqual({
      status: 'pending',
    });
    await expect(x.qris.refund(ref, request, context)).resolves.toEqual({
      status: 'succeeded',
    });
    const posts = x.calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({
      reference_id: 'refund-key-1',
      payment_id: PAID,
      amount: 25_000,
      reason: 'REQUESTED_BY_CUSTOMER',
      metadata: { payment_ref: ref.id },
    });
    expect(posts[0].headers['for-user-id']).toBe(ACCOUNT);
  });

  it('a refund ends as failed only on a refusal that asking again will not change', async () => {
    const final = ['REFUND_NOT_SUPPORTED', 'INSUFFICIENT_BALANCE'];
    const again = [
      [400, 'REFUND_IN_PROGRESS'],
      [400, 'REFUND_TEMPORARILY_UNAVAILABLE'],
      [403, 'INELIGIBLE_TRANSACTION_STATUS'],
      [401, 'INVALID_API_KEY'],
      [404, 'DATA_NOT_FOUND'],
      [409, 'DUPLICATE_ERROR'],
      [503, 'CHANNEL_UNAVAILABLE'],
    ] as const;
    const x = xendit({
      [`GET /v3/refunds?payment_id=${PAID}`]: [...final, ...again].map(() => ({
        body: [],
      })),
      'POST /v3/refunds': [
        ...final.map((code) => ({ status: 400, body: { error_code: code } })),
        ...again.map(([status, code]) => ({
          status,
          body: { error_code: code },
        })),
      ],
    });
    const request = { key: 'k', receiptId: PAID, amount: 25_000 };
    const ref = payment({ providerRef: BILL });
    for (let i = 0; i < final.length; i++)
      await expect(x.qris.refund(ref, request, context)).resolves.toEqual({
        status: 'failed',
      });
    for (let i = 0; i < again.length; i++)
      await expect(x.qris.refund(ref, request, context)).rejects.toThrow();
  });

  it('a refund in a state it cannot read is never taken for "no refund": nothing is sent again', async () => {
    const x = xendit({
      [`GET /v3/refunds?payment_id=${PAID}`]: [
        { body: [{ reference_id: 'k', status: 'SOMETHING_NEW' }] },
      ],
    });
    await expect(
      x.qris.refund(
        payment({ providerRef: BILL }),
        { key: 'k', receiptId: PAID, amount: 25_000 },
        context,
      ),
    ).rejects.toThrow(/unknown refund status/);
    expect(x.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('a paid bill without its payment id reports no receipt: never the bill’s own id', async () => {
    const x = xendit({
      [`GET /v3/payment_requests/${BILL}`]: [{ body: bill('SUCCEEDED') }],
    });
    await expect(
      x.qris.getStatus(payment({ providerRef: BILL })),
    ).resolves.toMatchObject({ status: 'paid', receipts: [] });
  });

  it('a bill that comes back without the expiry asked, or with a later one, is closed and the charge fails', async () => {
    const later = new Date(EXPIRES.getTime() + 60_000).toISOString();
    const x = xendit({
      'POST /v3/payment_requests': [
        {
          status: 201,
          body: bill('REQUIRES_ACTION', { channel_properties: {} }),
        },
        {
          status: 201,
          body: bill('REQUIRES_ACTION', {
            channel_properties: { expires_at: later },
          }),
        },
        {
          status: 201,
          body: bill('REQUIRES_ACTION', { channel_properties: {} }),
        },
      ],
      [`POST /v3/payment_requests/${BILL}/cancel`]: [
        { body: bill('CANCELED') },
        { body: bill('CANCELED') },
        { status: 500, body: { error_code: 'SERVER_ERROR' } },
      ],
    });
    for (let i = 0; i < 2; i++)
      await expect(x.qris.charge(payment())).resolves.toEqual({
        status: 'failed',
      });
    // A bill that could not be closed is not "failed": the outcome stays unknown.
    await expect(x.qris.charge(payment())).rejects.toThrow();
  });

  it('an automatic refund of unmatched money finds the payment by the bill and says OTHERS', async () => {
    const x = xendit({
      [`GET /v3/payment_requests/${BILL}`]: [
        { body: bill('EXPIRED', { latest_payment_id: PAID }) },
      ],
      [`GET /v3/payments/${PAID}`]: [
        {
          body: { status: 'SUCCEEDED', captures: [{ capture_amount: 25_000 }] },
        },
      ],
      [`GET /v3/refunds?payment_id=${PAID}`]: [{ body: [] }, { body: [] }],
      'POST /v3/refunds': [{ body: { status: 'SUCCEEDED' } }],
    });
    await expect(
      x.qris.refund(
        payment({ providerRef: BILL }),
        { key: 'k', receiptId: null, amount: 25_000 },
        { ...context, actorRef: 'system', approvedBy: 'system' },
      ),
    ).resolves.toEqual({ status: 'succeeded' });
    expect(x.calls.at(-1)?.body).toMatchObject({
      payment_id: PAID,
      reason: 'OTHERS',
    });
  });

  it('closes an unpaid bill; a bill Xendit will not close is left to the status read', async () => {
    const x = xendit({
      [`POST /v3/payment_requests/${BILL}/cancel`]: [
        { body: bill('CANCELED') },
        { status: 400, body: { error_code: 'INACTIVE_PAYMENT_REQUEST' } },
        { status: 500, body: { error_code: 'SERVER_ERROR' } },
      ],
    });
    const ref = payment({ providerRef: BILL });
    await expect(x.qris.cancelPending!(ref)).resolves.toBeUndefined();
    await expect(x.qris.cancelPending!(ref)).resolves.toBeUndefined();
    await expect(x.qris.cancelPending!(ref)).rejects.toThrow();
    await expect(x.qris.cancelPending!(payment())).resolves.toBeUndefined();
    expect(x.calls).toHaveLength(3);
  });

  it('accepts a notification only with the callback token, and names our payment', async () => {
    const x = xendit({});
    const body = {
      event: 'payment.capture',
      data: {
        payment_id: PAID,
        reference_id: payment().id,
        status: 'SUCCEEDED',
      },
    };
    const notice = await x.qris.handleWebhook(hook(body));
    expect(notice.reference).toBe(payment().id);
    expect(notice.eventId).toMatch(/^[0-9a-f]{64}$/);
    // The same bytes again are the same event; another notification is another.
    expect((await x.qris.handleWebhook(hook(body))).eventId).toBe(
      notice.eventId,
    );
    expect(
      (await x.qris.handleWebhook(hook({ ...body, event: 'payment.failure' })))
        .eventId,
    ).not.toBe(notice.eventId);
    for (const bad of [null, '', 'wrong', `${TOKEN}x`, TOKEN.slice(1)])
      await expect(
        x.qris.handleWebhook(hook(body, bad)),
      ).rejects.toBeInstanceOf(WebhookSignatureError);
  });

  it('a refund notification names our payment through the metadata we sent', async () => {
    const x = xendit({});
    const notice = await x.qris.handleWebhook(
      hook({
        event: 'refund.succeeded',
        data: {
          refund_id: 'rfd-1',
          reference_id: 'refund-key-1',
          metadata: { payment_ref: payment().id },
        },
      }),
    );
    expect(notice.reference).toBe(payment().id);
    await expect(
      x.qris.handleWebhook(hook({ event: 'refund.failed', data: {} })),
    ).resolves.toMatchObject({ reference: null });
  });
});

describe('Xendit onboarding (xenPlatform)', () => {
  const merchant = {
    id: 'merchant-1',
    tenantId: 't1',
    providerAccountId: ACCOUNT,
  };
  const profile = {
    businessType: 'individual' as const,
    businessName: 'Toko Berkah',
    email: 'owner@example.com',
    phone: '081234567890',
  };

  it('serves the mode of its key, verifies by invitation and offers QRIS', () => {
    expect(xendit({}).onboarding).toMatchObject({
      provider: 'xendit',
      modes: ['sandbox'],
      verification: 'invite',
      methods: ['xendit_qris'],
    });
    expect('verificationLink' in xendit({}).onboarding).toBe(false);
  });

  it('creates the sub-account from the short draft only: no phone, no document', async () => {
    const x = xendit({
      'POST /v3/accounts': [{ body: { id: ACCOUNT, status: 'LIVE' } }],
    });
    await expect(
      x.onboarding.createAccount(
        { ...merchant, providerAccountId: null },
        profile,
      ),
    ).resolves.toEqual({ providerAccountId: ACCOUNT });
    // Test mode: Xendit takes only CORPORATION and sends no invitation.
    expect(x.calls[0].body).toEqual({
      name: 'Toko Berkah',
      email: 'owner@example.com',
      identity: { country_of_incorporation: 'ID', entity_type: 'CORPORATION' },
    });
    expect(x.calls[0].headers['for-user-id']).toBeUndefined();
  });

  it('in live mode asks Xendit to invite the owner, with the owner’s entity type', async () => {
    const calls: Record<string, unknown>[] = [];
    const live = new XenditGateway(
      new XenditClient('k', 'https://api.xendit.co', 1000, (_, init) => {
        calls.push(JSON.parse(init.body as string) as Record<string, unknown>);
        return Promise.resolve(new Response(JSON.stringify({ id: ACCOUNT })));
      }),
      {
        accountOf: () => Promise.resolve(null),
        merchantOf: () => Promise.resolve(null),
      },
      TOKEN,
      'live',
    ).onboarding();
    expect(live.modes).toEqual(['live']);
    await live.createAccount({ ...merchant, providerAccountId: null }, profile);
    expect(calls[0]).toMatchObject({
      identity: { entity_type: 'INDIVIDUAL' },
      configuration: { users: { send_email_invite: true } },
    });
  });

  it.each([
    ['REGISTERED', 'pending'],
    ['AWAITING_DOCS', 'pending'],
    ['PENDING_VERIFICATION', 'pending'],
    ['AWAITING_RESUBMISSION', 'needs_fix'],
    ['LIVE', 'verified'],
    ['DECLINED', 'rejected'],
    ['SUSPENDED', 'suspended'],
  ])('reads account status %s as %s', async (theirs, ours) => {
    const x = xendit({
      [`GET /v2/accounts/${ACCOUNT}`]: [
        {
          body: {
            id: ACCOUNT,
            status: theirs,
            updated: '2026-12-03T09:00:00.000Z',
          },
        },
      ],
    });
    await expect(x.onboarding.getAccountStatus(merchant)).resolves.toEqual({
      status: ours,
      updatedAt: new Date('2026-12-03T09:00:00.000Z'),
    });
  });

  it('an account Xendit does not know is not found; an unknown status is no answer', async () => {
    const x = xendit({
      [`GET /v2/accounts/${ACCOUNT}`]: [
        { status: 404, body: { error_code: 'DATA_NOT_FOUND' } },
        { body: { status: 'SOMETHING_NEW' } },
      ],
    });
    await expect(x.onboarding.getAccountStatus(merchant)).resolves.toEqual({
      status: 'not_found',
    });
    await expect(x.onboarding.getAccountStatus(merchant)).rejects.toThrow();
  });

  it('hands a corrected draft to the sub-account that exists', async () => {
    const x = xendit({ [`PATCH /v2/accounts/${ACCOUNT}`]: [{ body: {} }] });
    await x.onboarding.updateAccount(merchant, profile);
    expect(x.calls[0].body).toEqual({
      email: 'owner@example.com',
      public_profile: { business_name: 'Toko Berkah' },
    });
  });

  it('an account notification names OUR account, found by Xendit’s id, and needs the token', async () => {
    const x = xendit({});
    await expect(
      x.onboarding.handleAccountWebhook(
        hook({ event: 'account.activated', data: { user_id: ACCOUNT } }),
      ),
    ).resolves.toMatchObject({ reference: 'merchant-1' });
    await expect(
      x.onboarding.handleAccountWebhook(
        hook({ event: 'account.verification', data: { id: 'someone-else' } }),
      ),
    ).resolves.toMatchObject({ reference: null });
    await expect(
      x.onboarding.handleAccountWebhook(
        hook(
          { event: 'account.activated', data: { user_id: ACCOUNT } },
          'wrong',
        ),
      ),
    ).rejects.toBeInstanceOf(WebhookSignatureError);
    await expect(
      x.onboarding.handleAccountWebhook(
        hook({ event: 'payment.capture', data: { id: ACCOUNT } }),
      ),
    ).rejects.toThrow(/not an account notification/);
  });
});
