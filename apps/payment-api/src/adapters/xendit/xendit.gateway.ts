import { createHash, timingSafeEqual } from 'node:crypto';
import type { GatewayMode } from '../../config';
import {
  CancelContext,
  ChargeResult,
  PaymentAdapter,
  PaymentRef,
  Receipt,
  RefundRequest,
  RefundResult,
  StatusResult,
  UnsupportedOperationError,
  WebhookInput,
  WebhookNotice,
  WebhookSignatureError,
} from '../adapter';
import type {
  AccountNotice,
  AccountStatusResult,
  MerchantProfile,
  MerchantRef,
  OnboardingAdapter,
  ProviderAccountStatus,
} from '../onboarding';
import { XenditClient, XenditError } from './xendit.client';

export const XENDIT_PROVIDER = 'xendit';
export const XENDIT_METHODS = ['xendit_qris'] as const;
export type XenditMethod = (typeof XENDIT_METHODS)[number];
export const XENDIT_TOKEN_HEADER = 'x-callback-token';

/**
 * Our merchant accounts, as the gateway needs them: a charge is made for the store's sub-account
 * (`for-user-id`), and an account notification names Xendit's id of a sub-account, not ours.
 */
export interface XenditAccounts {
  /** Xendit's id of the tenant's sub-account; null when the store has none. */
  accountOf(tenantId: string): Promise<string | null>;
  /** Our merchant account id for one of Xendit's sub-account ids; null when it is not ours. */
  merchantOf(providerAccountId: string): Promise<string | null>;
}

interface PaymentRequest {
  payment_request_id?: string;
  status?: string;
  request_amount?: number;
  latest_payment_id?: string | null;
  channel_properties?: { expires_at?: string };
  actions?: { descriptor?: string; value?: string }[];
}
interface Payment {
  payment_id?: string;
  status?: string;
  request_amount?: number;
  captures?: { capture_amount?: number }[];
}
interface Refund {
  reference_id?: string;
  status?: string;
}
interface Account {
  id?: string;
  status?: string;
  updated?: string;
}

const BILL_STATUS: Record<string, StatusResult['status']> = {
  ACCEPTING_PAYMENTS: 'pending',
  REQUIRES_ACTION: 'pending',
  AUTHORIZED: 'pending',
  SUCCEEDED: 'paid',
  FAILED: 'failed',
  EXPIRED: 'expired',
  CANCELED: 'cancelled',
};
const REFUND_STATUS: Record<string, RefundResult['status']> = {
  PENDING: 'pending',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
  CANCELLED: 'failed',
};
/** Xendit's refusals of a refund that asking again will not change. */
const FINAL_REFUND_REFUSALS = new Set([
  'REFUND_NOT_SUPPORTED',
  'REFUND_AMOUNT_EXCEEDED',
  'INSUFFICIENT_BALANCE',
  'MAXIMUM_REFUND_AMOUNT_REACHED',
  'MAXIMUM_REFUND_TRANSACTION_REACHED',
  'PARTIAL_REFUND_NOT_SUPPORTED',
  'PARTIAL_REFUND_COUNTS_EXCEEDED',
]);
/** How much later than asked a bill's expiry may come back (clock formats differ by fractions). */
const EXPIRY_TOLERANCE_MS = 1000;
// REGISTERED to PENDING_VERIFICATION: the owner has not finished on Xendit's page, or Xendit is reviewing.
const ACCOUNT_STATUS: Record<string, ProviderAccountStatus> = {
  INVITED: 'pending',
  REGISTERED: 'pending',
  AWAITING_DOCS: 'pending',
  PENDING_VERIFICATION: 'pending',
  AWAITING_RESUBMISSION: 'needs_fix',
  LIVE: 'verified',
  DECLINED: 'rejected',
  SUSPENDED: 'suspended',
  DORMANT: 'suspended',
  CLOSED: 'suspended',
};

const id = (value: string) => encodeURIComponent(value);

/** Integer rupiah or nothing: an amount Xendit answers with a fraction is not one of our bills. */
const rupiah = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('xendit: an amount is not integer rupiah');
  return value;
};

