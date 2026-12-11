import { z } from 'zod';
import { Uuid } from '../catalog/catalog.schemas';
import { LineOptions } from '../catalog/options.schemas';
import { OJOL_APPS, ORDER_TYPES } from '../db/schema/restaurant';
import { BUYER_SOURCES } from '../db/schema/sales';
import { VoidPin } from '../void/void.schemas';

const rupiah = z.number().int().nonnegative().max(1_000_000_000_000);

export const IdempotencyKey = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,100}$/, 'Idempotency-Key tidak valid');

// UMK-1985: a product may be on several lines, one per unit (12 pcs + 1 dus). The same product and unit
// twice is refused: the client adds the quantities. UMK-2385: lines whose options or note differ are different lines
// (one Mie Ayam level 1, one level 3).
type LineKey = {
  productId: string;
  unit?: string;
  options?: string[];
  note?: string;
};
export const lineKeyOf = (l: LineKey, unit = l.unit ?? '') =>
  [
    l.productId,
    unit.toLowerCase(),
    [...(l.options ?? [])].sort().join(','),
    (l.note ?? '').toLowerCase(),
  ].join(':');

const lineFields = {
  productId: Uuid,
  // In the line's unit: 2 with unit "dus" is two cartons.
  qty: z
    .number()
    .int('Jumlah harus bilangan bulat')
    .positive('Jumlah harus lebih dari 0')
    .max(100_000, 'Jumlah maksimal 100.000'),
  // Name of one of the product's units (any case); omitted = the base unit.
  unit: z
    .string()
    .trim()
    .min(1, 'Satuan tidak valid')
    .max(20, 'Satuan tidak valid')
    .optional(),
  // UMK-2385 RM1: ids of the options chosen from the product's option groups (base unit only).
  options: LineOptions.optional(),
  // UMK-2385 RM2: the cashier's note for this line ("tanpa bawang"), printed on the receipt and the kitchen ticket.
  note: z
    .string({ invalid_type_error: 'Catatan tidak valid' })
    .trim()
    .max(100, 'Catatan maksimal 100 karakter')
    .transform((v) => v || undefined)
    .optional(),
};

const optionalText = (max: number, message: string) =>
  z
    .string({ invalid_type_error: message })
    .trim()
    .max(max, message)
    .transform((v) => v || undefined)
    .optional();

// UMK-2385 RM3, RM5 (design 76): the order type (default: the store's starting type while it has order types on), an
// ojol order's app and its code or driver name, and the table number or buyer's name. The service checks the pairs.
const orderFields = {
  orderType: z
    .enum(ORDER_TYPES, {
      errorMap: () => ({ message: 'Jenis pesanan tidak dikenal' }),
    })
    .optional(),
  ojolApp: z
    .enum(OJOL_APPS, {
      errorMap: () => ({ message: 'Aplikasi ojol tidak dikenal' }),
    })
    .optional(),
  ojolRef: optionalText(40, 'Kode pesanan ojol maksimal 40 karakter'),
  tableLabel: optionalText(20, 'Nomor meja atau nama maksimal 20 karakter'),
};
// A helper rings up dine-in and takeaway only: an ojol order is paid through the app, which the helper till lacks.
const helperOrderFields = {
  orderType: z
    .enum(['dine_in', 'takeaway'], {
      errorMap: () => ({ message: 'Jenis pesanan tidak dikenal' }),
    })
    .optional(),
  tableLabel: orderFields.tableLabel,
};

// UMK-1990: a line discount, as a whole percent (1-99) or in rupiah, never both; only with sales.price_override
// (403 otherwise). Above 30% of the line it names a PIN approval (`POST /sales/discount-approvals`).
const discountFields = {
  discountPercent: z
    .number()
    .int('Diskon persen harus bilangan bulat')
    .min(1, 'Diskon minimal 1%')
    .max(99, 'Diskon 100% tidak diperbolehkan')
    .optional(),
  discountAmount: rupiah.positive('Diskon harus lebih dari 0').optional(),
};
const noDoubleDiscount = (l: {
  discountPercent?: number;
  discountAmount?: number;
}) => l.discountPercent === undefined || l.discountAmount === undefined;
const DOUBLE_DISCOUNT = {
  message: 'Pilih diskon persen atau rupiah, tidak keduanya',
  path: ['discountAmount'],
};

const linesOf = <T extends z.ZodType<LineKey>>(line: T) =>
  z
    .array(line)
    .min(1)
    .max(200)
    .refine(
      (ls) => new Set(ls.map((l) => lineKeyOf(l))).size === ls.length,
      'Satu produk dan satuan cukup satu baris',
    );

