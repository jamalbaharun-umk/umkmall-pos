import { Analytics } from '../analytics/analytics';
import { createHash } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lt,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  AGENT_LABEL,
  HELPER_LABEL,
  discountApprovals,
  FINAL_SALE_STATUSES,
  members,
  paymentMethods,
  receivables,
  products,
  saleLines,
  saleLineItems,
  saleLineOptions,
  sales,
  saleVoids,
  salesSettings,
  staff,
  storeProfiles,
  helperSessions,
  tenants,
  isStocked,
  type OjolApp,
  type OrderType,
} from '../db/schema';
import {
  offeredOrderTypes,
  queueLabel,
  restaurantOf,
  takeQueueNumber,
  type RestaurantSettings,
} from '../restaurant/restaurant';
import { priceLines, type ProductPricing } from '../catalog/pricing';
import { loadPricing } from '../catalog/pricing-store';
import { loadOptionGroups } from '../catalog/options.service';
import { loadBundleItems } from '../catalog/bundles.service';
import { chooseOptions } from './line-options';
import { lineKeyOf } from './sales.schemas';
import {
  BANK_REFUSALS,
  PaymentSync,
  type SaleSettlement,
} from '../payments-client/payment-sync.service';
import {
  isInFlight,
  isOnlineMethod,
  ONLINE_METHODS,
  PaymentApiError,
  paymentMethodCode,
} from '../payments-client/payments.client';
import { SalePayments } from '../payments-client/sale-payment.service';
import { codedError } from '../common/validation';
import { VoidPins } from '../void/void-pin';
import { cashMethodId, cashRounding } from './cash';
import { lockDrawerShift } from '../shifts/cash-ledger';
import { SOLO_OWNER_APPROVAL, soloOwnerSelfApproves } from './solo-discount';
import {
  DISCOUNT_APPROVAL_REQUIRED,
  DISCOUNT_APPROVAL_TTL_SECONDS,
  DISCOUNT_INVALID,
  DISCOUNT_SELF_APPROVAL,
  isSelfApproval,
  lineDiscountOf,
  leavesSomething,
  combinedOf,
  needsApproval,
  priceCutOf,
  withinApproval,
} from './line-discount';
import { saleNumbers, takeNumber } from './numbers';
import { createReceivable } from '../receivables/receivables.controller';
import {
  creditLimitExceeded,
  lockMemberCredit,
  overLimit,
} from '../receivables/credit-limit';
import { isUniqueViolation } from '../staff/http';
import { recordAudit } from '../audit/record';
import { hasPermission } from '../staff/require-permission';
import { StockService, type Tx } from '../stock/stock.service';
import { type LineDraw, RecipeStock } from '../recipes/recipe-stock.service';
import type { PosSession } from '../tenancy/session';
import {
  consumeVoucher,
  evaluateVoucher,
} from '../vouchers/vouchers.controller';
import type {
  DiscountApprovalInput,
  PaidSinceQuery,
  QuoteInput,
  SaleInput,
  SalesQuery,
} from './sales.schemas';

/** `paid-since` answers at most this many sales a page, and its last page's `asOf` is this far behind the clock. */
export const PAID_SINCE_LIMIT = 50;
const PAID_SINCE_OVERLAP_SECONDS = 10;

const isFinalSale = (status: string) =>
  (FINAL_SALE_STATUSES as readonly string[]).includes(status);

const MAX_TOTAL = 1_000_000_000_000; // Rp1 triliun: far above any till, keeps every product in safe-integer range

/** Tax on the amount after discounts (Lakasir flaw 2), rounded half up to whole rupiah. */
export const taxOf = (taxable: number, bps: number) =>
  Number((BigInt(taxable) * BigInt(bps) + 5000n) / 10000n);

export { cashRounding };

/**
 * The one arithmetic of a sale after its lines: tax on the amount after the manual discounts (the lines' and the
 * order's, UMK-1990) AND the voucher (Lakasir flaw 2); only a cash sale is rounded (UMK-1993), after tax, outside
 * `total`. Used by the sale and by its quote.
 */
export function saleAmounts(a: {
  subtotal: number;
  discount: number;
  voucherDiscount: number;
  taxBps: number;
  isCash: boolean;
}) {
  const taxable = a.subtotal - a.discount - a.voucherDiscount;
  const tax = taxOf(taxable, a.taxBps);
  const total = taxable + tax;
  const rounding = a.isCash ? cashRounding(total) : 0;
  return { tax, total, rounding, amountDue: total + rounding };
}

/** Order-independent fingerprint of a sale request (lines sorted by product, then unit; keys sorted). */
export const requestHash = (input: SaleInput) => {
  const order = (l: { productId: string; unit?: string }) =>
    `${l.productId}:${(l.unit ?? '').toLowerCase()}`;
  const lines = [...input.lines].sort((x, y) => (order(x) < order(y) ? -1 : 1));
  // The owner's PIN approves the sale; it is not what the sale is (and a PIN is never fingerprinted into a row).
  const norm = {
    ...input,
    lines,
    note: input.note || undefined,
    ownerPin: undefined,
  };
  const stable = JSON.stringify(norm, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : 1,
          ),
        )
      : v,
  );
  return createHash('sha256').update(stable).digest('hex');
};

/** Sum of a money column, as a JS number. */
const total = (column: AnyPgColumn) =>
  sql<number>`coalesce(sum(${column}), 0)::bigint`.mapWith(Number);

/** A 422 in the shared shape; `field` puts the message on that input (`paid`, `lines.0.qty`). */
const fail = (
  message: string,
  extra: Record<string, unknown> = {},
  field = '_',
) =>
  new UnprocessableEntityException({
    message,
    errors: { [field]: message },
    ...extra,
  });

const conflict = (message: string, field: string) =>
  new ConflictException({ message, errors: { [field]: message } });

/** UMK-2385 RM3: the payment method of ojol orders, the app collects the money. */
export const PLATFORM_METHOD_NAME = 'Aplikasi ojol';

/**
 * UMK-2385 RM3, RM5: the sale's order type and its details. The till's answer is kept as sent, also when the owner
 * turned order types off after a sale was rung up offline (like the buyer source). Without one, a store with order
 * types on takes its starting type (never ojol, which needs the app named), and any other store none.
 */
const orderOf = (
  resto: RestaurantSettings,
  input: {
    orderType?: OrderType;
    ojolApp?: OjolApp;
    ojolRef?: string;
    tableLabel?: string;
  },
) => {
  const offered = offeredOrderTypes(resto);
  const fallback =
    resto.defaultOrderType !== 'ojol' &&
    offered.includes(resto.defaultOrderType)
      ? resto.defaultOrderType
      : (offered.find((t) => t !== 'ojol') ?? null);
  const orderType = input.orderType ?? fallback;
  if (orderType === 'ojol' && !input.ojolApp)
    throw fail('Pilih aplikasi ojol', {}, 'ojolApp');
  if (orderType !== 'ojol' && (input.ojolApp || input.ojolRef))
    throw fail('Aplikasi ojol hanya untuk pesanan ojol', {}, 'ojolApp');
  return {
    orderType,
    ojolApp: input.ojolApp ?? null,
    ojolRef: input.ojolRef ?? null,
    tableLabel: input.tableLabel ?? null,
  };
};

type DiscountRequest = { discountPercent?: number; discountAmount?: number };
const hasDiscount = (l: DiscountRequest) =>
  l.discountPercent !== undefined || l.discountAmount !== undefined;

/** UMK-1990: a line discount needs sales.price_override (403); a client price, by contrast, is silently ignored. */
function assertMayDiscount(s: PosSession, lines: DiscountRequest[]) {
  if (lines.some(hasDiscount) && !hasPermission(s, 'sales.price_override'))
    throw new ForbiddenException({
      message:
        'Anda belum punya izin memberi diskon. Minta admin atau pemilik.',
      code: 'DISCOUNT_FORBIDDEN',
    });
}

/**
 * UMK-1990: each line's discount in rupiah, on its total at the price it is charged (the wholesale tier
 * applied). 422 `DISCOUNT_INVALID` for a discount on a line with a manual price (the manual price replaces the
 * discount, design feature 30) and for one that leaves nothing of the line (100% or more).
 */
function discountsOf(
  lines: (DiscountRequest & { lineTotal: number; overridden: boolean })[],
) {
  return lines.map((l, i) => {
    if (!hasDiscount(l))
      return { discount: 0, discountPercent: null, needsApproval: false };
    const field = `lines.${i}.${l.discountPercent !== undefined ? 'discountPercent' : 'discountAmount'}`;
    if (l.overridden)
      throw codedError(
        DISCOUNT_INVALID,
        field,
        'Harga manual dan diskon tidak bisa dipakai bersama pada satu baris',
      );
    const discount = lineDiscountOf(l.lineTotal, l);
    if (!leavesSomething(discount, l.lineTotal))
      throw codedError(
        DISCOUNT_INVALID,
        field,
        discount > l.lineTotal
          ? 'Diskon melebihi harga baris'
          : 'Diskon 100% tidak diperbolehkan untuk satu baris',
      );
    return {
      discount,
      discountPercent: l.discountPercent ?? null,
      needsApproval: needsApproval(discount, l.lineTotal),
    };
  });
}

/**
 * Ruling 2026-11-26: a manual price (honoured with sales.price_override) is the line's price; below the server's
 * price it is a reduction measured like a line discount (`priceCut` of `listTotal`). A price of Rp0 on a line the
 * server prices above Rp0 is refused (422 `DISCOUNT_INVALID`): no approval covers 100%.
 */
/** UMK-2385: what a line shows of its options and note (the quote, the sale's answer). */
const lineExtras = (q: {
  optionsPrice: number;
  options: {
    optionId: string;
    groupName: string;
    name: string;
    price: number;
  }[];
  note: string | null;
}) => ({
  optionsPrice: q.optionsPrice,
  options: q.options.map((o) => ({
    id: o.optionId,
    groupName: o.groupName,
    name: o.name,
    price: o.price,
  })),
  note: q.note,
});

function manualPriceOf(
  l: { qty: number; price?: number },
  listPrice: number,
  canOverride: boolean,
  index: number,
) {
  const overridden =
    canOverride && l.price !== undefined && l.price !== listPrice;
  const unitPrice = overridden ? l.price! : listPrice;
  const listTotal = listPrice * l.qty;
  const priceCut = overridden ? priceCutOf(listPrice, unitPrice, l.qty) : 0;
  if (priceCut > 0 && priceCut >= listTotal)
    throw codedError(
      DISCOUNT_INVALID,
      `lines.${index}.price`,
      'Harga manual tidak boleh Rp0',
    );
  return {
    overridden,
    unitPrice,
    lineTotal: unitPrice * l.qty,
    listTotal,
    priceCut,
    priceNeedsApproval: priceCut > 0 && needsApproval(priceCut, listTotal),
  };
}

/**
 * Ruling 2026-11-26: the order discount comes off what is left after the line discounts (`base`). More than the base
 * keeps its old refusal; all of it is refused like 100% of a line (`DISCOUNT_INVALID`, owner ruling on PR 72: a Rp0
 * sale by order discount stays refused). Its PIN gate is the sale's combined test (`combinedOf`).
 */
function orderDiscountOf(discount: number, base: number) {
  if (discount > base) throw fail('Diskon melebihi subtotal', {}, 'discount');
  if (discount > 0 && discount === base)
    throw codedError(
      DISCOUNT_INVALID,
      'discount',
      'Diskon 100% tidak diperbolehkan',
    );
  return discount;
}