/**
 * Xendit behind the payment and onboarding contracts (Payments API v3 and xenPlatform). UMKMall's account
 * is the platform; each store is a sub-account and every call about a store's money carries its id.
 *
 * Written from Xendit's public API reference (read 3 Dec 2026) and proven against a stand-in for its HTTP
 * API. What the reference leaves open is marked "UNVERIFIED" below and must be run once with test keys.
 */
export class XenditGateway {
  constructor(
    private readonly client: XenditClient,
    private readonly accounts: XenditAccounts,
    private readonly webhookToken: string,
    /** The mode of the secret key: a test key serves `sandbox`, a live key `live`. */
    private readonly mode: Extract<GatewayMode, 'sandbox' | 'live'>,
  ) {}

  adapters(): PaymentAdapter[] {
    return [new XenditQris(this)];
  }

  onboarding(): OnboardingAdapter {
    return new XenditOnboarding(this, this.mode);
  }

  // ---- payments -------------------------------------------------------------------------------------------

  async charge(payment: PaymentRef): Promise<ChargeResult> {
    // A platform bill is made on our own account: no sub-account is read and no `for-user-id` is sent.
    const forUserId =
      payment.payee === 'platform'
        ? undefined
        : ((await this.accounts.accountOf(payment.tenantId)) ?? null);
    // payment-api charges only a store with an active account; one without a sub-account cannot be billed.
    if (forUserId === null) return { status: 'failed' };
    let bill: PaymentRequest;
    try {
      bill = await this.client.call<PaymentRequest>(
        'POST',
        '/v3/payment_requests',
        {
          forUserId,
          body: {
            // Our payment id. The reference documents no idempotency key for this call, so a repeat after a
            // lost answer can make a second bill: the first one was never shown and expires unpaid.
            reference_id: payment.id,
            type: 'PAY',
            country: 'ID',
            currency: 'IDR',
            request_amount: payment.amount,
            capture_method: 'AUTOMATIC',
            channel_code: 'QRIS',
            // UNVERIFIED: the reference says QRIS takes an expiry and shows this key for other channels.
            // The answer is checked below, so a QR that ignores it is never shown.
            ...(payment.expiresAt
              ? {
                  channel_properties: {
                    expires_at: payment.expiresAt.toISOString(),
                  },
                }
              : {}),
          },
        },
      );
    } catch (error) {
      // A refused bill fails the charge. A rejected key or sub-account (401, 403) is our fault, not the
      // payer's: it stays an error so it is seen, and is not shown as a failed payment.
      if (
        error instanceof XenditError &&
        error.refused &&
        ![401, 403].includes(error.status)
      )
        return { status: 'failed' };
      throw error;
    }
    if (bill.status === 'FAILED') return { status: 'failed' };
    const qrString = bill.actions?.find(
      (a) => a.descriptor === 'QR_STRING',
    )?.value;
    // A bill without its id or its QR cannot be shown or followed: the outcome is unknown.
    if (!bill.payment_request_id || !qrString)
      throw new Error('xendit: the bill has no QR');
    const expiresAt = this.expiry(bill);
    // The QR must stop taking money when we said so. A bill that comes back without its expiry, or with a
    // later one, would stay payable after the till gave up on it: it is closed and the charge fails.
    if (
      payment.expiresAt &&
      (!expiresAt ||
        expiresAt.getTime() > payment.expiresAt.getTime() + EXPIRY_TOLERANCE_MS)
    ) {
      await this.client.call(
        'POST',
        `/v3/payment_requests/${id(bill.payment_request_id)}/cancel`,
        { forUserId },
      );
      return { status: 'failed' };
    }
    return {
      status: 'pending',
      providerRef: bill.payment_request_id,
      expiresAt,
      checkout: { qrString },
    };
  }