export const SaleInput = z
  .object({
    lines: linesOf(
      z
        .object({
          ...lineFields,
          // Honoured only with sales.price_override; otherwise the server's unit or wholesale price is used.
          price: rupiah.optional(),
          ...discountFields,
          discountApprovalId: Uuid.optional(),
        })
        .strict()
        .refine(noDoubleDiscount, DOUBLE_DISCOUNT),
    ),
    // The order discount (before UMK-1990; the cashier screen now gives line discounts). Honoured only with
    // sales.price_override; it comes off after the line discounts, before the voucher. Above 30% of what it comes
    // off (ruling 2026-11-26) it names an `order` PIN approval in `discountApprovalId`.
    discount: rupiah.optional(),
    discountApprovalId: Uuid.optional(),
    // U7: member (required for a credit method), voucher code, payment method (default Tunai).
    memberId: Uuid.optional(),
    voucherCode: z.string().trim().min(1).max(40).optional(),
    paymentMethodId: Uuid.optional(),
    // UMK-2037: the bank the customer chose, for an online method that needs one (a virtual account): one of
    // the codes of `GET /online-payments/methods`. Required for such a method, refused for any other.
    bank: z
      .string({ invalid_type_error: 'Bank tidak valid' })
      .regex(/^[A-Za-z0-9_-]{1,30}$/, 'Bank tidak valid')
      .optional(),
    paid: rupiah,
    note: z.string().trim().max(200).optional(),
    // a3-03: the EDC terminal's approval code of a debit/card sale (letters and digits, optional). Refused for any
    // other method.
    edcApprovalCode: z
      .string({ invalid_type_error: 'Kode persetujuan EDC tidak valid' })
      .trim()
      .regex(
        /^[A-Za-z0-9]{1,20}$/,
        'Kode persetujuan EDC: huruf atau angka, paling banyak 20',
      )
      .transform((c) => c.toUpperCase())
      .optional(),
    // UMK-2166 (design 60): a kasbon's due date in days from today, when the till changes it for this sale ("Ubah
    // jatuh tempo"); else the customer's default. Refused for any other method.
    dueDays: z
      .number({ invalid_type_error: 'Jatuh tempo harus berupa angka' })
      .int('Jatuh tempo harus bilangan bulat')
      .min(1, 'Jatuh tempo paling cepat 1 hari')
      .max(365, 'Jatuh tempo paling lama 365 hari')
      .optional(),
    // UMK-2167: the owner's 6-digit PIN that approves a kasbon past the customer's limit.
    ownerPin: z
      .string({ invalid_type_error: 'PIN harus 6 angka' })
      .regex(/^\d{6}$/, 'PIN harus 6 angka')
      .optional(),
    ...orderFields,
    // V3-08: where the buyer heard of the store, optional; kept only while the store's "Catat asal pembeli" is on.
    buyerSource: z
      .enum(BUYER_SOURCES, {
        errorMap: () => ({ message: 'Asal pembeli tidak dikenal' }),
      })
      .optional(),
  })
  .strict();

/**
 * What UMKMall's agent may send for a sale (UMK-1981, owner ruling 24 Nov 2026: the agent never sets a price): the
 * cart, a member, a voucher, one payment method and the amount paid. No line price, no manual discount, no bank.
 */
export const AgentSaleInput = z
  .object({
    lines: linesOf(z.object(lineFields).strict()),
    memberId: Uuid.optional(),
    voucherCode: z.string().trim().min(1).max(40).optional(),
    paymentMethodId: Uuid.optional(),
    paid: rupiah,
    note: z.string().trim().max(200).optional(),
  })
  .strict();

/**
 * What a helper may send for a sale (UMK-2124, design 42): the cart, one payment method and the amount paid. No
 * price, no discount, no voucher, no member, no bank: an unknown field answers 422.
 */
export const HelperSaleInput = z
  .object({
    lines: linesOf(z.object(lineFields).strict()),
    paymentMethodId: Uuid.optional(),
    paid: rupiah,
    note: z.string().trim().max(200).optional(),
    ...helperOrderFields,
  })
  .strict();

/** UMK-2124: the helper's quote, which never carries a discount or a voucher. */
export const HelperQuoteInput = z
  .object({
    lines: linesOf(z.object(lineFields).strict()),
    paymentMethodId: Uuid.optional(),
    orderType: helperOrderFields.orderType,
  })
  .strict();

/**
 * `POST /sales/quote`: the cart's lines and, when a voucher or a payment method is given (UMK-1981), the whole
 * amount the sale would ask: voucher discount, tax, total, cash rounding, amount due. Nothing is written.
 */