/** The combined test of a sale's lines and order discount (`combinedOf`), as the sale and its quote compute it. */
function saleCombined(
  lines: {
    listTotal: number;
    priceCut: number;
    discount: number;
    lineApproval: boolean;
  }[],
  orderDiscount: number,
) {
  const cut = (l: (typeof lines)[number]) => l.priceCut + l.discount;
  return combinedOf({
    listSubtotal: lines.reduce((n, l) => n + l.listTotal, 0),
    uncoveredListSubtotal: lines.reduce(
      (n, l) => n + (l.lineApproval ? 0 : l.listTotal),
      0,
    ),
    reduction: lines.reduce((n, l) => n + cut(l), 0) + orderDiscount,
    coveredByLines: lines.reduce(
      (n, l) => n + (l.lineApproval ? cut(l) : 0),
      0,
    ),
  });
}

/** A reduction above 30% and the approval the request names for it (`lockApprovals`). */
type ApprovalWant = {
  key: string;
  scope: 'line' | 'order';
  productId: string | null;
  reduction: number;
  base: number;
  approvalId?: string;
  field: string;
  message: string;
};

const NEEDS_PIN = 'Diskon lebih dari 30% perlu PIN admin';
const TOTAL_NEEDS_PIN =
  'Total potongan lebih dari 30% dari harga normal perlu PIN admin';
const PRICE_NEEDS_PIN =
  'Harga manual lebih dari 30% di bawah harga normal perlu PIN admin';

/**
 * Cash sales (Lakasir SellingService + classic cashier). The server computes every price and total
 * (flaw 3: a client price counts only with `sales.price_override`, cost always stored), every sale
 * is linked to the actor's open shift (flaw 4), stock is drawn in the same transaction under row
 * locks (flaw 8), and `Idempotency-Key` makes a retry return the first sale (flaw 10).
 */
/** UMK-2124: a helper asked for something the restricted till does not do (a kasbon or online method). */
export const HELPER_NOT_ALLOWED = 'helper_not_allowed';