  async getStatus(payment: PaymentRef): Promise<StatusResult> {
    // Xendit finds a bill by its own id only. Without it the charge's answer never arrived.
    if (!payment.providerRef) return { status: 'not_found' };
    const forUserId = await this.forUser(payment);
    let bill: PaymentRequest;
    try {
      bill = await this.client.call<PaymentRequest>(
        'GET',
        `/v3/payment_requests/${id(payment.providerRef)}`,
        { forUserId },
      );
    } catch (error) {
      if (error instanceof XenditError && error.status === 404)
        return { status: 'not_found' };
      throw error;
    }
    const status = BILL_STATUS[bill.status ?? ''];
    if (!status) throw new Error('xendit: unknown bill status');
    const receipts = await this.receipts(bill, forUserId);
    const qrString = bill.actions?.find(
      (a) => a.descriptor === 'QR_STRING',
    )?.value;
    return {
      status,
      providerRef: payment.providerRef,
      expiresAt: this.expiry(bill),
      checkout: qrString ? { qrString } : undefined,
      receipts,
      refunds: receipts[0]
        ? await this.refundsOf(receipts[0].id, forUserId)
        : undefined,
    };
  }

  /**
   * The money on a bill. A `PAY` bill takes one payment; its id is the receipt's id and what a refund names.
   * Xendit's payment object carries no fee, so the fee is reported as 0 (it is settled apart from the bill).
   */
  private async receipts(
    bill: PaymentRequest,
    forUserId: string | undefined,
  ): Promise<Receipt[]> {
    // No payment id, no receipt: the same money must always be reported under the same id, and the bill's
    // own id would later be followed by the payment's (read as a second payment and refunded). payment-api
    // keeps a bill "paid without a receipt" open until the id appears.
    // UNVERIFIED: the reference does not promise `latest_payment_id` for QRIS.
    if (!bill.latest_payment_id) return [];
    const paid = await this.client.call<Payment>(
      'GET',
      `/v3/payments/${id(bill.latest_payment_id)}`,
      { forUserId },
    );
    if (paid.status !== 'SUCCEEDED') return [];
    const captured = (paid.captures ?? []).reduce(
      (sum, c) => sum + rupiah(c.capture_amount),
      0,
    );
    return [
      {
        id: bill.latest_payment_id,
        grossAmount: captured || rupiah(paid.request_amount),
        feeAmount: 0,
      },
    ];
  }

  /** Every refund of a payment, by the reference we gave it: the `key` of its RefundRequest. */
  private async refundsOf(
    paymentId: string,
    forUserId: string | undefined,
  ): Promise<Record<string, RefundResult['status']>> {
    if (!paymentId.startsWith('py-')) return {};
    const answer = await this.client.call<Refund[] | { data?: Refund[] }>(
      'GET',
      `/v3/refunds?payment_id=${id(paymentId)}`,
      { forUserId },
    );
    const list = Array.isArray(answer) ? answer : (answer.data ?? []);
    const found: Record<string, RefundResult['status']> = {};
    for (const refund of list) {
      const status = REFUND_STATUS[refund.status ?? ''];
      // A refund in a state we cannot read is still a refund: never "none", or it would be sent again.
      if (!status) throw new Error('xendit: unknown refund status');
      if (refund.reference_id) found[refund.reference_id] = status;
    }
    return found;
  }

  async refund(
    payment: PaymentRef,
    request: RefundRequest,
    context: CancelContext,
  ): Promise<RefundResult> {
    const forUserId = await this.forUser(payment);
    let paymentId = request.receiptId;
    if (!paymentId?.startsWith('py-')) {
      const status = await this.getStatus(payment);
      paymentId = status.receipts?.[0]?.id ?? null;
    }
    // No payment id at Xendit: there is nothing its refund API can name.
    if (!paymentId?.startsWith('py-')) return { status: 'failed' };
    // The reference documents no idempotency key for a refund either: the refund this key already made is
    // looked up first, so a repeated call never sends the money back twice.
    const known = (await this.refundsOf(paymentId, forUserId))[request.key];
    if (known) return { status: known };
    try {
      const made = await this.client.call<Refund>('POST', '/v3/refunds', {
        forUserId,
        body: {
          reference_id: request.key,
          payment_id: paymentId,
          amount: request.amount,
          reason:
            context.approvedBy === 'system'
              ? 'OTHERS'
              : 'REQUESTED_BY_CUSTOMER',
          // So a refund notification can name our payment: it carries Xendit's ids and this.
          metadata: { payment_ref: payment.id },
        },
      });
      const status = REFUND_STATUS[made.status ?? ''];
      if (!status) throw new Error('xendit: unknown refund status');
      return { status };
    } catch (error) {
      // Only an answer that will not change by asking again ends the refund. A wrong key, a payment Xendit
      // does not show yet or a refund it cannot take right now stays unknown, and is asked again.
      if (error instanceof XenditError && FINAL_REFUND_REFUSALS.has(error.code))
        return { status: 'failed' };
      throw error;
    }
  }