export const QuoteInput = z
  .object({
    // UMK-1990: with line discounts (sales.price_override), so the cart shows the server's discounted lines; a
    // manual price and the order discount as the sale takes them, to answer whether each needs a PIN approval.
    lines: linesOf(
      z
        .object({ ...lineFields, price: rupiah.optional(), ...discountFields })
        .strict()
        .refine(noDoubleDiscount, DOUBLE_DISCOUNT),
    ),
    discount: rupiah.optional(),
    voucherCode: z.string().trim().min(1).max(40).optional(),
    paymentMethodId: Uuid.optional(),
    // a6-18: a wholesale customer's prices.
    memberId: Uuid.optional(),
    // UMK-2385 RM3: an ojol order prices with the products' ojol price.
    orderType: orderFields.orderType,
  })
  .strict();

/** UMK-1981: the agent's quote, which never carries a discount (the agent never sets a price). */
export const AgentQuoteInput = z
  .object({
    lines: linesOf(z.object(lineFields).strict()),
    voucherCode: z.string().trim().min(1).max(40).optional(),
    paymentMethodId: Uuid.optional(),
  })
  .strict();

/**
 * UMK-1990: a PIN approval of a reduction above 30%: whose PIN (`approverId`, the owner or staff holding
 * sales.price_override), what it covers (`scope`: `line`, the default, a line of `productId`, by discount or manual
 * price; `order`, the order discount, no product, ruling 2026-11-26), and the largest share approved, in basis
 * points (3001-9999).
 */
export const DiscountApprovalInput = z
  .object({
    approverId: Uuid,
    pin: VoidPin,
    scope: z.enum(['line', 'order']).default('line'),
    productId: Uuid.optional(),
    maxBps: z
      .number()
      .int('Harus bilangan bulat')
      .min(3001, 'Diskon sampai 30% tidak perlu persetujuan')
      .max(9999, 'Diskon 100% tidak diperbolehkan'),
    // PR 72 review: the largest reduction approved, in rupiah (what the till showed the approver). Required for every
    // new approval, line and order (the web sends it since PR 72). A line approval issued before that, whose row has
    // none, stays valid until it expires and is bound to its share alone (`lockApprovals`).
    maxAmount: rupiah.positive('Harus lebih dari 0').optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.maxAmount === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxAmount'],
        message: 'Wajib diisi',
      });
    if (v.scope === 'line' && v.productId === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['productId'],
        message: 'Wajib diisi',
      });
    if (v.scope === 'order' && v.productId !== undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['productId'],
        message: 'Diskon transaksi tidak memakai produk',
      });
  });

export const SalesQuery = z.object({
  shiftId: Uuid.optional(),
  // UMK-1991: sales that are not receipts are listed only when asked for.
  status: z.enum(['awaiting_payment', 'cancelled']).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
  // a2-12: a receipt number ("24" or "#24") or part of the customer's name.
  q: z.string().trim().max(60).optional(),
});

/**
 * `GET /sales/paid-since` (UMK-2046): the time the till last looked, with its offset; `afterId` with it when
 * the answer before said `hasMore`. A time the database cannot hold, or one that is no time of a POS sale
 * (before 2020, more than a day ahead, an offset past 14 hours), is a 422, never a query that fails.
 */
const PAID_SINCE_EARLIEST = Date.parse('2020-01-01T00:00:00Z');
// No place on earth is further from UTC than +14:00. zod and JavaScript take any offset up to +23:59, and
// Postgres, which is given the text as it came (the cursor is to the microsecond), refuses one past 15:59.
const MAX_OFFSET_MINUTES = 14 * 60;
const offsetMinutes = (v: string) => {
  const m = /[+-](\d{2}):?(\d{2})$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
export const PaidSinceQuery = z.object({
  since: z
    .string({ required_error: 'Wajib diisi' })
    .datetime({ offset: true, message: 'Waktu tidak valid' })
    .refine((v) => {
      const t = Date.parse(v);
      return (
        t >= PAID_SINCE_EARLIEST &&
        t <= Date.now() + 86_400_000 &&
        offsetMinutes(v) <= MAX_OFFSET_MINUTES
      );
    }, 'Waktu tidak valid'),
  afterId: Uuid.optional(),
});

export const SettingsInput = z
  .object({ taxBps: z.number().int().min(0).max(10_000) })
  .strict();

export type SaleInput = z.infer<typeof SaleInput>;
export type QuoteInput = z.infer<typeof QuoteInput>;
export type AgentQuoteInput = z.infer<typeof AgentQuoteInput>;
export type DiscountApprovalInput = z.infer<typeof DiscountApprovalInput>;
export type SalesQuery = z.infer<typeof SalesQuery>;
export type PaidSinceQuery = z.infer<typeof PaidSinceQuery>;