@Injectable()
export class SalesService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly stock: StockService,
    private readonly payments: PaymentSync,
    private readonly salePayments: SalePayments,
    private readonly pins: VoidPins,
    private readonly analytics: Analytics,
    private readonly recipeStock: RecipeStock,
  ) {}

  /**
   * UMK-2162: one sale line of a recipe that deducts on sale. Each ingredient leaves FIFO with ledger reason `sale`
   * and `ref_id` = the sale, so a void puts it back like any sold unit (`StockService.restoreSale`). The caller
   * already locked and checked every ingredient.
   */
  private async drawRecipe(
    tx: Tx,
    s: PosSession,
    saleId: string,
    line: LineDraw,
  ): Promise<{ costTotal: number }> {
    let costTotal = line.undrawnCost;
    for (const d of line.draws) {
      const { costTotal: cost } = await this.stock.consume(tx, {
        tenantId: s.tenantId,
        productId: d.ingredientId,
        qty: d.units,
        refId: saleId,
        actorId: s.actorId,
      });
      costTotal += cost;
    }
    return { costTotal };
  }

  private async byKey(tenantId: string, key: string) {
    const [row] = await this.db
      .select({ id: sales.id, requestHash: sales.requestHash })
      .from(sales)
      .where(and(eq(sales.tenantId, tenantId), eq(sales.idempotencyKey, key)));
    return row;
  }

  /** A replay returns the first sale only for the same request; another body under that key is refused. */
  private async replay(s: PosSession, key: string, hash: string) {
    const prior = await this.byKey(s.tenantId, key);
    if (!prior) return null;
    if (prior.requestHash !== null && prior.requestHash !== hash)
      throw fail('Permintaan berbeda dengan transaksi sebelumnya');
    return this.finish(s, prior.id);
  }

  /**
   * Step 2 (UMK-1991): charge through payment-api and complete the sale. For a sale that is already final
   * (a replay, a kasbon, payment-api off) it only reads the status. A sale still awaiting payment answers
   * 503: the cashier repeats the request with the same Idempotency-Key, or the job finishes it.
   *
   * A PG method (dynamic QRIS, VA) is not paid in this request: the sale is answered `awaiting_payment`
   * with `payment`, which carries what the customer pays with (`checkout`) and until when (`expiresAt`).
   */
  private async finish(s: PosSession, id: string) {
    let refused = false;
    const {
      outcome: status,
      payment,
      refusedCode,
    } = await this.payments
      .settle(s.tenantId, id, 'charge')
      .catch((e: unknown): SaleSettlement => {
        if (!(e instanceof PaymentApiError)) throw e;
        refused = e.kind === 'rejected';
        return { outcome: 'awaiting_payment', payment: null };
      });
    if (
      status === 'awaiting_payment' &&
      payment &&
      isInFlight(payment) &&
      isOnlineMethod(payment.method)
    )
      return {
        ...(await this.get(s, id, true)),
        payment: await this.salePayments.view(s, id, payment),
      };
    if (status === 'awaiting_payment')
      throw new ServiceUnavailableException({
        message: refused
          ? 'Pembayaran belum bisa dicatat. Penjualan menunggu pembayaran dan akan diselesaikan atau dibatalkan otomatis.'
          : 'Layanan pembayaran tidak bisa dihubungi. Penjualan menunggu pembayaran, coba lagi.',
        saleId: id,
        status,
      });
    // UMK-2037: payment-api refused the bank (the check before the sale could not be made, or its banks have
    // changed since). No bill was made; the sale is cancelled with its stock and voucher back.
    // A repeat of a refused sale answers what the first request did (UMK-2055): the code is kept on the sale.
    const code =
      status === 'cancelled'
        ? (refusedCode ?? (await this.refusedCodeOf(s, id)))
        : undefined;
    const bankCode = code && BANK_REFUSALS.has(code) ? code : null;
    if (bankCode)
      throw new UnprocessableEntityException({
        message:
          'Bank tidak bisa dipakai untuk metode ini. Penjualan dibatalkan, pilih bank lalu buat transaksi baru.',
        errors: {
          bank: 'Bank tidak bisa dipakai untuk metode ini',
        },
        saleId: id,
        status,
        code: bankCode,
      });
    if (status === 'cancelled')
      throw new ConflictException({
        message: code
          ? 'Pembayaran online belum aktif untuk toko ini. Penjualan dibatalkan, pilih metode pembayaran lain.'
          : 'Pembayaran gagal dan penjualan ini dibatalkan. Buat transaksi baru.',
        saleId: id,
        status,
        ...(code ? { code } : {}),
      });
    return this.get(s, id, true);
  }

  /**
   * For a repeat of a sale that was cancelled because no bill could be made (`gateway_refused`): the code
   * payment-api refused it with, as stored then (UMK-2055). Never worked out again from today's banks: a list
   * that changed since would answer another refusal than the first request got. Undefined for any other sale,
   * and for one refused before the code was kept (it answers the plain 409).
   */
  private async refusedCodeOf(
    s: PosSession,
    id: string,
  ): Promise<string | undefined> {
    const [sale] = await this.db
      .select({ code: sales.paymentRefusedCode })
      .from(sales)
      .where(and(eq(sales.tenantId, s.tenantId), eq(sales.id, id)));
    return sale?.code ?? undefined;
  }

  async create(s: PosSession, key: string, input: SaleInput) {
    const hash = requestHash(input);
    const prior = await this.replay(s, key, hash);
    if (prior) return prior;
    assertMayDiscount(s, input.lines);
    await this.checkBank(s, input);
    // UMK-2167: the owner's PIN is checked (and a wrong one counted) before the sale's transaction, like every PIN.
    const ownerApproved = input.ownerPin
      ? !!(await this.pins.verifyStoreOwner(
          s.tenantId,
          input.ownerPin,
          s.kind === 'owner' ? 'owner' : 'till',
        ))
      : false;
    let created: Awaited<ReturnType<SalesService['insert']>>;
    try {
      created = await this.db.transaction((tx) =>
        this.insert(tx, s, key, input, hash, ownerApproved),
      );
    } catch (e) {
      // A concurrent request with the same key won: return its sale (same body only). It may have won the
      // unique index, or committed first while this one waited on a lock and then found what it took gone
      // (the discount approval used, the stock sold): a refusal is answered only when no such sale exists.
      if (isUniqueViolation(e) || e instanceof HttpException) {
        const winner = await this.replay(s, key, hash);
        if (winner) return winner;
      }
      throw e;
    }
    // UMK-1960: only the request that wrote the sale reports it (a replay returned above).
    if (created.completed)
      this.analytics.saleCompleted(s.tenantId, created.id, 'at_once');
    // A kasbon's down payment is a payment of its own (order reference `<receivableId>:1`).
    const { downPaymentId } = created;
    if (downPaymentId)
      await this.payments.afterCommit('receivable_payment', downPaymentId, () =>
        this.payments.recordReceivablePayment(s.tenantId, downPaymentId),
      );
    return this.finish(s, created.id);
  }

  /**
   * UMK-2037: a sale with an online method that needs a bank (a virtual account) names one of the method's
   * banks, and any other sale names none: 422 on `bank`, before anything is written or taken. The banks are
   * payment-api's (the adapter declares them), asked here, outside the sale's transaction. When payment-api
   * gives no answer the sale goes on as it would without this check, and payment-api's own check of the
   * charge decides (`BANK_REFUSALS`: the sale is cancelled at once, 422).
   */
  private async checkBank(s: PosSession, input: SaleInput) {
    const noBank = () =>
      fail('Metode pembayaran ini tidak memakai bank', {}, 'bank');
    // No method chosen is Tunai. A method that does not exist is reported by the sale's transaction.
    const [method] = input.paymentMethodId
      ? await this.db
          .select({
            isCash: paymentMethods.isCash,
            isDebit: paymentMethods.isDebit,
            isWallet: paymentMethods.isWallet,
            isOnline: paymentMethods.isOnline,
            gatewayMethod: paymentMethods.gatewayMethod,
          })
          .from(paymentMethods)
          .where(
            and(
              eq(paymentMethods.tenantId, s.tenantId),
              eq(paymentMethods.id, input.paymentMethodId),
              isNull(paymentMethods.deletedAt),
            ),
          )
      : [];
    if (!method?.isOnline) {
      if (input.bank !== undefined) throw noBank();
      return;
    }
    const code = paymentMethodCode(method);
    // Online where it must not be sold, or a gateway method this version does not know: the transaction
    // refuses the sale itself.
    if (!isOnlineMethod(code) || !this.payments.onlineEnabled) return;
    const banks = await this.payments.banksOf(s.tenantId, code);
    if (banks === null) return;
    if (banks.length === 0) {
      if (input.bank !== undefined) throw noBank();
      return;
    }
    if (input.bank === undefined)
      throw fail('Pilih bank untuk virtual account', { banks }, 'bank');
    if (!banks.some((b) => b.code === input.bank))
      throw fail('Bank tidak tersedia untuk metode ini', { banks }, 'bank');
  }

  private async insert(
    tx: Tx,
    s: PosSession,
    key: string,
    input: SaleInput,
    hash: string,
    ownerApproved = false,
  ): Promise<{ id: string; downPaymentId: string | null; completed: boolean }> {
    // The shift row lock serializes this actor's sales with closing the shift. A solo owner's first sale
    // opens the shift here, in this transaction (UMK-2120).
    const shift = await lockDrawerShift(tx, s, 'sale');
    if (!shift) throw fail('Buka kasir dulu sebelum berjualan');

    const resto = await restaurantOf(tx, s.tenantId);
    const order = orderOf(resto, input);
    const { byId, priced } = await this.price(
      tx,
      s.tenantId,
      input.lines,
      input.memberId,
      order.orderType === 'ojol',
    );
    const canOverride = hasPermission(s, 'sales.price_override');
    const lines = input.lines.map((l, i) => {
      const p = byId.get(l.productId)!;
      const q = priced[i];
      // A client price replaces the price of the line's unit, and only with the permission.
      const { overridden, unitPrice, listTotal, priceCut, priceNeedsApproval } =
        manualPriceOf(l, q.listPrice, canOverride, i);
      return {
        productId: p.id,
        name: p.name,
        qty: l.qty,
        unit: q.unit,
        unitQty: q.unitQty,
        baseQty: q.baseQty,
        normalUnitPrice: q.normalUnitPrice,
        // Owner ruling 2026-11-25: a manual price is not wholesale. The tier is not recorded on an
        // overridden line (no "Harga grosir", no savings); `listPrice` stays the server's price and
        // `normalUnitPrice` the unit's. The line's base quantity counted toward the product's total.
        appliedTierMinQty: overridden ? null : (q.appliedTier?.minQty ?? null),
        listPrice: q.listPrice,
        optionsPrice: q.optionsPrice,
        options: q.options,
        note: q.note,
        unitPrice,
        lineTotal: unitPrice * l.qty,
        listTotal,
        priceCut,
        priceNeedsApproval,
        priceOverriddenBy: overridden ? s.actorId : null,
        overridden,
        index: i,
      };
    });
    const subtotal = lines.reduce((n, l) => n + l.lineTotal, 0);
    if (subtotal > MAX_TOTAL) throw fail('Total terlalu besar', {}, 'lines');
    // UMK-1990: line discounts first (on the tier price), then the order discount, then the voucher on what is
    // left, then tax (saleAmounts). `assertMayDiscount` already refused a line discount without the permission.
    const discounts = discountsOf(
      lines.map((l) => ({ ...input.lines[l.index], ...l })),
    );
    const lineDiscount = discounts.reduce((n, d) => n + d.discount, 0);
    const orderDiscount = orderDiscountOf(
      canOverride ? (input.discount ?? 0) : 0,
      subtotal - lineDiscount,
    );
    // Ruling 2026-11-26: every manual reduction above 30% names a PIN approval: a line discount's or a manual
    // price's above 30% of its line (a line approval), and the sale's combined reduction above 30% of the list
    // subtotal (an order approval, PR 72 ruling), all taken under one lock in this transaction.
    const wants: ApprovalWant[] = lines.flatMap((l, i): ApprovalWant[] => {
      const line = {
        key: `line:${i}`,
        scope: 'line' as const,
        productId: l.productId,
        approvalId: input.lines[i].discountApprovalId,
        field: `lines.${i}.discountApprovalId`,
      };
      if (discounts[i].needsApproval)
        return [
          {
            ...line,
            reduction: discounts[i].discount,
            base: l.lineTotal,
            message: NEEDS_PIN,
          },
        ];
      if (l.priceNeedsApproval)
        return [
          {
            ...line,
            reduction: l.priceCut,
            base: l.listTotal,
            message: PRICE_NEEDS_PIN,
          },
        ];
      return [];
    });
    const combined = saleCombined(
      lines.map((l, i) => ({
        listTotal: l.listTotal,
        priceCut: l.priceCut,
        discount: discounts[i].discount,
        lineApproval: wants.some((w) => w.key === `line:${i}`),
      })),
      orderDiscount,
    );
    if (combined.needsApproval)
      wants.push({
        key: 'order',
        scope: 'order',
        productId: null,
        reduction: combined.reduction,
        base: combined.listSubtotal,
        approvalId: input.discountApprovalId,
        field: 'discountApprovalId',
        message: TOTAL_NEEDS_PIN,
      });
    // UMK-2123: a solo owner's own reduction needs no second person's PIN (nobody else exists to approve); it is
    // recorded as approved by the owner, with `approval: 'solo_owner'` in the audit. Decided here, never by the client.
    const soloOwner = wants.length > 0 && (await soloOwnerSelfApproves(tx, s));
    const approvals = soloOwner
      ? new Map<string, { id: string; approverId: string }>()
      : await this.lockApprovals(tx, s, wants);
    const approved = new Map<string, { approverId: string }>(
      soloOwner
        ? wants.map((w) => [w.key, { approverId: s.actorId }])
        : approvals,
    );
    const approvalVia = soloOwner ? { approval: SOLO_OWNER_APPROVAL } : {};
    const orderApproval = approved.get('order');
    const discount = lineDiscount + orderDiscount;
    // U7: validated before anything is taken (Lakasir flaw 1); quota is consumed below, in this transaction.
    const voucher = input.voucherCode
      ? await evaluateVoucher(
          tx,
          s.tenantId,
          input.voucherCode,
          subtotal - discount,
        )
      : null;
    const voucherDiscount = voucher?.discount ?? 0;
    const memberId = input.memberId
      ? await this.memberOf(tx, s.tenantId, input.memberId)
      : null;
    // UMK-2385 RM3 (design 76): an ojol order is paid through the app ("Aplikasi ojol"), never by a method the till
    // picks; and that method pays ojol orders only.
    if (order.orderType === 'ojol' && input.paymentMethodId !== undefined)
      throw fail(
        'Pesanan ojol dibayar lewat aplikasi, tanpa memilih cara bayar',
        {},
        'paymentMethodId',
      );
    const method =
      order.orderType === 'ojol'
        ? await this.platformMethod(tx, s.tenantId)
        : await this.methodOf(tx, s.tenantId, input.paymentMethodId);
    if (method.isPlatform && order.orderType !== 'ojol')
      throw fail('Metode ini hanya untuk pesanan ojol', {}, 'paymentMethodId');

    // UMK-1991: with payment-api on, a sale that takes a payment waits for it (step 2 completes it).
    // A kasbon sale takes none (its down payment is recorded apart) and completes here, and so does an ojol
    // order: the app collected the money, nothing is charged at the till.
    const charged =
      this.payments.enabled && !method.isCredit && !method.isPlatform;
    // One row per store: the sale's number and the tax rate, in one statement. A sale that completes in
    // this transaction takes its receipt number now; one that waits for its payment takes a hold number,
    // and its receipt number when it is completed (UMK-2038: a cancelled sale leaves no gap).
    const settings = await takeNumber(
      tx,
      s.tenantId,
      charged ? 'hold' : 'receipt',
    );
    // A kasbon and every non-cash method owe the exact total; cash owes the rounded amount due.
    const { tax, total, rounding, amountDue } = saleAmounts({
      subtotal,
      discount,
      voucherDiscount,
      taxBps: settings.taxBps,
      isCash: method.isCash,
    });
    if (s.kind === 'helper' && (method.isCredit || method.isOnline))
      // UMK-2124 (design 42): a helper sells for cash, debit or the store's QRIS only. Kasbon needs a member and
      // the owner's word; an online payment needs the waiting screen, which the restricted till does not have.
      throw new ForbiddenException({
        message:
          'Mode pembantu hanya menerima tunai, kartu debit, atau QRIS toko.',
        code: HELPER_NOT_ALLOWED,
      });
    let credit: { dueDays: number; limitApproval: string | null } | null = null;
    if (!method.isCredit && input.dueDays !== undefined)
      throw fail('Jatuh tempo hanya untuk kasbon', {}, 'dueDays');
    if (!method.isDebit && input.edcApprovalCode !== undefined)
      throw fail(
        'Kode persetujuan EDC hanya untuk kartu debit atau kredit',
        {},
        'edcApprovalCode',
      );
    if (method.isCredit) {
      // Kasbon: the rest becomes the member's receivable; paid may be 0.
      if (!memberId) throw fail('Pilih member untuk kasbon', {}, 'memberId');
      if (input.paid >= total)
        throw fail('Kasbon harus menyisakan sisa tagihan', { total }, 'paid');
      // UMK-2167: past the customer's limit only with the owner's PIN, or when the solo owner rings it up.
      const c = await lockMemberCredit(tx, s.tenantId, memberId);
      const amount = total - input.paid;
      let limitApproval: string | null = null;
      if (overLimit(c, amount)) {
        if (await soloOwnerSelfApproves(tx, s))
          limitApproval = SOLO_OWNER_APPROVAL;
        else if (ownerApproved) limitApproval = 'owner_pin';
        else throw creditLimitExceeded(c, amount);
      }
      credit = { dueDays: input.dueDays ?? c.defaultDueDays, limitApproval };
    } else if (method.isCash) {
      if (input.paid < amountDue)
        throw fail(
          'Uang dibayar kurang dari jumlah yang harus dibayar',
          { total, rounding, amountDue },
          'paid',
        );
    } else if (method.isOnline && s.kind === 'agent') {
      // UMK-1981: UMKMall's agent records no online sale yet (nothing relays the QR to the customer, and a sale
      // left awaiting payment would block closing the owner's shift).
      throw fail(
        'Metode pembayaran online belum bisa dipakai lewat agent',
        {},
        'paymentMethodId',
      );
    } else if (
      method.isOnline &&
      // Asked again here: a method that exists must not sell where online payments are off (payment-api
      // off, production, NODE_ENV unset), nor with a gateway method this version does not know: such a
      // sale would wait for a payment nothing can ask for.
      (!this.payments.onlineEnabled || paymentMethodCode(method) === null)
    ) {
      throw fail(
        'Metode pembayaran online belum bisa dipakai',
        {},
        'paymentMethodId',
      );
    } else if (!method.isPlatform && input.paid !== total) {
      throw fail(
        'Pembayaran non-tunai harus sama dengan total',
        { total },
        'paid',
      );
    }
    if (voucher) await consumeVoucher(tx, s.tenantId, voucher.id);
    // RM5: a sale that completes now takes its queue number now; one that waits takes it when it completes.
    const queue = charged ? null : await takeQueueNumber(tx, s.tenantId);
    // The app paid the total; whatever the till sent as paid is not money that came in.
    const paid = method.isPlatform ? total : input.paid;

    const overrideBy =
      discount > 0 || lines.some((l) => l.priceOverriddenBy) ? s.actorId : null;
    // Inserting the sale claims the idempotency key: a concurrent duplicate fails here and rolls back.
    const [sale] = await tx
      .insert(sales)
      .values({
        tenantId: s.tenantId,
        number: charged ? null : settings.number,
        holdNumber: charged ? settings.number : null,
        holdDay: charged ? settings.day : null,
        completedAt: charged ? null : sql`clock_timestamp()`,
        // V3-08: the till's answer follows its receipt. The till asks only while the store has it on, so a sale rung up
        // offline keeps its answer even when the owner turned the setting off before it was sent (g68-03). An agent's
        // sale never carries one.
        buyerSource: s.kind !== 'agent' ? (input.buyerSource ?? null) : null,
        shiftId: shift.id,
        actorId: s.actorId,
        actorKind: s.kind,
        helperSessionId: s.kind === 'helper' ? s.helperSessionId : null,
        paymentMethodId: method.id,
        idempotencyKey: key,
        requestHash: hash,
        subtotal,
        discount,
        lineDiscount,
        memberId,
        voucherId: voucher?.id ?? null,
        voucherDiscount,
        taxBps: settings.taxBps,
        tax,
        total,
        rounding,
        paid,
        change: Math.max(paid - amountDue, 0),
        ...order,
        queueNumber: queue?.queueNumber ?? null,
        queueDay: queue?.queueDay ?? null,
        costTotal: 0,
        overrideBy,
        discountApprovedBy: orderApproval?.approverId ?? null,
        note: input.note || null,
        status: charged ? 'awaiting_payment' : 'completed',
        // Fixed now: a later edit of the method's kind does not change what this sale is charged as.
        paymentMethodCode: charged ? paymentMethodCode(method) : null,
        // UMK-2037: checked before this transaction (`checkBank`); only a PG sale keeps one.
        paymentBank: charged && method.isOnline ? (input.bank ?? null) : null,
        edcApprovalCode:
          'edcApprovalCode' in input ? (input.edcApprovalCode ?? null) : null,
      })
      .returning({ id: sales.id });
    // Each PIN approval is used once: taken by this sale (rolled back with it when it fails).
    if (approvals.size)
      await tx
        .update(discountApprovals)
        .set({ usedAt: sql`now()`, saleId: sale.id })
        .where(
          and(
            eq(discountApprovals.tenantId, s.tenantId),
            inArray(
              discountApprovals.id,
              [...approvals.values()].map((a) => a.id),
            ),
          ),
        );
    // UMK-2171 (design 64): what UMKMall's agent rang up shows in Log aktivitas as "Asisten UMKMall".
    if (s.kind === 'agent')
      await recordAudit(tx, s, 'agent_sale', {
        target: {
          type: 'sale',
          id: sale.id,
          label: charged ? undefined : `#${settings.number}`,
        },
        details: { saleId: sale.id, total },
      });
    if (orderApproval)
      await recordAudit(tx, s, 'discount_approval', {
        target: { type: 'sale', id: sale.id },
        details: {
          saleId: sale.id,
          scope: 'order',
          discount: orderDiscount,
          reduction: combined.reduction,
          listSubtotal: combined.listSubtotal,
          approvedBy: orderApproval.approverId,
          ...approvalVia,
        },
      });

    // UMK-2162 (design 66): a line whose recipe deducts on sale draws its ingredients instead of the product. Each
    // drawn ingredient is checked against its whole need in this sale and locked first, in id order, before any
    // product is drawn; an ingredient without stock yet is not drawn ("stok belum diisi" still sells).
    // UMK-2385 RM1b, RM4: what a line uses besides its product: a paket's fixed items, and the product an option names
    // (an ingredient, or the menu item of a paket's slot), in base units for the whole line. Each is drawn like a line
    // of its own (its recipe or its stock) and costed to the line it belongs to; a paket has no stock of its own.
    const bundleItemsOf = await loadBundleItems(
      tx,
      s.tenantId,
      lines
        .filter((l) => byId.get(l.productId)!.type === 'bundle')
        .map((l) => l.productId),
    );
    type Unit = {
      index: number;
      parent: number;
      productId: string;
      name: string;
      type: string;
      baseQty: number;
    };
    const extras: Unit[] = [];
    for (const l of lines) {
      const add = (
        productId: string,
        name: string,
        type: string,
        units: number,
      ) =>
        extras.push({
          index: lines.length + extras.length,
          parent: l.index,
          productId,
          name,
          type,
          baseQty: units * l.baseQty,
        });
      for (const item of bundleItemsOf.get(l.productId) ?? [])
        add(item.productId, item.name, item.type, item.qty);
      for (const o of l.options)
        if (o.productId)
          add(
            o.productId,
            o.productName ?? o.name,
            o.productType ?? 'non_stock',
            o.productQty,
          );
    }
    const units: Unit[] = [
      ...lines.map((l) => ({
        index: l.index,
        parent: l.index,
        productId: l.productId,
        name: l.name,
        type: byId.get(l.productId)!.type,
        baseQty: l.baseQty,
      })),
      ...extras,
    ];

    // UMK-2162 (design 66): a line whose recipe deducts on sale draws its ingredients instead of the product. Each
    // drawn ingredient is checked against its whole need in this sale and locked first, in id order, before any
    // product is drawn; an ingredient without stock yet is not drawn ("stok belum diisi" still sells).
    const recipePlan = await this.recipeStock.planSale(
      tx,
      s.tenantId,
      units.map((u) => ({
        index: u.index,
        productId: u.productId,
        baseQty: u.baseQty,
      })),
    );
    const parentOf = new Map(units.map((u) => [u.index, u.parent]));
    const recipeDraws = new Map(recipePlan.lines.map((d) => [d.index, d]));
    const ingredientNeed = new Map<string, { units: number; index: number }>();
    for (const d of recipePlan.lines)
      for (const x of d.draws) {
        const n = ingredientNeed.get(x.ingredientId);
        ingredientNeed.set(x.ingredientId, {
          units: (n?.units ?? 0) + x.units,
          index: n?.index ?? parentOf.get(d.index)!,
        });
      }
    // One pass in id order over the drawn ingredients AND the products sold from their own stock, so a sale that
    // sells an ingredient directly and one that draws it through a recipe lock in the same order (no deadlock). A
    // product's own check stays below; its lock is already held then.
    const ownStock = recipePlan.lines.length
      ? units.filter((u) => !recipeDraws.has(u.index)).map((u) => u.productId)
      : [];
    for (const id of [
      ...new Set([...ingredientNeed.keys(), ...ownStock]),
    ].sort()) {
      const available = await this.stock.lockedOnHand(tx, s.tenantId, id);
      const need = ingredientNeed.get(id);
      if (!need) continue;
      const { units: needUnits, index } = need;
      if (available < needUnits) {
        const ing = recipePlan.ingredients.get(id)!;
        throw fail(
          `${ing.name} tinggal ${available} ${ing.unit}, penjualan ini butuh ${needUnits} ${ing.unit}`,
          {
            code: 'INGREDIENT_SHORT',
            productId: id,
            ingredient: ing.name,
            unit: ing.unit,
            available,
            needed: needUnits,
          },
          `lines.${index}.qty`,
        );
      }
    }

    let costTotal = 0;
    // Product-id order: two multi-item sales lock batches in the same order (no deadlock).
    const ordered = [...units].sort((x, y) =>
      x.productId < y.productId ? -1 : x.productId > y.productId ? 1 : 0,
    );
    // UMK-1985: a product on several lines (pcs + dus), or in a paket too, is checked once against its whole draw in
    // base units, so the refusal names what is really left, before any of its lines draws.
    const needed = new Map<string, number>();
    for (const u of ordered)
      needed.set(u.productId, (needed.get(u.productId) ?? 0) + u.baseQty);
    const checked = new Set<string>();
    // The cost each line carries: its own draw plus what its paket items and option products drew.
    const lineCost = new Map<number, number>();
    for (const u of ordered) {
      const recipe = recipeDraws.get(u.index);
      if (
        !recipe &&
        isStocked(u.type) &&
        needed.get(u.productId) !== u.baseQty &&
        !checked.has(u.productId)
      ) {
        checked.add(u.productId);
        const available = await this.stock.lockedOnHand(
          tx,
          s.tenantId,
          u.productId,
        );
        if (available < needed.get(u.productId)!)
          throw fail(
            `Stok ${u.name} tidak cukup (sisa ${available})`,
            { productId: u.productId, available },
            `lines.${u.parent}.qty`,
          );
      }
      // Stock is kept in base units: 1 dus of 24 draws 24, and its FIFO cost is the line's cost. A deducting recipe's
      // line costs what its ingredients drew FIFO plus the known cost of those not drawn. A paket costs its contents.
      const { costTotal: cost } = recipe
        ? await this.drawRecipe(tx, s, sale.id, recipe)
        : u.type === 'bundle'
          ? { costTotal: 0 }
          : await this.stock
              .consume(tx, {
                tenantId: s.tenantId,
                productId: u.productId,
                qty: u.baseQty,
                refId: sale.id,
                actorId: s.actorId,
              })
              .catch((e: unknown) => {
                // "Stok Es Teh Manis tidak cukup (sisa 2)", on that line's qty.
                if (e instanceof UnprocessableEntityException) {
                  const body = e.getResponse() as { message: string } & Record<
                    string,
                    unknown
                  >;
                  throw fail(body.message, body, `lines.${u.parent}.qty`);
                }
                throw e;
              });
      lineCost.set(u.parent, (lineCost.get(u.parent) ?? 0) + cost);
      costTotal += cost;
    }
    for (const l of lines) {
      const cost = lineCost.get(l.index) ?? 0;
      const [line] = await tx
        .insert(saleLines)
        .values({
          tenantId: s.tenantId,
          saleId: sale.id,
          productId: l.productId,
          name: l.name,
          qty: l.qty,
          unit: l.unit,
          unitQty: l.unitQty,
          normalUnitPrice: l.normalUnitPrice,
          appliedTierMinQty: l.appliedTierMinQty,
          listPrice: l.listPrice,
          unitPrice: l.unitPrice,
          lineTotal: l.lineTotal,
          priceOverriddenBy: l.priceOverriddenBy,
          discount: discounts[l.index].discount,
          discountPercent: discounts[l.index].discountPercent,
          discountApprovedBy:
            approved.get(`line:${l.index}`)?.approverId ?? null,
          costTotal: cost,
          note: l.note,
          optionsPrice: l.optionsPrice,
        })
        .returning({ id: saleLines.id });
      if (l.options.length)
        await tx.insert(saleLineOptions).values(
          l.options.map((o, position) => ({
            tenantId: s.tenantId,
            saleId: sale.id,
            saleLineId: line.id,
            optionId: o.optionId,
            groupName: o.groupName,
            name: o.name,
            price: o.price,
            position,
            productId: o.productId,
            productQty: o.productId ? o.productQty * l.baseQty : null,
          })),
        );
      const items = bundleItemsOf.get(l.productId) ?? [];
      if (items.length)
        await tx.insert(saleLineItems).values(
          items.map((item, position) => ({
            tenantId: s.tenantId,
            saleId: sale.id,
            saleLineId: line.id,
            productId: item.productId,
            name: item.name,
            qty: item.qty * l.baseQty,
            position,
          })),
        );
      const approval = approved.get(`line:${l.index}`);
      if (approval)
        await recordAudit(tx, s, 'discount_approval', {
          target: { type: 'product', id: l.productId, label: l.name },
          details: {
            saleId: sale.id,
            productId: l.productId,
            discount: discounts[l.index].discount,
            discountPercent: discounts[l.index].discountPercent,
            ...(l.priceCut ? { priceCut: l.priceCut } : {}),
            approvedBy: approval.approverId,
            ...approvalVia,
          },
        });
      if (l.priceOverriddenBy)
        await recordAudit(tx, s, 'price_override', {
          target: { type: 'product', id: l.productId, label: l.name },
          details: {
            saleId: sale.id,
            productId: l.productId,
            qty: l.qty,
            listPrice: l.listPrice,
            unitPrice: l.unitPrice,
          },
        });
    }
    await tx.update(sales).set({ costTotal }).where(eq(sales.id, sale.id));
    const downPaymentId = method.isCredit
      ? await createReceivable(tx, s, {
          id: sale.id,
          memberId: memberId!,
          total,
          paid: input.paid,
          cashMethodId: await cashMethodId(tx, s.tenantId),
          recordInPaymentApi: this.payments.enabled,
          dueDays: credit!.dueDays,
        })
      : null;
    if (credit?.limitApproval)
      await recordAudit(tx, s, 'kasbon_limit_approval', {
        target: { type: 'sale', id: sale.id },
        details: {
          saleId: sale.id,
          memberId,
          amount: total - input.paid,
          approval: credit.limitApproval,
        },
      });
    return { id: sale.id, downPaymentId, completed: !charged };
  }

  /**
   * UMK-1990: the PIN approval of every reduction above 30% (a line discount, a manual price, the order discount,
   * ruling 2026-11-26), locked for this transaction. The approval must be this store's, asked by this actor, of the
   * same scope (a line's for the line's product; the order's has none), unused, unexpired, and cover the reduction
   * (its share, `max_bps`, and its rupiah, `max_amount` when set). One approval serves one want: an id named twice
   * in a sale (one product on a `pcs` and a `dus` line) is refused on the second, before it is read (`used_at` is
   * set only after this loop). 422 `DISCOUNT_APPROVAL_REQUIRED` otherwise. An approval named where none is needed
   * is left unused.
   */
  private async lockApprovals(tx: Tx, s: PosSession, wants: ApprovalWant[]) {
    const taken = new Map<string, { id: string; approverId: string }>();
    const named = new Set<string>();
    for (const w of wants) {
      const refuse = (message: string) =>
        codedError(DISCOUNT_APPROVAL_REQUIRED, w.field, message);
      if (!w.approvalId) throw refuse(w.message);
      if (named.has(w.approvalId.toLowerCase()))
        throw refuse(
          'Satu persetujuan hanya untuk satu diskon. Minta PIN admin untuk baris ini.',
        );
      named.add(w.approvalId.toLowerCase());
      const [a] = await tx
        .select({
          id: discountApprovals.id,
          approverId: discountApprovals.approverId,
          maxBps: discountApprovals.maxBps,
          maxAmount: discountApprovals.maxAmount,
        })
        .from(discountApprovals)
        .where(
          and(
            eq(discountApprovals.tenantId, s.tenantId),
            eq(discountApprovals.id, w.approvalId),
            eq(discountApprovals.actorId, s.actorId),
            eq(discountApprovals.scope, w.scope),
            w.productId === null
              ? isNull(discountApprovals.productId)
              : eq(discountApprovals.productId, w.productId),
            isNull(discountApprovals.usedAt),
            sql`${discountApprovals.expiresAt} > now()`,
          ),
        )
        .for('update');
      if (!a || [...taken.values()].some((t) => t.id === a.id))
        throw refuse(
          'Persetujuan diskon tidak berlaku lagi. Minta PIN admin sekali lagi.',
        );
      if (
        !withinApproval(w.reduction, w.base, a.maxBps) ||
        (a.maxAmount !== null && w.reduction > a.maxAmount)
      )
        throw refuse(
          'Diskon lebih besar dari yang disetujui. Minta PIN admin sekali lagi.',
        );
      taken.set(w.key, { id: a.id, approverId: a.approverId });
    }
    return taken;
  }

  /**
   * UMK-1990: `POST /sales/discount-approvals`. The approver (the owner or staff holding sales.price_override)
   * types their own PIN on the till; the void PIN, with its count and lock. Answers the approval the sale names
   * on its line. The product must be a live product of this store. The approver is a second person: a cashier
   * naming themself is refused before the PIN is checked (no attempt counted); only the owner may confirm their
   * own discount with their PIN.
   */
  async approveDiscount(s: PosSession, input: DiscountApprovalInput) {
    if (isSelfApproval(s, input.approverId))
      throw codedError(
        DISCOUNT_SELF_APPROVAL,
        'approverId',
        'Diskon ini harus disetujui admin lain atau pemilik',
      );
    // An order approval (ruling 2026-11-26) has no product; a line's names a live product of this store.
    const [product] =
      input.scope === 'order'
        ? [null]
        : await this.db
            .select({ id: products.id })
            .from(products)
            .where(
              and(
                eq(products.tenantId, s.tenantId),
                eq(products.id, input.productId!),
                isNull(products.deletedAt),
              ),
            );
    if (product === undefined)
      throw fail('Produk tidak ditemukan', {}, 'productId');
    const approver = await this.pins.verify(
      s.tenantId,
      input.approverId,
      input.pin,
      'sales.price_override',
    );
    const [row] = await this.db
      .insert(discountApprovals)
      .values({
        tenantId: s.tenantId,
        actorId: s.actorId,
        approverId: approver.id,
        approverKind: approver.kind,
        scope: input.scope,
        productId: product?.id ?? null,
        maxBps: input.maxBps,
        maxAmount: input.maxAmount ?? null,
        expiresAt: sql`now() + make_interval(secs => ${DISCOUNT_APPROVAL_TTL_SECONDS})`,
      })
      .returning({
        id: discountApprovals.id,
        scope: discountApprovals.scope,
        maxBps: discountApprovals.maxBps,
        maxAmount: discountApprovals.maxAmount,
        expiresAt: discountApprovals.expiresAt,
      });
    return { ...row, approver: { id: approver.id, name: approver.name } };
  }

  /**
   * UMK-1990: who may approve a line discount above 30% by PIN (holders of sales.price_override), never the
   * asking cashier themself; the owner sees themself.
   */
  async discountApprovers(s: PosSession) {
    const all = await this.pins.approvers(s.tenantId, 'sales.price_override');
    return all.filter((a) => !isSelfApproval(s, a.id));
  }

  /**
   * UMK-1985: the live, active products of a cart and the server's price of every line (unit and wholesale
   * tier, catalog/pricing.ts). 422 on an unknown product, an unknown unit, or a product and unit named twice.
   */
  private async price(
    db: Db | Tx,
    tenantId: string,
    lines: {
      productId: string;
      qty: number;
      unit?: string;
      options?: string[];
      note?: string;
    }[],
    memberId?: string,
    ojol = false,
  ) {
    const wholesale = await this.isWholesale(db, tenantId, memberId);
    const ids = [...new Set(lines.map((l) => l.productId))];
    const [rows, pricing, allGroups, resto] = await Promise.all([
      db
        .select({
          id: products.id,
          name: products.name,
          type: products.type,
          unit: products.unit,
          sellingPrice: products.sellingPrice,
          ojolPrice: products.ojolPrice,
        })
        .from(products)
        .where(
          and(
            eq(products.tenantId, tenantId),
            inArray(products.id, ids),
            isNull(products.deletedAt),
            eq(products.isActive, true),
            // UMK-2125: an ingredient is never sold; it answers like an unknown product.
            ne(products.type, 'ingredient'),
          ),
        ),
      loadPricing(db, tenantId, ids),
      loadOptionGroups(db, tenantId, ids),
      restaurantOf(db, tenantId),
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    // Design 74: with "Pilihan menu" off (or the mode off) the till does not ask, so a menu item's groups are not
    // required; options sent anyway (a sale rung up offline while it was on) are still taken and priced, never refused.
    // A paket's slots are always required: they say what the paket holds.
    const menuOn = resto.enabled && resto.menuOptions;
    const optionGroups = allGroups;
    const missing = ids.filter((pid) => !byId.has(pid));
    if (missing.length)
      throw fail(
        'Produk tidak ditemukan atau tidak aktif',
        { productIds: missing },
        `lines.${lines.findIndex((l) => l.productId === missing[0])}.productId`,
      );
    const pricingOf = (id: string): ProductPricing => {
      const p = byId.get(id)!;
      const extra = pricing.get(id);
      // UMK-2385 RM3: an ojol order sells the base unit at the product's ojol price, without wholesale tiers (one
      // price for every ojol app). Another unit (a dus) keeps its own price.
      const ojolPrice = ojol ? p.ojolPrice : null;
      return {
        unit: p.unit,
        sellingPrice: ojolPrice ?? p.sellingPrice,
        units: extra?.units ?? [],
        tiers: ojolPrice !== null ? [] : (extra?.tiers ?? []),
      };
    };
    const priced = priceLines(lines, pricingOf, { wholesale });
    const seen = new Set<string>();
    const complete = priced.map((q, i) => {
      if (!q)
        throw fail(
          'Satuan tidak ditemukan untuk produk ini',
          {},
          `lines.${i}.unit`,
        );
      // "pcs" and no unit at all are the same line; different options or notes are different lines (UMK-2385).
      const key = lineKeyOf(lines[i], q.unit);
      if (seen.has(key))
        throw fail('Satu produk dan satuan cukup satu baris', {}, 'lines');
      seen.add(key);
      // UMK-2385 RM1: the options' price is part of the line's unit price (after any wholesale tier), so the line's
      // total, discounts and tax take it like any price. `options` is what the receipt prints.
      const { chosen, price } = chooseOptions(
        optionGroups.get(lines[i].productId) ?? [],
        lines[i].options ?? [],
        q.unitQty,
        `lines.${i}.options`,
        menuOn || byId.get(lines[i].productId)?.type === 'bundle',
      );
      return {
        ...q,
        listPrice: q.listPrice + price,
        normalUnitPrice: q.normalUnitPrice + price,
        optionsPrice: price,
        options: chosen,
        note: lines[i].note ?? null,
      };
    });
    return { byId, priced: complete };
  }

  /** a6-18: whether the sale's customer of this store pays wholesale prices (an unknown one is refused later). */
  private async isWholesale(db: Db | Tx, tenantId: string, memberId?: string) {
    if (!memberId) return false;
    const [m] = await db
      .select({ wholesale: members.wholesale })
      .from(members)
      .where(
        and(
          eq(members.tenantId, tenantId),
          eq(members.id, memberId),
          isNull(members.deletedAt),
        ),
      );
    return m?.wholesale === true;
  }

  /**
   * `POST /sales/quote`: what the cart's lines would cost now, with nothing written and no stock check.
   * The cart shows "Harga grosir" from `appliedTier` and "Tambah N lagi" from `nextTier`.
   */
  async quote(s: PosSession, input: QuoteInput) {
    assertMayDiscount(s, input.lines);
    const ojol = input.orderType === 'ojol';
    const { byId, priced } = await this.price(
      this.db,
      s.tenantId,
      input.lines,
      input.memberId,
      ojol,
    );
    // A manual price counts as the sale counts it: with sales.price_override only (ruling 2026-11-26).
    const canOverride = hasPermission(s, 'sales.price_override');
    const manual = input.lines.map((l, i) =>
      manualPriceOf(l, priced[i].listPrice, canOverride, i),
    );
    // UMK-1990: the discount of each line, as the sale computes it (an approval is asked only by the sale).
    const discounts = discountsOf(
      input.lines.map((l, i) => ({
        ...l,
        lineTotal: manual[i].lineTotal,
        overridden: manual[i].overridden,
      })),
    );
    const lines = input.lines.map((l, i) => {
      const q = priced[i];
      const d = discounts[i];
      const m = manual[i];
      if (m.overridden)
        // Owner ruling 2026-11-25: a manual price is not wholesale (no tier, no savings), as the sale records it.
        return {
          productId: l.productId,
          name: byId.get(l.productId)!.name,
          qty: l.qty,
          unit: q.unit,
          unitQty: q.unitQty,
          baseQty: q.baseQty,
          ...lineExtras(q),
          normalUnitPrice: q.normalUnitPrice,
          listPrice: q.listPrice,
          unitPrice: m.unitPrice,
          lineTotal: m.lineTotal,
          manualPrice: true,
          appliedTier: null,
          savings: 0,
          nextTier: null,
          discount: 0,
          discountPercent: null,
          netTotal: m.lineTotal,
          discountNeedsApproval: false,
          // More than 30% below the server's price: the sale must name a PIN approval for it.
          priceNeedsApproval: m.priceNeedsApproval,
        };
      return {
        productId: l.productId,
        name: byId.get(l.productId)!.name,
        qty: l.qty,
        unit: q.unit,
        unitQty: q.unitQty,
        baseQty: q.baseQty,
        ...lineExtras(q),
        normalUnitPrice: q.normalUnitPrice,
        unitPrice: q.listPrice,
        lineTotal: q.listPrice * l.qty,
        appliedTier: q.appliedTier,
        savings: q.savings,
        nextTier: q.nextTier,
        discount: d.discount,
        discountPercent: d.discountPercent,
        netTotal: q.listPrice * l.qty - d.discount,
        // Above 30% of the line: the sale must name a PIN approval for it.
        discountNeedsApproval: d.needsApproval,
        priceNeedsApproval: false,
      };
    });
    const subtotal = lines.reduce((n, l) => n + l.lineTotal, 0);
    if (subtotal > MAX_TOTAL) throw fail('Total terlalu besar', {}, 'lines');
    const lineDiscount = discounts.reduce((n, d) => n + d.discount, 0);
    // The order discount as the sale takes it (ignored without the permission), and the combined test: when the
    // whole reduction not covered by line approvals is above 30% of the list subtotal the sale must name an `order`
    // approval for `totalReduction` (its share of `listSubtotal`, PR 72 ruling).
    const orderDiscount = orderDiscountOf(
      canOverride ? (input.discount ?? 0) : 0,
      subtotal - lineDiscount,
    );
    const combined = saleCombined(
      input.lines.map((_l, i) => ({
        listTotal: manual[i].listTotal,
        priceCut: manual[i].priceCut,
        discount: discounts[i].discount,
        lineApproval:
          discounts[i].needsApproval || manual[i].priceNeedsApproval,
      })),
      orderDiscount,
    );
    const order = { discount: orderDiscount };
    const head = {
      lines,
      subtotal,
      lineDiscount,
      orderDiscount,
      orderDiscountNeedsApproval: combined.needsApproval,
      // UMK-2123: false for a solo owner, whose reductions above 30% need no PIN (the `…NeedsApproval` facts stay).
      discountPinRequired: !(await soloOwnerSelfApproves(this.db, s)),
      listSubtotal: combined.listSubtotal,
      uncoveredListSubtotal: combined.uncoveredListSubtotal,
      totalReduction: combined.reduction,
    };
    if (!input.voucherCode && !input.paymentMethodId && !ojol) return head;
    // UMK-1981: the rest of the sale's arithmetic, as `insert` does it, without taking the voucher or a number.
    const voucher = input.voucherCode
      ? await evaluateVoucher(
          this.db,
          s.tenantId,
          input.voucherCode,
          subtotal - lineDiscount - order.discount,
        )
      : null;
    const voucherDiscount = voucher?.discount ?? 0;
    // Only a method that was named is read: the default cash method is not seeded by a quote (it writes nothing).
    // An ojol order is paid through the app: no method of the till's, no cash rounding.
    const method =
      input.paymentMethodId && !ojol
        ? await this.methodOf(this.db, s.tenantId, input.paymentMethodId)
        : null;
    const { taxBps } = await this.settings(s.tenantId);
    return {
      ...head,
      voucherDiscount,
      ...saleAmounts({
        subtotal,
        discount: lineDiscount + order.discount,
        voucherDiscount,
        taxBps,
        isCash: method?.isCash ?? false,
      }),
      paymentMethod: method && {
        id: method.id,
        name: method.name,
        isCash: method.isCash,
        isCredit: method.isCredit,
        isOnline: method.isOnline,
      },
    };
  }

  /** A live member of this store, else 422. */
  private async memberOf(tx: Tx, tenantId: string, id: string) {
    const [m] = await tx
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.tenantId, tenantId),
          eq(members.id, id),
          isNull(members.deletedAt),
        ),
      );
    if (!m) throw fail('Pelanggan tidak ditemukan', {}, 'memberId');
    return m.id;
  }

  /** The chosen live method of this store (default Tunai), else 422. */
  private async methodOf(tx: Db | Tx, tenantId: string, id?: string) {
    const methodId = id ?? (await cashMethodId(tx, tenantId));
    const [m] = await tx
      .select({
        id: paymentMethods.id,
        name: paymentMethods.name,
        isCash: paymentMethods.isCash,
        isDebit: paymentMethods.isDebit,
        isWallet: paymentMethods.isWallet,
        isCredit: paymentMethods.isCredit,
        isOnline: paymentMethods.isOnline,
        isPlatform: paymentMethods.isPlatform,
        gatewayMethod: paymentMethods.gatewayMethod,
      })
      .from(paymentMethods)
      .where(
        and(
          eq(paymentMethods.tenantId, tenantId),
          eq(paymentMethods.id, methodId),
          isNull(paymentMethods.deletedAt),
        ),
      );
    if (!m)
      throw fail('Metode pembayaran tidak ditemukan', {}, 'paymentMethodId');
    return m;
  }

  /**
   * UMK-2385 RM3: the store's "Aplikasi ojol" method, made by its first ojol sale. A method of the owner's that already
   * carries the name blocks it (409): the owner renames that one.
   */
  private async platformMethod(tx: Tx, tenantId: string) {
    const find = () =>
      tx
        .select({ id: paymentMethods.id })
        .from(paymentMethods)
        .where(
          and(
            eq(paymentMethods.tenantId, tenantId),
            eq(paymentMethods.isPlatform, true),
            isNull(paymentMethods.deletedAt),
          ),
        );
    let [m] = await find();
    if (!m) {
      await tx
        .insert(paymentMethods)
        .values({ tenantId, name: PLATFORM_METHOD_NAME, isPlatform: true })
        .onConflictDoNothing();
      [m] = await find();
    }
    if (!m)
      throw conflict(
        `Ganti dulu nama metode bayar "${PLATFORM_METHOD_NAME}" di Pengaturan, nama itu dipakai untuk pesanan ojol`,
        'orderType',
      );
    return this.methodOf(tx, tenantId, m.id);
  }

  /** Cashiers see their own sales; `reports.view` sees the store's. */
  private scope(s: PosSession): SQL {
    return hasPermission(s, 'reports.view')
      ? eq(sales.tenantId, s.tenantId)
      : and(eq(sales.tenantId, s.tenantId), eq(sales.actorId, s.actorId))!;
  }

  /**
   * The waiting sales the actor may act on (UMK-2047), the rule of the payment routes (`SalePayments`): their
   * own, or every one of the store's with `sales.void`. `reports.view` alone does not list another cashier's
   * waiting sale: its payment route would answer 404.
   */
  private awaitingScope(s: PosSession): SQL {
    return hasPermission(s, 'sales.void')
      ? eq(sales.tenantId, s.tenantId)
      : and(eq(sales.tenantId, s.tenantId), eq(sales.actorId, s.actorId))!;
  }

  /**
   * a2-12: the history's search box. Digits (with or without "#") match the receipt number exactly; any text matches
   * the customer's name. Undefined (no filter) for an empty search.
   */
  private searchOf(text: string | undefined) {
    const t = text?.trim();
    if (!t) return undefined;
    const byName = sql`exists (select 1 from ${members} where ${members.tenantId} = ${sales.tenantId} and ${members.id} = ${sales.memberId} and ${members.name} ilike ${`%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`})`;
    const digits = /^#?(\d{1,9})$/.exec(t);
    return digits ? or(eq(sales.number, Number(digits[1])), byName) : byName;
  }

  async list(s: PosSession, q: SalesQuery) {
    const where = and(
      q.status === 'awaiting_payment' ? this.awaitingScope(s) : this.scope(s),
      // Receipts only, unless the waiting (or cancelled) ones are asked for (UMK-1991).
      q.status
        ? eq(sales.status, q.status)
        : inArray(sales.status, [...FINAL_SALE_STATUSES]),
      q.shiftId ? eq(sales.shiftId, q.shiftId) : undefined,
      // By the paid time, as the reports count (a PG sale paid after midnight is in the new day).
      q.from ? gte(sales.paidAt, new Date(q.from)) : undefined,
      q.to ? lt(sales.paidAt, new Date(q.to)) : undefined,
      this.searchOf(q.q),
    );
    const showCost = hasPermission(s, 'reports.view');
    const [rows, [rung], [reversed]] = await Promise.all([
      this.db
        .select({
          id: sales.id,
          number: sales.number,
          holdNumber: sales.holdNumber,
          shiftId: sales.shiftId,
          actorId: sales.actorId,
          actorKind: sales.actorKind,
          // Owner sales have no staff row (Lakasir's "user.name" column).
          cashier: sql<string>`case when ${sales.actorKind} = 'agent' then ${AGENT_LABEL}
            when ${sales.actorKind} = 'helper' then ${HELPER_LABEL}
            else coalesce(${staff.name}, 'Pemilik') end`,
          subtotal: sales.subtotal,
          discount: sales.discount,
          lineDiscount: sales.lineDiscount,
          voucherDiscount: sales.voucherDiscount,
          tax: sales.tax,
          total: sales.total,
          rounding: sales.rounding,
          paid: sales.paid,
          change: sales.change,
          costTotal: sales.costTotal,
          status: sales.status,
          paymentMethodCode: sales.paymentMethodCode,
          // UMK-2157: the list says how it was paid and where a refund stands (one word per state).
          methodName: paymentMethods.name,
          // a3-05: what tells two waiting sales apart on the till's list: the first item (by name, as the receipt
          // orders lines), how many lines, and the customer.
          firstItem: sql<
            string | null
          >`(select ${saleLines.name} from ${saleLines} where ${saleLines.tenantId} = ${sales.tenantId} and ${saleLines.saleId} = ${sales.id} order by ${saleLines.name}, ${saleLines.id} limit 1)`,
          lineCount: sql<number>`(select count(*)::int from ${saleLines} where ${saleLines.tenantId} = ${sales.tenantId} and ${saleLines.saleId} = ${sales.id})`,
          memberName: sql<
            string | null
          >`(select ${members.name} from ${members} where ${members.tenantId} = ${sales.tenantId} and ${members.id} = ${sales.memberId})`,
          refundStatus: saleVoids.refundStatus,
          voidedAt: sales.voidedAt,
          paidAt: sales.paidAt,
          createdAt: sales.createdAt,
        })
        .from(sales)
        .leftJoin(
          staff,
          and(eq(staff.tenantId, sales.tenantId), eq(staff.id, sales.actorId)),
        )
        .leftJoin(
          paymentMethods,
          and(
            eq(paymentMethods.tenantId, sales.tenantId),
            eq(paymentMethods.id, sales.paymentMethodId),
          ),
        )
        .leftJoin(
          saleVoids,
          and(
            eq(saleVoids.tenantId, sales.tenantId),
            eq(saleVoids.saleId, sales.id),
          ),
        )
        .where(where)
        .orderBy(
          desc(sales.paidAt),
          // Receipts by their number; waiting sales have none yet and follow their hold number.
          sql`${sales.number} desc nulls last`,
          desc(sales.holdNumber),
        )
        .limit(q.perPage)
        .offset((q.page - 1) * q.perPage),
      this.db
        .select({
          count: count(),
          revenue: total(sales.total),
          rounding: total(sales.rounding),
          discount: total(sales.discount),
          voucherDiscount: total(sales.voucherDiscount),
        })
        .from(sales)
        .where(where),
      // The reversals: voids DONE in the same window (and shift), of sales the actor may see.
      this.db
        .select({
          count: count(),
          revenue: total(saleVoids.total),
          rounding: total(saleVoids.rounding),
          discount: total(saleVoids.discount),
          voucherDiscount: total(saleVoids.voucherDiscount),
        })
        .from(saleVoids)
        .innerJoin(
          sales,
          and(
            eq(sales.tenantId, saleVoids.tenantId),
            eq(sales.id, saleVoids.saleId),
          ),
        )
        .where(
          and(
            this.scope(s),
            q.shiftId ? eq(saleVoids.shiftId, q.shiftId) : undefined,
            q.from ? gte(saleVoids.createdAt, new Date(q.from)) : undefined,
            q.to ? lt(saleVoids.createdAt, new Date(q.to)) : undefined,
            this.searchOf(q.q),
          ),
        ),
    ]);
    // Dated like the reports (UMK-1962): a receipt stays in the summary of the window it was rung up in,
    // and its void is subtracted in the window the void was done. So the summary of an earlier day never
    // changes, a same-day void nets to zero, and the figures agree with /reports/sales for the same range.
    const summary = {
      count: rung.count - reversed.count,
      revenue: rung.revenue - reversed.revenue,
      // UMK-1993: cash rounding, outside revenue; revenue + rounding is what customers owed.
      rounding: rung.rounding - reversed.rounding,
      discount: rung.discount - reversed.discount,
      voucherDiscount: rung.voucherDiscount - reversed.voucherDiscount,
      // Voids done in the window: what was subtracted above.
      voidedCount: reversed.count,
    };
    return {
      data: rows.map(({ paymentMethodCode: code, ...r }) => ({
        ...r,
        ...saleNumbers(r),
        // UMK-2047: the caller rang it up (only its cashier takes its cash).
        mine: r.actorId === s.actorId,
        // UMK-1991: paid through a payment gateway: waited for on the payment screen, cancelled by refund.
        onlinePayment: isOnlineMethod(code),
        amountDue: r.total + r.rounding,
        costTotal: showCost ? r.costTotal : undefined,
      })),
      total: rung.count,
      summary,
    };
  }

  /**
   * `GET /sales/paid-since` (UMK-2046): what became of the actor's waiting sales after `since`, OLDEST
   * first, so a till that was away for long reads all of it, a page at a time. A till asks with the `asOf`
   * of its last answer. Listed:
   * - a sale paid through a payment gateway that was completed (`completed`; `void` when refunded since);
   * - a cash or EDC sale that the JOB completed (`completedByJob`): its payment could not be confirmed when
   *   it was rung up, or it was switched to cash by a request that died and the job finished the switch.
   *   One completed by a request of the till (the sale, its repeat, the switch to cash) is not listed: the
   *   cashier saw it;
   * - a sale that was cancelled: `expired` when its QR or VA ran out, else `cancelled`, with `reason`
   *   (CANCEL_REASONS; null when unknown). Its stock and voucher are back and it has no receipt number.
   *
   * By `endedAt`: `completed_at` or `cancelled_at`, when pos-api wrote the end, never `paid_at`: a payment
   * learned late is dated at the customer's paid time, which can be before the till last looked. Whose: the
   * actor's own sales, or the store's with `reports.view`, exactly as `GET /sales` (`scope`): the answer
   * carries totals.
   *
   * More than PAID_SINCE_LIMIT: `hasMore` is true, `asOf` is the last listed sale's end (to the
   * microsecond) and `afterId` its id; the next request sends both and continues right after that sale. Such
   * a cursor is kept out of the last PAID_SINCE_OVERLAP_SECONDS (see below).
   * Else `hasMore` is false, `afterId` null and `asOf` the database's time less
   * PAID_SINCE_OVERLAP_SECONDS: an end is stamped when it is written and seen when its transaction ends, so
   * the next request overlaps this one and the till drops the ids it already has.
   */
  async paidSince(s: PosSession, q: PaidSinceQuery) {
    const since = sql`${q.since}::timestamptz`;
    // A cancelled sale has no `completed_at`, and a completed one no `cancelled_at`.
    const endedAt = sql`coalesce(${sales.cancelledAt}, ${sales.completedAt})`;
    const [found, [{ asOf }]] = await Promise.all([
      this.db
        .select({
          id: sales.id,
          number: sales.number,
          holdNumber: sales.holdNumber,
          saleStatus: sales.status,
          cancelReason: sales.cancelReason,
          completedByJob: sales.settledByJob,
          code: sales.paymentMethodCode,
          total: sales.total,
          rounding: sales.rounding,
          paymentMethod: paymentMethods.name,
          paidAt: sales.paidAt,
          completedAt: sales.completedAt,
          cancelledAt: sales.cancelledAt,
          // The cursor: the times above are cut to milliseconds on their way out.
          at: sql<string>`to_char(${endedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
          // Ended long enough ago that no transaction still running can commit an earlier end.
          settled: sql<boolean>`${endedAt} <= now() - make_interval(secs => ${PAID_SINCE_OVERLAP_SECONDS})`,
          createdAt: sales.createdAt,
        })
        .from(sales)
        .innerJoin(
          paymentMethods,
          and(
            eq(paymentMethods.tenantId, sales.tenantId),
            eq(paymentMethods.id, sales.paymentMethodId),
          ),
        )
        .where(
          and(
            this.scope(s),
            or(
              and(
                inArray(sales.status, [...FINAL_SALE_STATUSES]),
                or(
                  inArray(sales.paymentMethodCode, [...ONLINE_METHODS]),
                  eq(sales.settledByJob, true),
                ),
              ),
              eq(sales.status, 'cancelled'),
            ),
            q.afterId
              ? sql`(${endedAt}, ${sales.id}) > (${since}, ${q.afterId}::uuid)`
              : sql`${endedAt} > ${since}`,
          ),
        )
        .orderBy(asc(endedAt), asc(sales.id))
        .limit(PAID_SINCE_LIMIT + 1),
      this.db.execute<{ asOf: string }>(
        sql`select to_char((now() - make_interval(secs => ${PAID_SINCE_OVERLAP_SECONDS})) at time zone 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "asOf"`,
      ),
    ]);
    const hasMore = found.length > PAID_SINCE_LIMIT;
    let rows = found.slice(0, PAID_SINCE_LIMIT);
    // A cursor is never put inside the last PAID_SINCE_OVERLAP_SECONDS: a completion still being written
    // there may commit with an earlier time than the cursor and would be passed by. A page that would end
    // there stops at the last settled sale instead, and the sales after it come with the page that ends the
    // paging, whose `asOf` overlaps. (A page with no settled sale at all cannot be cut: more than a page
    // of sales ended within those seconds. It is paged as it is.)
    if (hasMore && !rows[rows.length - 1].settled && rows[0].settled)
      rows = rows.filter((r) => r.settled);
    const last = rows[rows.length - 1];
    return {
      data: rows.map(
        ({ rounding, at, settled, code, saleStatus, cancelReason, ...r }) => {
          void [at, settled]; // the cursor only
          return {
            ...r,
            ...saleNumbers(r),
            // `expired`: cancelled because the QR or VA ran out. The sale's own status is `cancelled` then.
            status:
              saleStatus === 'cancelled' && cancelReason === 'expired'
                ? ('expired' as const)
                : saleStatus,
            reason: cancelReason,
            onlinePayment: isOnlineMethod(code),
            amountDue: r.total + rounding,
            // When pos-api wrote the end the till is told of.
            endedAt: r.cancelledAt ?? r.completedAt,
          };
        },
      ),
      hasMore,
      asOf: hasMore ? last.at : asOf,
      afterId: hasMore ? last.id : null,
    };
  }

  /** One sale with lines. Cost is shown only to `reports.view`. `own` skips the scope (just created). */
  async get(s: PosSession, id: string, own = false) {
    const [sale] = await this.db
      .select({
        id: sales.id,
        number: sales.number,
        holdNumber: sales.holdNumber,
        shiftId: sales.shiftId,
        actorId: sales.actorId,
        actorKind: sales.actorKind,
        paymentMethod: paymentMethods.name,
        subtotal: sales.subtotal,
        discount: sales.discount,
        lineDiscount: sales.lineDiscount,
        memberId: sales.memberId,
        memberName: members.name,
        receivableId: receivables.id,
        receivableRest: receivables.rest,
        receivableDueDate: receivables.dueDate,
        voucherDiscount: sales.voucherDiscount,
        taxBps: sales.taxBps,
        tax: sales.tax,
        total: sales.total,
        rounding: sales.rounding,
        paid: sales.paid,
        change: sales.change,
        costTotal: sales.costTotal,
        overrideBy: sales.overrideBy,
        // Who approved by PIN an order discount above 30% (ruling 2026-11-26); null when none was needed.
        discountApprovedBy: sales.discountApprovedBy,
        note: sales.note,
        // UMK-2385 RM3, RM5: printed big on the receipt and the kitchen ticket.
        orderType: sales.orderType,
        ojolApp: sales.ojolApp,
        ojolRef: sales.ojolRef,
        tableLabel: sales.tableLabel,
        queueNumber: sales.queueNumber,
        // a3-03: shown in the history and on the receipt.
        edcApprovalCode: sales.edcApprovalCode,
        status: sales.status,
        paymentMethodCode: sales.paymentMethodCode,
        voidedAt: sales.voidedAt,
        paidAt: sales.paidAt,
        createdAt: sales.createdAt,
      })
      .from(sales)
      .innerJoin(paymentMethods, eq(paymentMethods.id, sales.paymentMethodId))
      .leftJoin(members, eq(members.id, sales.memberId))
      .leftJoin(receivables, eq(receivables.saleId, sales.id))
      .where(
        and(
          own ? eq(sales.tenantId, s.tenantId) : this.scope(s),
          eq(sales.id, id),
        ),
      );
    if (!sale) throw new NotFoundException();
    const lines = await this.db
      .select({
        id: saleLines.id,
        productId: saleLines.productId,
        name: saleLines.name,
        qty: saleLines.qty,
        // A line from before UMK-1985 was sold in the product's base unit.
        unit: sql<string>`coalesce(${saleLines.unit}, ${products.unit})`,
        unitQty: saleLines.unitQty,
        baseQty: sql<number>`${saleLines.qty} * ${saleLines.unitQty}`,
        normalUnitPrice:
          sql<number>`coalesce(${saleLines.normalUnitPrice}, ${saleLines.listPrice})`.mapWith(
            Number,
          ),
        appliedTierMinQty: saleLines.appliedTierMinQty,
        listPrice: saleLines.listPrice,
        unitPrice: saleLines.unitPrice,
        lineTotal: saleLines.lineTotal,
        costTotal: saleLines.costTotal,
        priceOverriddenBy: saleLines.priceOverriddenBy,
        discount: saleLines.discount,
        discountPercent: saleLines.discountPercent,
        discountApprovedBy: saleLines.discountApprovedBy,
        note: saleLines.note,
        optionsPrice: saleLines.optionsPrice,
      })
      .from(saleLines)
      .innerJoin(products, eq(products.id, saleLines.productId))
      .where(and(eq(saleLines.tenantId, s.tenantId), eq(saleLines.saleId, id)))
      // Base unit before the larger units of the same product.
      .orderBy(asc(saleLines.name), asc(saleLines.unitQty), asc(saleLines.id));
    // UMK-2385 RM1: the options each line chose, as they were when sold.
    const chosen = lines.length
      ? await this.db
          .select({
            saleLineId: saleLineOptions.saleLineId,
            groupName: saleLineOptions.groupName,
            name: saleLineOptions.name,
            price: saleLineOptions.price,
          })
          .from(saleLineOptions)
          .where(
            and(
              eq(saleLineOptions.tenantId, s.tenantId),
              eq(saleLineOptions.saleId, id),
            ),
          )
          .orderBy(asc(saleLineOptions.position))
      : [];
    const optionsOf = (lineId: string) =>
      chosen
        .filter((o) => o.saleLineId === lineId)
        .map((o) => ({ groupName: o.groupName, name: o.name, price: o.price }));
    // UMK-2385 RM4: a paket line's fixed items, as sold.
    const items = lines.length
      ? await this.db
          .select({
            saleLineId: saleLineItems.saleLineId,
            name: saleLineItems.name,
            qty: saleLineItems.qty,
          })
          .from(saleLineItems)
          .where(
            and(
              eq(saleLineItems.tenantId, s.tenantId),
              eq(saleLineItems.saleId, id),
            ),
          )
          .orderBy(asc(saleLineItems.position))
      : [];
    const itemsOf = (lineId: string) =>
      items
        .filter((x) => x.saleLineId === lineId)
        .map((x) => ({ name: x.name, qty: x.qty }));
    const showCost = hasPermission(s, 'reports.view');
    const { paymentMethodCode: code, ...rest } = sale;
    return {
      ...rest,
      ...saleNumbers(sale),
      queueLabel: queueLabel(sale.queueNumber),
      // UMK-1991: paid through a payment gateway: waited for on the payment screen, cancelled by refund.
      onlinePayment: isOnlineMethod(code),
      // UMK-1993: what the customer owes; `rounding` is its own line ("Pembulatan"), 0 unless cash.
      amountDue: sale.total + sale.rounding,
      costTotal: showCost ? sale.costTotal : undefined,
      lines: lines.map(({ appliedTierMinQty, ...l }) => ({
        ...l,
        options: optionsOf(l.id),
        items: itemsOf(l.id),
        // UMK-1985: the wholesale tier that set the price ("Harga grosir"), and what it saved against the
        // unit's normal price. A line with a manual price has neither (stored without a tier).
        appliedTier:
          appliedTierMinQty === null
            ? null
            : { minQty: appliedTierMinQty, price: l.listPrice },
        savings:
          appliedTierMinQty === null
            ? 0
            : (l.normalUnitPrice - l.listPrice) * l.qty,
        // The price was typed by someone with sales.price_override ("Harga manual").
        manualPrice: l.priceOverriddenBy !== null,
        // UMK-1990: what the line was charged after its discount (`lineTotal` stays qty × unitPrice).
        netTotal: l.lineTotal - l.discount,
        costTotal: showCost ? l.costTotal : undefined,
      })),
    };
  }

  /**
   * What the printed receipt shows. Only a receipt has one: a sale that awaits its payment or was cancelled
   * answers 409 `not_a_receipt` (UMK-2038: its `number` is a hold number, which must never be printed as
   * "No." next to real receipt numbers). So `number` here is always the receipt number.
   */
  async receipt(s: PosSession, id: string) {
    // UMK-2124: a helper acts as the owner, but reads only the receipts of its own handover.
    if (s.kind === 'helper') {
      const [own] = await this.db
        .select({ id: sales.id })
        .from(sales)
        .where(
          and(
            eq(sales.tenantId, s.tenantId),
            eq(sales.id, id),
            eq(sales.helperSessionId, s.helperSessionId!),
          ),
        );
      if (!own) throw new NotFoundException('Penjualan tidak ditemukan');
    }
    const sale = await this.get(s, id);
    if (sale.receiptNumber === null || !isFinalSale(sale.status))
      throw new ConflictException({
        message:
          sale.status === 'awaiting_payment'
            ? 'Penjualan ini masih menunggu pembayaran, belum ada struknya.'
            : 'Penjualan ini dibatalkan dan tidak punya struk.',
        code: 'not_a_receipt',
        saleId: id,
        status: sale.status,
      });
    let cashier =
      sale.actorKind === 'agent'
        ? AGENT_LABEL
        : sale.actorKind === 'helper'
          ? HELPER_LABEL
          : 'Pemilik';
    if (sale.actorKind === 'cashier') {
      const [row] = await this.db
        .select({ name: staff.name })
        .from(staff)
        .where(and(eq(staff.tenantId, s.tenantId), eq(staff.id, sale.actorId)));
      cashier = row?.name ?? 'Kasir';
    } else if (sale.actorKind === 'owner') {
      // The owner's own name when the store profile has one (owner request 1 Dec 2026), else "Pemilik".
      const [row] = await this.db
        .select({ name: storeProfiles.ownerName })
        .from(storeProfiles)
        .where(eq(storeProfiles.tenantId, s.tenantId));
      cashier = row?.name ?? 'Pemilik';
    } else if (sale.actorKind === 'helper') {
      // The name the owner gave the helper at the handover, else "Pembantu".
      const [row] = await this.db
        .select({ name: helperSessions.name })
        .from(sales)
        .innerJoin(
          helperSessions,
          and(
            eq(helperSessions.tenantId, sales.tenantId),
            eq(helperSessions.id, sales.helperSessionId),
          ),
        )
        .where(and(eq(sales.tenantId, s.tenantId), eq(sales.id, id)));
      cashier = row?.name ?? HELPER_LABEL;
    }
    // The void record of a voided or refunded sale: its reason and where its gateway refund stands. `refunded` only
    // once the gateway says the money went back: a pending or refused refund still owes the customer.
    let voidReasonCode: string | null = null;
    let refundStatus: (typeof saleVoids.$inferSelect)['refundStatus'] = null;
    if (sale.status === 'void') {
      const [v] = await this.db
        .select({
          reasonCode: saleVoids.reasonCode,
          refundStatus: saleVoids.refundStatus,
        })
        .from(saleVoids)
        .where(
          and(eq(saleVoids.tenantId, s.tenantId), eq(saleVoids.saleId, id)),
        );
      voidReasonCode = v?.reasonCode ?? null;
      refundStatus = v?.refundStatus ?? null;
    }
    // UMK-1987: the customer's number from the member record, for the WhatsApp receipt. Read here, not in `get`,
    // so no other sale answer carries it. Never logged.
    let memberPhone: string | null = null;
    if (sale.memberId) {
      const [m] = await this.db
        .select({ phone: members.phone })
        .from(members)
        .where(
          and(eq(members.tenantId, s.tenantId), eq(members.id, sale.memberId)),
        );
      memberPhone = m?.phone ?? null;
    }
    // PR 72 review: who approved a reduction above 30% by PIN, by name ("Pemilik" or the staff member's), so the
    // sale's detail can say why a line or the order was cut that far.
    const approverIds = [
      ...new Set(
        [
          sale.discountApprovedBy,
          ...sale.lines.map((l) => l.discountApprovedBy),
        ]
          .filter((x): x is string => x !== null)
          .map((x) => x.toLowerCase()),
      ),
    ];
    const approverNames = new Map<string, string>();
    if (approverIds.length) {
      const [owner] = await this.db
        .select({ userId: tenants.userId })
        .from(tenants)
        .where(eq(tenants.id, s.tenantId));
      const rows = await this.db
        .select({ id: staff.id, name: staff.name })
        .from(staff)
        .where(
          and(eq(staff.tenantId, s.tenantId), inArray(staff.id, approverIds)),
        );
      for (const r of rows) approverNames.set(r.id.toLowerCase(), r.name);
      if (owner) approverNames.set(owner.userId.toLowerCase(), 'Pemilik');
    }
    const approverName = (id: string | null) =>
      id === null ? null : (approverNames.get(id.toLowerCase()) ?? 'Admin');
    return {
      number: sale.receiptNumber,
      receiptNumber: sale.receiptNumber,
      holdNumber: sale.holdNumber,
      createdAt: sale.createdAt,
      cashier,
      paymentMethod: sale.paymentMethod,
      edcApprovalCode: sale.edcApprovalCode,
      orderType: sale.orderType,
      ojolApp: sale.ojolApp,
      ojolRef: sale.ojolRef,
      tableLabel: sale.tableLabel,
      queueLabel: sale.queueLabel,
      lines: sale.lines.map((l) => ({
        name: l.name,
        qty: l.qty,
        unit: l.unit,
        unitQty: l.unitQty,
        baseQty: l.baseQty,
        unitPrice: l.unitPrice,
        lineTotal: l.lineTotal,
        normalUnitPrice: l.normalUnitPrice,
        appliedTier: l.appliedTier,
        savings: l.savings,
        manualPrice: l.manualPrice,
        discount: l.discount,
        discountPercent: l.discountPercent,
        netTotal: l.netTotal,
        // The approver of the line's discount or manual price above 30% (by name); null when none was needed.
        approvedBy: approverName(l.discountApprovedBy),
        // UMK-2385: printed under the line ("+ Level 3", "+ Keju Rp3.000", "Catatan: tanpa bawang").
        options: l.options,
        // UMK-2385 RM4: a paket's fixed items ("Nasi putih, Ayam goreng").
        items: l.items,
        note: l.note,
      })),
      subtotal: sale.subtotal,
      // The approver of a total reduction above 30% (the order approval), by name; null when none was needed.
      discountApprovedBy: approverName(sale.discountApprovedBy),
      // Every manual discount; `lineDiscount` is the lines' part ("Diskon baris"), the rest the order's.
      discount: sale.discount,
      lineDiscount: sale.lineDiscount,
      voucherDiscount: sale.voucherDiscount,
      memberName: sale.memberName,
      memberPhone,
      receivableRest: sale.receivableRest,
      // R5-01: the kasbon receipt prints it (YYYY-MM-DD); null for a sale with no kasbon.
      receivableDueDate: sale.receivableDueDate,
      taxBps: sale.taxBps,
      tax: sale.tax,
      total: sale.total,
      rounding: sale.rounding,
      amountDue: sale.amountDue,
      paid: sale.paid,
      change: sale.change,
      note: sale.note,
      // A reprint of a voided receipt must say so.
      status: sale.status,
      voidedAt: sale.voidedAt,
      voidReasonCode,
      refunded: refundStatus === 'succeeded',
      refundStatus,
    };
  }

  async settings(tenantId: string) {
    const [row] = await this.db
      .select({
        taxBps: salesSettings.taxBps,
        buyerSourceEnabled: salesSettings.buyerSourceEnabled,
      })
      .from(salesSettings)
      .where(eq(salesSettings.tenantId, tenantId));
    // V3-08: whether the pay screen asks where the buyer heard of the store.
    return {
      taxBps: row?.taxBps ?? 0,
      buyerSourceEnabled: row?.buyerSourceEnabled ?? false,
    };
  }

  /**
   * `tax_set_at` (feature 39, "Kelengkapan toko") is stamped the first time the tax is saved, at any rate (0% is a
   * valid choice: "tidak memungut pajak") and never moved after. The settings form skips this call when only the
   * timezone changed, so that save is not a tax choice.
   */
  async updateSettings(tenantId: string, taxBps: number) {
    await this.db
      .insert(salesSettings)
      .values({ tenantId, taxBps, taxSetAt: new Date() })
      .onConflictDoUpdate({
        target: salesSettings.tenantId,
        set: {
          taxBps,
          taxSetAt: sql`coalesce(${salesSettings.taxSetAt}, now())`,
        },
      });
    return { taxBps };
  }
}
