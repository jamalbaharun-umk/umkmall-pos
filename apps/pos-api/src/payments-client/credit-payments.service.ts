import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Analytics } from '../analytics/analytics';
import { purchaseOrderRef } from '../assistant/packages';
import {
  type ClosedStatus,
  CreditPurchases,
  type PurchaseRow,
} from '../assistant/purchases.service';
import { loadEnv } from '../config';
import { actorRef, PaymentSync } from './payment-sync.service';
import {
  isInFlight,
  type Payment,
  PaymentApiError,
  type PaymentMethodCode,
  PaymentsClient,
} from './payments.client';

/**
 * How a purchase's payment is looked at (the same words as a sale's):
 * - `charge`: the owner's request (first or repeated) asks payment-api for the bill;
 * - `read`: the waiting screen's poll: payment-api's stored status, the gateway is not asked;
 * - `sync`: "Cek pembayaran": payment-api asks the gateway first;
 * - `reconcile`: the job: a purchase whose charge never arrived has its charge key closed;
 * - `cancel`: the owner gives the purchase up: the bill is closed first.
 */
export type PurchaseSettleMode =
  'charge' | 'read' | 'sync' | 'reconcile' | 'cancel';

export type PurchaseSettlement = {
  purchase: PurchaseRow;
  /** The bill of a purchase that still waits; null when it does not wait or payment-api has no bill yet. */
  payment: Payment | null;
};

const SWEEP_LIMIT = 100;
const MAX_ROUNDS = 2;

/** Our own refusal: the payment payment-api answered is not this purchase's. */
const mismatch = () =>
  new PaymentApiError('rejected', null, 'payment_mismatch');

/**
 * The payment of a credit purchase (plan 2026-12-11-006, unit A4): a QRIS bill at payment-api, paid to UMKMall
 * (`payee: 'platform'`), under order reference `aicredit:<purchase id>`, attempt 1.
 *
 * **No database transaction is opened here and payment-api is never called inside one**: a purchase is read,
 * payment-api is asked, and the answer is handed to `CreditPurchases` (grant or close), whose own statement applies it
 * only while the purchase still waits. Two workers on one purchase (two polls, a poll and the job) are safe:
 * payment-api's charge is idempotent on its key, and the grant changes one row from `awaiting_payment` to `paid`
 * under the store's credit account lock.
 *
 * A purchase is granted only on a payment payment-api says is `paid`, and ended only on one it says is closed.
 * "No payment found" ends nothing: the charge key is closed first, so a charge still on its way can never be paid.
 */
@Injectable()
export class CreditPayments implements OnModuleInit {
  private readonly logger = new Logger(CreditPayments.name);
  private readonly afterMs: number;
  private readonly allowed: boolean;
  readonly method: PaymentMethodCode;

  constructor(
    private readonly client: PaymentsClient,
    private readonly sync: PaymentSync,
    private readonly purchases: CreditPurchases,
    private readonly analytics: Analytics,
  ) {
    const env = loadEnv();
    this.afterMs = env.POS_PAYMENT_RECONCILE_AFTER_SECONDS * 1000;
    this.method = env.AI_CREDIT_PAYMENT_METHOD;
    this.allowed = env.onlinePaymentsAllowed || env.AI_CREDIT_PURCHASES_ENABLED;
  }

  /**
   * Whether credits can be bought here: payment-api is on, and the environment is a development or test one or
   * the owner has switched buying on (`AI_CREDIT_PURCHASES_ENABLED`, the legal gate UMK-1977).
   */
  get enabled(): boolean {
    return this.client.enabled && this.allowed;
  }

  onModuleInit() {
    // The payment job repeats what a request could not finish, with its parking and its stop on no answer.
    this.sync.addSweep({
      kind: 'credit_purchase',
      rows: (now) =>
        this.purchases.waitingSince(
          new Date(now.getTime() - this.afterMs),
          SWEEP_LIMIT,
        ),
      work: async (row) => {
        await this.settle(row.tenantId, row.id, 'reconcile');
      },
    });
  }

