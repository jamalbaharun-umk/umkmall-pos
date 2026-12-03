import { z } from 'zod';
import { DateRange } from '../reports/reports.schemas';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** At most this many products in one goal's scope. */
export const MAX_SCOPE_PRODUCTS = 50;

const window = (prefix: 'before' | 'after', label: string) =>
  z.object({ from: z.unknown(), to: z.unknown() }).transform((w, ctx) => {
    const r = DateRange.safeParse(w);
    if (!r.success) {
      for (const i of r.error.issues)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label}: ${i.message}`,
          path: [`${prefix}${i.path[0] === 'from' ? 'From' : 'To'}`],
        });
      return z.NEVER;
    }
    return r.data;
  });

/**
 * V3-01: two windows of store days and an optional scope. `productIds` is a comma-separated list of product ids
 * (query strings carry no arrays); with it or `categoryId`, only the matching lines count.
 */
export const GoalOutcomeInput = z
  .object({
    beforeFrom: z.unknown(),
    beforeTo: z.unknown(),
    afterFrom: z.unknown(),
    afterTo: z.unknown(),
    productIds: z
      .string()
      .max(MAX_SCOPE_PRODUCTS * 37)
      .optional()
      .transform((v) =>
        v === undefined || v.trim() === ''
          ? undefined
          : [...new Set(v.split(',').map((x) => x.trim()))],
      )
      .refine(
        (ids) => ids === undefined || ids.every((id) => UUID_RE.test(id)),
        'productIds: kirim id produk dari search_products, dipisah koma',
      )
      .refine(
        (ids) => ids === undefined || ids.length <= MAX_SCOPE_PRODUCTS,
        `productIds: paling banyak ${MAX_SCOPE_PRODUCTS} produk`,
      ),
    categoryId: z
      .string()
      .regex(UUID_RE, 'categoryId tidak valid: kirim id dari list_categories')
      .optional(),
    voucherCode: z.string().trim().min(1).max(40).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.productIds?.length && q.categoryId)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pilih salah satu: productIds atau categoryId',
        path: ['categoryId'],
      });
  })
  .transform((q, ctx) => {
    const before = window('before', 'Periode sebelum').safeParse({
      from: q.beforeFrom,
      to: q.beforeTo,
    });
    const after = window('after', 'Periode sesudah').safeParse({
      from: q.afterFrom,
      to: q.afterTo,
    });
    for (const r of [before, after])
      if (!r.success) for (const i of r.error.issues) ctx.addIssue(i);
    if (!before.success || !after.success) return z.NEVER;
    if (before.data.to >= after.data.from)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Periode sebelum harus selesai sebelum periode sesudah mulai',
        path: ['afterFrom'],
      });
    return {
      beforeFrom: before.data.from,
      beforeTo: before.data.to,
      afterFrom: after.data.from,
      afterTo: after.data.to,
      productIds: q.productIds,
      categoryId: q.categoryId,
      voucherCode: q.voucherCode,
    };
  });
export type GoalOutcomeQuery = z.output<typeof GoalOutcomeInput>;

export const PromoInput = z.object({
  limit: z.coerce
    .number()
    .int('limit harus bilangan bulat')
    .min(1, 'limit paling kecil 1')
    .max(50, 'limit paling besar 50')
    .default(10),
});

/** V3-07 `voucher_report`: a window of store days and optionally one voucher code. */
export const VoucherReportInput = z
  .object({
    from: z.unknown(),
    to: z.unknown(),
    code: z.string().trim().min(1).max(40).optional(),
  })
  .transform((q, ctx) => {
    const r = DateRange.safeParse({ from: q.from, to: q.to });
    if (!r.success) {
      for (const i of r.error.issues) ctx.addIssue(i);
      return z.NEVER;
    }
    return { ...r.data, code: q.code };
  });