  async cancelPending(payment: PaymentRef): Promise<void> {
    if (!payment.providerRef) return;
    try {
      await this.client.call(
        'POST',
        `/v3/payment_requests/${id(payment.providerRef)}/cancel`,
        { forUserId: await this.forUser(payment) },
      );
    } catch (error) {
      // Already paid, expired or closed, or a QR Xendit will not close: payment-api reads the status next
      // and trusts only that.
      if (error instanceof XenditError && error.refused) return;
      throw error;
    }
  }

  /**
   * A payment or refund notification. Xendit sends no delivery id, so the event is the exact bytes it sent:
   * a retry of the same notification is the same event.
   */
  readWebhook(input: WebhookInput): WebhookNotice {
    const body = this.verified(input);
    const data = (body.data ?? {}) as {
      reference_id?: unknown;
      metadata?: { payment_ref?: unknown } | null;
    };
    const event = typeof body.event === 'string' ? body.event : '';
    const reference = event.startsWith('refund.')
      ? data.metadata?.payment_ref
      : data.reference_id;
    return {
      eventId: this.eventId(input),
      reference: typeof reference === 'string' ? reference : null,
    };
  }

  // ---- onboarding -----------------------------------------------------------------------------------------

  /**
   * Creates the sub-account. In live mode Xendit emails the owner an invitation to its own page, where the
   * owner gives their documents; none of that passes through here. In test mode Xendit makes the account
   * usable at once, sends no email and takes only the entity type CORPORATION.
   * Xendit documents no idempotency key for this call: a repeat after a lost answer leaves a spare, empty
   * sub-account behind.
   */
  async createAccount(_merchant: MerchantRef, profile: MerchantProfile) {
    const live = this.mode === 'live';
    const account = await this.client.call<Account>('POST', '/v3/accounts', {
      body: {
        name: profile.businessName,
        email: profile.email,
        identity: {
          country_of_incorporation: 'ID',
          entity_type:
            live && profile.businessType === 'individual'
              ? 'INDIVIDUAL'
              : 'CORPORATION',
        },
        ...(live
          ? { configuration: { users: { send_email_invite: true } } }
          : {}),
      },
    });
    if (!account.id) throw new Error('xendit: the account has no id');
    return { providerAccountId: account.id };
  }

  async updateAccount(merchant: MerchantRef, profile: MerchantProfile) {
    if (!merchant.providerAccountId) throw new Error('xendit: no such account');
    await this.client.call(
      'PATCH',
      `/v2/accounts/${id(merchant.providerAccountId)}`,
      {
        body: {
          email: profile.email,
          public_profile: { business_name: profile.businessName },
        },
      },
    );
  }

  async getAccountStatus(merchant: MerchantRef): Promise<AccountStatusResult> {
    if (!merchant.providerAccountId) return { status: 'not_found' };
    let account: Account;
    try {
      account = await this.client.call<Account>(
        'GET',
        `/v2/accounts/${id(merchant.providerAccountId)}`,
      );
    } catch (error) {
      if (error instanceof XenditError && error.status === 404)
        return { status: 'not_found' };
      throw error;
    }
    const status = ACCOUNT_STATUS[account.status ?? ''];
    if (!status) throw new Error('xendit: unknown account status');
    const updated = account.updated ? new Date(account.updated) : undefined;
    return {
      status,
      updatedAt:
        updated && !Number.isNaN(updated.getTime()) ? updated : undefined,
    };
  }

  /** `account.registered` and `account.activated` name the sub-account in `data.user_id`, the others in `data.id`. */
  async readAccountWebhook(input: WebhookInput): Promise<AccountNotice> {
    const body = this.verified(input);
    if (typeof body.event !== 'string' || !body.event.startsWith('account.'))
      throw new Error('xendit: not an account notification');
    const data = (body.data ?? {}) as { user_id?: unknown; id?: unknown };
    const account = data.user_id ?? data.id;
    return {
      eventId: this.eventId(input),
      reference:
        typeof account === 'string'
          ? await this.accounts.merchantOf(account)
          : null,
    };
  }

