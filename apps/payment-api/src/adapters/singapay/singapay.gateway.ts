import { createHash } from 'node:crypto';
import type { GatewayMode } from '../../config';
import {
  Bank,
  BillValidity,
  ChargeResult,
  PaymentAdapter,
  PaymentRef,
  Receipt,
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
} from '../onboarding';
import { SingapayClient, SingapayError } from './singapay.client';
import { verifyWebhook } from './singapay.signature';

export const SINGAPAY_PROVIDER = 'singapay';
export const SINGAPAY_METHODS = ['singapay_qris', 'singapay_va'] as const;
export type SingapayMethod = (typeof SINGAPAY_METHODS)[number];

/** The banks Singapay makes a virtual account at (docs, "Create virtual account": `bank_code`). */
export const SINGAPAY_VA_BANKS: readonly Bank[] = [
  { code: 'BCA', name: 'BCA' },
  { code: 'BNI', name: 'BNI' },
  { code: 'BRI', name: 'BRI' },
  { code: 'MANDIRI', name: 'Mandiri' },
  { code: 'PERMATA', name: 'Permata' },
  { code: 'MAYBANK', name: 'Maybank' },
  { code: 'CIMB', name: 'CIMB Niaga' },
  { code: 'BSI', name: 'BSI' },
  { code: 'MUAMALAT', name: 'Muamalat' },
  { code: 'BNC', name: 'Bank Neo Commerce' },
  { code: 'OCBC', name: 'OCBC' },
  { code: 'DANAMON', name: 'Danamon' },
];

/**
 * The name a virtual account is made under. BCA requires one and refuses the merchant's own name; the till
 * knows no payer name, so every bank gets the same neutral word. Never a store's or a person's data.
 */
export const VA_NAME = 'Pelanggan';

/**
 * Our merchant accounts, as the gateway needs them: a bill is made on the store's sub-account, and a KYB
 * notification names Singapay's id of a sub-account, not ours.
 */
export interface SingapayAccounts {
  /** Singapay's id (ULID) of the tenant's sub-account; null when the store has none. */
  accountOf(tenantId: string): Promise<string | null>;
  /** Our merchant account id for one of Singapay's sub-account ids; null when it is not ours. */
  merchantOf(providerAccountId: string): Promise<string | null>;
}

export interface SingapayOptions {
  /** `sandbox` or `live`: which of Singapay's hosts the client was built for. */
  mode: Extract<GatewayMode, 'sandbox' | 'live'>;
  /** Signs the token request and every webhook. */
  clientSecret: string;
  /** UMKMall's own account at Singapay, for a `platform` bill; null = platform bills are refused. */
  platformAccountId: string | null;
  /** What stands before `/webhooks/...` in the URL set in Singapay's dashboard (a reverse proxy's prefix). */
  webhookPathPrefix: string;
  now: () => Date;
}

type Json = Record<string, unknown>;
interface Answer {
  data?: unknown;
}

const QRIS_STATUS: Record<string, StatusResult['status']> = {
  open: 'pending',
  pending: 'pending',
  success: 'paid',
  'partially-success': 'paid',
  expired: 'expired',
  canceled: 'cancelled',
  failed: 'failed',
  // Money that came in and was sent back from Singapay's side: still a receipt of ours to account for.
  'pending-refund': 'paid',
  refunded: 'paid',
  'partially-refunded': 'paid',
  'failed-refund': 'paid',
  reversed: 'failed',
};
const QRIS_RECEIVED = new Set([
  'success',
  'partially-success',
  'pending-refund',
  'refunded',
  'partially-refunded',
  'failed-refund',
]);
/** How much later than asked a bill's expiry may come back (clock formats differ by fractions). */
const EXPIRY_TOLERANCE_MS = 1000;

const path = (value: string) => encodeURIComponent(value);
const obj = (value: unknown): Json | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;
const idOf = (value: unknown): string | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value)
    ? String(value)
    : text(value);
const rows = (answer: Answer): Json[] =>
  Array.isArray(answer.data)
    ? answer.data.filter((item): item is Json => obj(item) !== undefined)
    : [];