  /**
   * Looks at the purchase's payment and applies what payment-api says. Throws PaymentApiError when payment-api
   * gave no usable answer (`unavailable`) or refused (`rejected`): the purchase has not moved then.
   */
  async settle(
    tenantId: string,
    id: string,
    mode: PurchaseSettleMode,
  ): Promise<PurchaseSettlement> {
    for (let round = 1; ; round++) {
      const purchase = await this.purchases.find(tenantId, id);
      if (purchase.status !== 'awaiting_payment')
        return { purchase, payment: null };
      const { payment, refused } = await this.ask(purchase, mode);
      if (!payment) return { purchase, payment: null };
      if (
        payment.orderRef !== purchaseOrderRef(purchase.id) ||
        payment.amount !== purchase.amount
      )
        throw mismatch();
      if (isInFlight(payment)) {
        if (purchase.paymentId !== payment.id)
          await this.purchases.keepPaymentId(tenantId, id, payment.id);
        return { purchase, payment };
      }
      if (payment.status === 'paid') {
        const granted = await this.purchases.grant(tenantId, id, {
          id: payment.id,
          paidAt: paidAtOf(payment, purchase.createdAt),
        });
        if (granted)
          this.analytics.creditsPurchased(tenantId, purchase.packageCode);
      } else {
        await this.purchases.close(
          tenantId,
          id,
          // A bill payment-api refused to make at all reads as failed, not as given up.
          refused ? 'failed' : closedStatusOf(payment),
          payment.id,
        );
      }
      const after = await this.purchases.find(tenantId, id);
      // Still waiting: another worker's write is on its way, or the answer did not apply. Read once more.
      if (after.status !== 'awaiting_payment' || round >= MAX_ROUNDS)
        return { purchase: after, payment: null };
    }
  }

  private input(purchase: PurchaseRow) {
    return {
      orderRef: purchaseOrderRef(purchase.id),
      attempt: 1,
      method: purchase.method as PaymentMethodCode,
      amount: purchase.amount,
      actorRef: actorRef(purchase.actorKind, purchase.actorId),
      payee: 'platform' as const,
    };
  }

  /** payment-api's payment for the purchase, by `mode`; null when it has none and none may be concluded. */
  private async ask(
    purchase: PurchaseRow,
    mode: PurchaseSettleMode,
  ): Promise<{ payment: Payment | null; refused?: boolean }> {
    const tenantId = purchase.tenantId;
    const input = this.input(purchase);
    if (mode === 'charge') {
      try {
        return { payment: await this.client.charge(tenantId, input) };
      } catch (error) {
        if (!(error instanceof PaymentApiError) || error.kind !== 'rejected')
          throw error;
        // A clear refusal: no bill was made. The key is closed so none can be, and the purchase ends on that
        // closed payment. The refusal's code is logged, never shown.
        this.logger.warn(
          `credit purchase ${purchase.id} refused: ${error.code ?? `http_${error.status ?? 'error'}`}`,
        );
        return {
          payment: await this.client.close(tenantId, input),
          refused: true,
        };
      }
    }
    const key = `${input.orderRef}:${input.attempt}`;
    const known = await this.client.findByKey(tenantId, key);
    if (!known) {
      // The owner's request may still be on its way to payment-api: only a cancel, or the job after its wait,
      // closes the key.
      return {
        payment:
          mode === 'cancel' || mode === 'reconcile'
            ? await this.client.close(tenantId, input)
            : null,
      };
    }
    if (!isInFlight(known)) return { payment: known };
    if (mode === 'sync')
      return { payment: await this.client.sync(tenantId, known.id) };
    if (mode === 'cancel') {
      try {
        return {
          payment: await this.client.cancelPending(
            tenantId,
            known.id,
            input.actorRef,
          ),
        };
      } catch (error) {
        // The payer paid first: the purchase is paid, not cancelled.
        if (error instanceof PaymentApiError && error.code === 'already_paid')
          return { payment: await this.client.get(tenantId, known.id) };
        throw error;
      }
    }
    return { payment: known };
  }
}

/** How a purchase ends on a payment that will never be paid. */
function closedStatusOf(payment: Payment): ClosedStatus {
  if (payment.status === 'expired') return 'expired';
  if (payment.status === 'failed') return 'failed';
  return 'cancelled';
}

/** payment-api's paid time when it is between the purchase and now; else now (never a time from the future). */
function paidAtOf(payment: Payment, createdAt: Date): Date {
  const now = new Date();
  const at = payment.paidAt ? new Date(payment.paidAt) : null;
  return at && at >= createdAt && at <= now ? at : now;
}