  // ---------------------------------------------------------------------------------------------------------

  /**
   * The sub-account every call about a payment is made for. Undefined for a platform payment: the call then
   * carries no `for-user-id` and Xendit reads it on our own account, where the bill was made.
   * UNVERIFIED: from Xendit's reference only; no call on the platform account was made with test keys.
   */
  private async forUser(payment: PaymentRef): Promise<string | undefined> {
    if (payment.payee === 'platform') return undefined;
    const forUserId = await this.accounts.accountOf(payment.tenantId);
    if (!forUserId) throw new Error('xendit: the store has no sub-account');
    return forUserId;
  }

  private expiry(bill: PaymentRequest): Date | undefined {
    const at = bill.channel_properties?.expires_at;
    const date = at ? new Date(at) : undefined;
    return date && !Number.isNaN(date.getTime()) ? date : undefined;
  }

  /** Constant-time check of the callback token, then the body as an object. */
  private verified(input: WebhookInput): Record<string, unknown> {
    const given = input.headers[XENDIT_TOKEN_HEADER];
    // Hashed first: equal lengths for the comparison, whatever was sent.
    const digest = (value: string) =>
      createHash('sha256').update(value).digest();
    if (
      typeof given !== 'string' ||
      !timingSafeEqual(digest(given), digest(this.webhookToken))
    )
      throw new WebhookSignatureError();
    const body: unknown = JSON.parse(input.rawBody.toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new Error('xendit: not a notification');
    return body as Record<string, unknown>;
  }

  private eventId(input: WebhookInput): string {
    return createHash('sha256').update(input.rawBody).digest('hex');
  }
}

/**
 * Dynamic QRIS. Refund only, like every PG method. A QR of a `PAY` bill is used up by its payment.
 * Xendit refunds QRIS within 7 days and only for the issuers it lists; a refund it refuses is `failed` and the
 * owner returns the money by hand.
 */
class XenditQris implements PaymentAdapter {
  readonly method = 'xendit_qris' as const;
  readonly kind = 'online' as const;
  readonly provider = XENDIT_PROVIDER;
  readonly supportsVoid = false;
  readonly supportsRefund = true;
  readonly canCancel = true;
  readonly singleUseQr = true;
  readonly validity = 'qr' as const;

  constructor(private readonly gateway: XenditGateway) {}

  charge(payment: PaymentRef) {
    return this.gateway.charge(payment);
  }

  getStatus(payment: PaymentRef) {
    return this.gateway.getStatus(payment);
  }

  void(): Promise<void> {
    return Promise.reject(new UnsupportedOperationError(this.method, 'void'));
  }

  refund(payment: PaymentRef, request: RefundRequest, context: CancelContext) {
    return this.gateway.refund(payment, request, context);
  }

  // Wrapped so that a throw is a rejected promise.
  async handleWebhook(input: WebhookInput) {
    return Promise.resolve(this.gateway.readWebhook(input));
  }

  cancelPending(payment: PaymentRef) {
    return this.gateway.cancelPending(payment);
  }
}

/** xenPlatform: the owner verifies on Xendit's own page, reached from the invitation Xendit emails them. */
class XenditOnboarding implements OnboardingAdapter {
  readonly provider = XENDIT_PROVIDER;
  readonly modes: readonly GatewayMode[];
  readonly verification = 'invite' as const;
  readonly methods = XENDIT_METHODS;

  constructor(
    private readonly gateway: XenditGateway,
    mode: GatewayMode,
  ) {
    this.modes = [mode];
  }

  createAccount(merchant: MerchantRef, profile: MerchantProfile) {
    return this.gateway.createAccount(merchant, profile);
  }

  updateAccount(merchant: MerchantRef, profile: MerchantProfile) {
    return this.gateway.updateAccount(merchant, profile);
  }

  getAccountStatus(merchant: MerchantRef) {
    return this.gateway.getAccountStatus(merchant);
  }

  handleAccountWebhook(input: WebhookInput) {
    return this.gateway.readAccountWebhook(input);
  }
}