/** Integer rupiah, from a number or Singapay's `{ value, currency }`. Anything else is not one of our bills. */
const rupiah = (value: unknown): number => {
  const money = obj(value);
  const n = money ? money.value : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0)
    throw new Error('singapay: an amount is not integer rupiah');
  return n;
};
/** A fee Singapay may leave out or answer as null: 0 then, never a guess. */
const fee = (value: unknown): number => {
  try {
    return rupiah(value);
  } catch {
    return 0;
  }
};

/** `Y-m-d H:i:s` in Jakarta's time, the format of Singapay's list filters. */
const jakarta = (at: Date): string =>
  new Date(at.getTime() + 7 * 3_600_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

/** A time of Singapay's: epoch milliseconds (virtual accounts) or ISO 8601; one without an offset is Jakarta's. */
const date = (value: unknown): Date | undefined => {
  let at: Date | undefined;
  if (typeof value === 'number') at = new Date(value);
  else if (typeof value === 'string' && /^\d{13}$/.test(value))
    at = new Date(Number(value));
  else if (typeof value === 'string')
    at = new Date(
      /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?$/.test(value)
        ? `${value.replace(' ', 'T')}+07:00`
        : value,
    );
  return at && !Number.isNaN(at.getTime()) ? at : undefined;
};

/**
 * Singapay behind the payment and onboarding contracts. UMKMall's merchant account is the platform; each
 * store is a `business_managed` sub-account whose owner verifies on Singapay's own KYB page, and every bill
 * is made on the store's sub-account (the `{account_id}` of the path).
 *
 * Written from Singapay's public API reference (docs.singapay.id, read 12 Dec 2026) and from the adapter
 * that runs in umkmall-web-ordering (`services/pay/src/adapters/singapay`), and proven against a stand-in
 * for its HTTP API. What the reference leaves open is marked "UNVERIFIED" and must be run once in the sandbox.
 *
 * Singapay has no API to refund QRIS or a virtual account, and none to close an unpaid QR: a refund always
 * answers `failed`, and the owner returns the money by hand (from Singapay's dashboard, or by transfer).
 */
export class SingapayGateway {
  constructor(
    private readonly client: SingapayClient,
    private readonly accounts: SingapayAccounts,
    private readonly options: SingapayOptions,
  ) {}

  adapters(): PaymentAdapter[] {
    return [new SingapayQris(this), new SingapayVa(this)];
  }

  onboarding(): OnboardingAdapter {
    return new SingapayOnboarding(this, this.options.mode);
  }

  // ---- QRIS -----------------------------------------------------------------------------------------------

  async chargeQris(payment: PaymentRef): Promise<ChargeResult> {
    const account = await this.accountOf(payment);
    // payment-api charges only a store with an active account; one without a sub-account cannot be billed.
    if (!account) return { status: 'failed' };
    let made: Json | undefined;
    try {
      // NOT idempotent at Singapay: `merchant_reff_no` is not checked for uniqueness. payment-api repeats a
      // charge only after `getStatus` found no bill under this reference (the lookup below).
      made = obj(
        (
          await this.client.call<Answer>(
            'POST',
            `/api/v1.0/qris-dynamic/${path(account)}/generate-qr`,
            {
              amount: payment.amount,
              merchant_reff_no: payment.id,
              ...(payment.expiresAt
                ? { expired_at: payment.expiresAt.toISOString() }
                : {}),
            },
          )
        ).data,
      );
    } catch (error) {
      return this.refusedCharge(error);
    }
    const id = idOf(made?.id);
    const qrString = text(made?.qr_data);
    // A bill without its id or its QR cannot be shown or followed: the outcome is unknown.
    if (!made || !id || !qrString)
      throw new Error('singapay: the bill has no QR');
    if (made.merchant_reff_no !== payment.id)
      throw new Error('singapay: the bill is for another payment');
    const expiresAt = date(made.expired_at);
    // The QR must stop taking money when we said so, and Singapay cannot close one. A bill that comes back
    // without its expiry, or with a later one, is never shown: the charge fails, and the bill is still
    // followed by its id, so money that lands on it is seen and recorded as unmatched.
    if (
      payment.expiresAt &&
      (!expiresAt ||
        expiresAt.getTime() > payment.expiresAt.getTime() + EXPIRY_TOLERANCE_MS)
    )
      return { status: 'failed', providerRef: id, expiresAt };
    return {
      status: 'pending',
      providerRef: id,
      expiresAt,
      checkout: { qrString },
    };
  }

  async qrisStatus(payment: PaymentRef): Promise<StatusResult> {
    const account = await this.accountOf(payment);
    if (!account) return { status: 'not_found' };
    let bill: Json | undefined;
    if (payment.providerRef) {
      try {
        bill = obj(
          (
            await this.client.call<Answer>(
              'GET',
              `/api/v1.0/qris-dynamic/${path(account)}/inquiry-status/${path(payment.providerRef)}`,
            )
          ).data,
        );
      } catch (error) {
        if (error instanceof SingapayError && error.status === 404)
          return { status: 'not_found' };
        throw error;
      }
    } else {
      bill = await this.findQris(account, payment);
    }
    if (!bill) return { status: 'not_found' };
    // Never a status for another of our payments: the reference we sent comes back on the transaction.
    if (bill.merchant_reff_no !== payment.id)
      throw new Error('singapay: the bill is for another payment');
    const id = idOf(bill.id);
    const stored = text(bill.status_computed) ?? text(bill.status) ?? '';
    const status = QRIS_STATUS[stored];
    if (!id || !status) throw new Error('singapay: unknown bill status');
    const qrString = text(bill.qr_data);
    return {
      status,
      providerRef: id,
      expiresAt: date(bill.expired_at),
      checkout: qrString ? { qrString } : undefined,
      receipts: QRIS_RECEIVED.has(stored) ? [this.qrisReceipt(id, bill)] : [],
    };
  }

  /**
   * The bill of a charge whose answer never arrived. `merchant_reff_no` is no filter of Singapay's list, so
   * the list is narrowed by the exact amount and the expiry we asked for, and the reference is matched on
   * each item (the lookup Singapay's reference describes for a lost answer).
   */
  private async findQris(
    account: string,
    payment: PaymentRef,
  ): Promise<Json | undefined> {
    const query = new URLSearchParams({
      amount: String(payment.amount),
      per_page: '50',
    });
    if (payment.expiresAt) {
      const at = payment.expiresAt.getTime();
      query.set('expired_at_from', jakarta(new Date(at - 1000)));
      query.set('expired_at_to', jakarta(new Date(at + 1000)));
    }
    const list = await this.client.call<Answer>(
      'GET',
      `/api/v1.0/qris-dynamic/${path(account)}?${query.toString()}`,
    );
    return rows(list).find((item) => item.merchant_reff_no === payment.id);
  }

  /** A dynamic QR takes one payment; the transaction's id names its receipt. Tips do not exist for QRIS. */
  private qrisReceipt(id: string, bill: Json): Receipt {
    const gross = rupiah(bill.total_amount ?? bill.amount);
    const net =
      typeof bill.settled_to_merchant_amount === 'number' &&
      Number.isSafeInteger(bill.settled_to_merchant_amount)
        ? bill.settled_to_merchant_amount
        : gross;
    return {
      id: `qris-${id}`,
      grossAmount: gross,
      feeAmount: net >= 0 && net <= gross ? gross - net : 0,
    };
  }

  // ---- virtual account ------------------------------------------------------------------------------------

  async chargeVa(payment: PaymentRef): Promise<ChargeResult> {
    const account = await this.accountOf(payment);
    if (!account || !payment.bank || !payment.expiresAt)
      return { status: 'failed' };
    let made: Json | undefined;
    try {
      // NOT idempotent at Singapay either; `getStatus` finds a VA by our reference before a repeat.
      made = obj(
        (
          await this.client.call<Answer>(
            'POST',
            `/api/v1.0/virtual-accounts/${path(account)}`,
            {
              bank_code: payment.bank,
              kind: 'temporary',
              amount_type: 'closed',
              amount: payment.amount,
              max_usage: 1,
              merchant_reff_no: payment.id,
              expired_at: String(payment.expiresAt.getTime()),
              name: VA_NAME,
            },
          )
        ).data,
      );
    } catch (error) {
      return this.refusedCharge(error);
    }
    const id = text(made?.id);
    const number = text(made?.number);
    if (!made || !id || !number || !/^\d{6,24}$/.test(number))
      throw new Error('singapay: the virtual account has no number');
    if (made.merchant_reff_no !== payment.id)
      throw new Error('singapay: the virtual account is for another payment');
    return {
      status: 'pending',
      providerRef: id,
      expiresAt: date(made.expired_at) ?? payment.expiresAt,
      checkout: this.vaCheckout(payment, made, number),
    };
  }

  async vaStatus(payment: PaymentRef): Promise<StatusResult> {
    const account = await this.accountOf(payment);
    if (!account) return { status: 'not_found' };
    const reference = `merchant_reff_no=${path(payment.id)}`;
    // Every payment into this payment's own virtual account, whatever became of the account since.
    const paid = rows(
      await this.client.call<Answer>(
        'GET',
        `/api/v1.0/va-transactions/${path(account)}?${reference}&per_page=50`,
      ),
    ).filter(
      (row) => row.merchant_reff_no === payment.id && row.status === 'paid',
    );
    const receipts = paid.map((row): Receipt => {
      const id = text(row.transaction_id);
      if (!id) throw new Error('singapay: a receipt has no id');
      return {
        id,
        grossAmount: rupiah(row.amount),
        feeAmount: fee(obj(row.fees)?.amount),
      };
    });
    let va: Json | undefined;
    if (payment.providerRef) {
      try {
        va = obj(
          (
            await this.client.call<Answer>(
              'GET',
              `/api/v1.0/virtual-accounts/${path(account)}/${path(payment.providerRef)}`,
            )
          ).data,
        );
      } catch (error) {
        if (!(error instanceof SingapayError) || error.status !== 404)
          throw error;
        // A virtual account we hold the id of is gone only because it was deleted: closed (cancelPending).
        return {
          status: receipts.length ? 'paid' : 'cancelled',
          providerRef: payment.providerRef,
          receipts,
        };
      }
    } else {
      va = rows(
        await this.client.call<Answer>(
          'GET',
          `/api/v1.0/virtual-accounts/${path(account)}?${reference}`,
        ),
      ).find((row) => row.merchant_reff_no === payment.id);
    }
    if (!va)
      return { status: receipts.length ? 'paid' : 'not_found', receipts };
    if (va.merchant_reff_no !== payment.id)
      throw new Error('singapay: the virtual account is for another payment');
    const id = text(va.id);
    const number = text(va.number);
    const expiresAt = date(va.expired_at);
    const ended =
      ['expired', 'inactive', 'deleted'].includes(
        String(va.status).toLowerCase(),
      ) ||
      (expiresAt !== undefined &&
        expiresAt.getTime() < this.options.now().getTime());
    return {
      // A failed or reversed transfer leaves a single-use account payable until it ends: still pending.
      status: receipts.length ? 'paid' : ended ? 'expired' : 'pending',
      providerRef: id,
      expiresAt,
      checkout: number ? this.vaCheckout(payment, va, number) : undefined,
      receipts,
    };
  }

  /** Deletes an unpaid virtual account; Singapay refuses to delete one that has taken a payment. */
  async cancelVa(payment: PaymentRef): Promise<void> {
    const account = await this.accountOf(payment);
    if (!account || !payment.providerRef) return;
    try {
      await this.client.call(
        'DELETE',
        `/api/v1.0/virtual-accounts/${path(account)}/${path(payment.providerRef)}`,
      );
    } catch (error) {
      // Paid, already gone, or one Singapay will not delete: payment-api reads the status next and trusts
      // only that.
      if (error instanceof SingapayError && error.refused) return;
      throw error;
    }
  }

  private vaCheckout(payment: PaymentRef, va: Json, number: string) {
    const name = text(va.name);
    return {
      vaNumber: number,
      bank: payment.bank ?? '',
      ...(name ? { accountName: name } : {}),
    };
  }

  // ---- both -----------------------------------------------------------------------------------------------

  /**
   * A refused bill fails the charge. A rejected token or an unregistered IP address (401, 403) is our fault,
   * not the payer's: it stays an error so it is seen, and is not shown as a failed payment.
   */
  private refusedCharge(error: unknown): ChargeResult {
    if (
      error instanceof SingapayError &&
      error.refused &&
      ![401, 403].includes(error.status)
    )
      return { status: 'failed' };
    throw error;
  }

  /** Singapay refunds neither QRIS nor a virtual account by API: always refused, never sent. */
  refund(): Promise<RefundResult> {
    return Promise.resolve({ status: 'failed' });
  }

  /**
   * A money-in notification (`transaction_notif_url`). QRIS, virtual account, payment link and e-wallet share
   * the URL; only the first two name a payment of ours, the rest are acknowledged and read as "no payment".
   * Singapay sends no delivery id, so the event is the exact bytes it sent: a retry is the same event.
   */
  readWebhook(input: WebhookInput): WebhookNotice {
    const body = this.verified(input, '/webhooks/singapay');
    const transaction = obj(obj(body.data)?.transaction);
    const reference =
      body.event === 'qris-acquirer-transaction'
        ? transaction?.merchant_reff_no
        : body.event === 'va-transaction'
          ? // A VA notification carries our `merchant_reff_no` as `reff_no`.
            transaction?.reff_no
          : undefined;
    return {
      eventId: this.eventId(input),
      reference: typeof reference === 'string' ? reference : null,
    };
  }

  // ---- onboarding -----------------------------------------------------------------------------------------

  /**
   * Creates the store's sub-account: `business_managed`, made inactive, with a KYB page of Singapay's where
   * the owner gives their documents; none of that passes through here. Only the business name is sent.
   * Singapay documents no idempotency key for this call: a repeat after a lost answer leaves a spare, empty
   * sub-account behind.
   * UNVERIFIED: whether Singapay's sandbox reviews a KYB submission.
   */
  async createAccount(_merchant: MerchantRef, profile: MerchantProfile) {
    const made = obj(
      (
        await this.client.call<Answer>('POST', '/api/v1.0/accounts', {
          name: profile.businessName.slice(0, 100),
          account_type: 'business_managed',
        })
      ).data,
    );
    const id = text(made?.id);
    if (!id) throw new Error('singapay: the account has no id');
    return { providerAccountId: id };
  }

  /** The corrected draft: only the name lives at Singapay; the owner fixes the rest on the same KYB page. */
  async updateAccount(merchant: MerchantRef, profile: MerchantProfile) {
    if (!merchant.providerAccountId)
      throw new Error('singapay: no such account');
    await this.client.call(
      'PATCH',
      `/api/v1.0/accounts/update/${path(merchant.providerAccountId)}`,
      { name: profile.businessName.slice(0, 100) },
    );
  }

  /** Singapay's KYB page of the sub-account: one link, the same across reject and resubmit, gone once verified. */
  async verificationLink(merchant: MerchantRef): Promise<{ url: string }> {
    const url = text((await this.account(merchant))?.kyb_onboarding_url);
    if (!url) throw new Error('singapay: no verification page');
    return { url };
  }

  async getAccountStatus(merchant: MerchantRef): Promise<AccountStatusResult> {
    const account = await this.account(merchant);
    if (!account) return { status: 'not_found' };
    const active = account.status === 'active';
    switch (account.kyb_status) {
      case 'kyb_waiting_document':
      case 'kyb_in_review':
        return { status: 'pending' };
      case 'kyb_rejected':
        // The reviewer's own words; the owner corrects on the same page and Singapay reviews again.
        return {
          status: 'needs_fix',
          reason: text(account.kyb_rejection_reason)?.slice(0, 300),
        };
      // `null`: an account that needs no KYB (owned, or made before Singapay had the field).
      case 'kyb_verified':
      case null:
      case undefined:
        return { status: active ? 'verified' : 'suspended' };
      default:
        throw new Error('singapay: unknown account status');
    }
  }

  /** `kyb.approved` and `kyb.rejected` (`kyb_notif_url`) name the sub-account in `data.account.id`. */
  async readAccountWebhook(input: WebhookInput): Promise<AccountNotice> {
    const body = this.verified(input, '/webhooks/singapay/accounts');
    if (typeof body.event !== 'string' || !body.event.startsWith('kyb.'))
      throw new Error('singapay: not an account notification');
    const account = text(obj(obj(body.data)?.account)?.id);
    return {
      eventId: this.eventId(input),
      reference: account ? await this.accounts.merchantOf(account) : null,
    };
  }

  // ---------------------------------------------------------------------------------------------------------

  private async account(merchant: MerchantRef): Promise<Json | undefined> {
    if (!merchant.providerAccountId) return undefined;
    try {
      return obj(
        (
          await this.client.call<Answer>(
            'GET',
            `/api/v1.0/accounts/${path(merchant.providerAccountId)}`,
          )
        ).data,
      );
    } catch (error) {
      if (error instanceof SingapayError && error.status === 404)
        return undefined;
      throw error;
    }
  }

  /** The account a bill is made on: the store's sub-account, or UMKMall's own for a platform bill. */
  private async accountOf(payment: PaymentRef): Promise<string | null> {
    return payment.payee === 'platform'
      ? this.options.platformAccountId
      : this.accounts.accountOf(payment.tenantId);
  }

  /** Signature and freshness first (constant time), then the body as an object. */
  private verified(input: WebhookInput, route: string): Json {
    const rawBody = input.rawBody.toString('utf8');
    const ok = verifyWebhook(
      {
        rawBody,
        endpoint: `${this.options.webhookPathPrefix}${route}`,
        signature: input.headers['x-signature'],
        timestamp: input.headers['x-timestamp'],
        authorization: input.headers['authorization'],
        clientSecret: this.options.clientSecret,
      },
      this.options.now(),
    );
    if (!ok) throw new WebhookSignatureError();
    const body = obj(JSON.parse(rawBody));
    if (!body) throw new Error('singapay: not a notification');
    return body;
  }

  private eventId(input: WebhookInput): string {
    return createHash('sha256').update(input.rawBody).digest('hex');
  }
}

/** What both methods share: refund only like every PG method, and a refund Singapay cannot make. */
abstract class SingapayMethodAdapter implements PaymentAdapter {
  abstract readonly method: SingapayMethod;
  abstract readonly canCancel: boolean;
  abstract readonly validity: BillValidity;
  readonly kind = 'online' as const;
  readonly provider = SINGAPAY_PROVIDER;
  readonly supportsVoid = false;
  /**
   * True so a paid sale takes the refund road (reason, approver, the sale reversed). The refund itself is
   * always answered `failed`: the owner returns the money by hand and marks it "dikembalikan manual".
   */
  readonly supportsRefund = true;
  /** A dynamic QR and a single-use virtual account both take one payment. */
  readonly singleUseQr = true;

  constructor(protected readonly gateway: SingapayGateway) {}

  abstract charge(payment: PaymentRef): Promise<ChargeResult>;
  abstract getStatus(payment: PaymentRef): Promise<StatusResult>;

  void(): Promise<void> {
    return Promise.reject(new UnsupportedOperationError(this.method, 'void'));
  }

  refund() {
    return this.gateway.refund();
  }

  // Wrapped so that a throw is a rejected promise.
  async handleWebhook(input: WebhookInput) {
    return Promise.resolve(this.gateway.readWebhook(input));
  }
}

/** Dynamic QRIS. Singapay has no call to close an unpaid QR: it ends at its expiry. */
class SingapayQris extends SingapayMethodAdapter {
  readonly method = 'singapay_qris' as const;
  readonly canCancel = false;
  readonly validity = 'qr' as const;

  charge(payment: PaymentRef) {
    return this.gateway.chargeQris(payment);
  }

  getStatus(payment: PaymentRef) {
    return this.gateway.qrisStatus(payment);
  }
}

/** A temporary, closed, single-use virtual account at the bank the payer chose. */
class SingapayVa extends SingapayMethodAdapter {
  readonly method = 'singapay_va' as const;
  readonly canCancel = true;
  readonly validity = 'va' as const;
  readonly banks = SINGAPAY_VA_BANKS;

  charge(payment: PaymentRef) {
    return this.gateway.chargeVa(payment);
  }

  getStatus(payment: PaymentRef) {
    return this.gateway.vaStatus(payment);
  }

  cancelPending(payment: PaymentRef) {
    return this.gateway.cancelVa(payment);
  }
}

/** Managed sub-accounts: the owner verifies on Singapay's KYB page, whose address payment-api asks for. */
class SingapayOnboarding implements OnboardingAdapter {
  readonly provider = SINGAPAY_PROVIDER;
  readonly modes: readonly GatewayMode[];
  readonly verification = 'hosted' as const;
  readonly methods = SINGAPAY_METHODS;

  constructor(
    private readonly gateway: SingapayGateway,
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

  verificationLink(merchant: MerchantRef) {
    return this.gateway.verificationLink(merchant);
  }

  getAccountStatus(merchant: MerchantRef) {
    return this.gateway.getAccountStatus(merchant);
  }

  handleAccountWebhook(input: WebhookInput) {
    return this.gateway.readAccountWebhook(input);
  }
}
