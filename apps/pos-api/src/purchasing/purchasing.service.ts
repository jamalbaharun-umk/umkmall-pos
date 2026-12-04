import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { storeDayOf, storeToday } from '../common/store-day';
import { fieldError, LocalDate, Paging } from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import {
  productUnits,
  PURCHASE_PAYMENT_SOURCES,
  products,
  purchaseOrderLines,
  purchaseOrders,
  suppliers,
  STOCKED_TYPES,
} from '../db/schema';
import { StockService } from '../stock/stock.service';
import { MEASURE_NAMES, measureQty } from './measures';
import { type AuditActor, recordAudit } from '../audit/record';
import type { PosSession } from '../tenancy/session';
import {
  debtFromRow,
  dueInDaysSql,
  paidSql,
  refundedSql,
  returnedSql,
} from './debt';
import {
  PurchasePaymentsService,
  purchaseNumber,
} from './purchase-payments.service';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const Qty = z
  .number()
  .int('Jumlah harus bilangan bulat')
  .positive('Jumlah harus lebih dari 0')
  .max(100_000, 'Jumlah maksimal 100.000');
// Integer rupiah; capped so qty × cost × lines stays a safe integer.
const Cost = z
  .number()
  .int('Harga beli harus bilangan bulat rupiah')
  .nonnegative('Harga beli tidak boleh negatif')
  .max(1_000_000_000, 'Harga beli maksimal Rp1.000.000.000');

/**
 * A line in base units (`qty`, `unitCost`), or bought per a unit of the product (feature 61: `unitId`, `unitCount`,
 * `unitPrice` per that unit). The server turns the second into base units; the screen never sends both.
 */
const Line = z
  .object({
    productId: z.string().uuid(),
    qty: Qty.optional(),
    unitCost: Cost.optional(),
    unitId: z.string().uuid().optional(),
    // R9 a7-01: or bought per kg, ons or liter (no product unit needed); see measures.ts.
    measure: z.enum(MEASURE_NAMES).optional(),
    unitCount: Qty.optional(),
    unitPrice: Cost.optional(),
    // UMK-2087: optional best-before date of the batch this line becomes.
    expiresAt: LocalDate.nullable().optional(),
  })
  .strict()
  .superRefine((l, ctx) => {
    if (l.unitId !== undefined && l.measure !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['measure'],
        message: 'Pilih satu satuan yang dibeli',
      });
    const perUnit = l.unitId !== undefined || l.measure !== undefined;
    const need = perUnit
      ? (['unitCount', 'unitPrice'] as const)
      : (['qty', 'unitCost'] as const);
    for (const k of need)
      if (l[k] === undefined)
        ctx.addIssue({ code: 'custom', path: [k], message: 'Wajib diisi' });
    for (const k of perUnit
      ? (['qty', 'unitCost'] as const)
      : (['unitCount', 'unitPrice'] as const))
      if (l[k] !== undefined)
        ctx.addIssue({
          code: 'custom',
          path: [k],
          message: perUnit
            ? 'Isi jumlah dan harga per satuan yang dibeli saja'
            : 'Pilih satuan yang dibeli dulu',
        });
  });
type LineInput = z.infer<typeof Line>;

/** The money of a line as on the invoice: per unit when bought per unit, else qty × unit cost. */
const lineMoney = (l: LineInput) =>
  l.unitId !== undefined || l.measure !== undefined
    ? (l.unitCount ?? 0) * (l.unitPrice ?? 0)
    : (l.qty ?? 0) * (l.unitCost ?? 0);

const MAX_ORDER_TOTAL = 1_000_000_000_000;

const orderFields = {
  supplierId: z.string().uuid('Pilih pemasok'),
  paymentMethod: z.string().trim().max(60).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  // UMK-1970: when the supplier wants the money; optional (without it a purchase is never late).
  dueDate: LocalDate.nullable().optional(),
  lines: z
    .array(Line)
    .min(1)
    .max(200)
    .refine(
      (l) => new Set(l.map((x) => x.productId)).size === l.length,
      'Satu produk cukup satu baris',
    )
    .refine(
      (l) => l.reduce((n, x) => n + lineMoney(x), 0) <= MAX_ORDER_TOTAL,
      'Total pembelian maksimal Rp1.000.000.000.000',
    ),
};
export const OrderCreate = z.object(orderFields).strict();
/**
 * Feature 61 "Simpan pembelian": the purchase written, received and, with `payment`, paid in full ("Lunas") in one
 * transaction. Without `payment` it stays owed ("Bayar nanti").
 */
export const ReceivedCreate = z
  .object({
    ...orderFields,
    payment: z
      .object({
        source: z.enum(PURCHASE_PAYMENT_SOURCES, {
          errorMap: () => ({ message: 'Pilih Laci kasir atau Di luar laci' }),
        }),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
export const OrderUpdate = z.object(orderFields).partial().strict();
type OrderInput = z.infer<typeof OrderUpdate>;

/** 422 unless every id is a live stock-tracked product of this store. */
export async function assertStockProducts(
  tx: Tx,
  tenantId: string,
  ids: string[],
) {
  const found = await tx
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.tenantId, tenantId),
        inArray(products.id, ids),
        isNull(products.deletedAt),
        inArray(products.type, [...STOCKED_TYPES]),
      ),
    );
  if (found.length !== new Set(ids).size) {
    const ok = new Set(found.map((f) => f.id));
    throw fieldError(
      `lines.${ids.findIndex((id) => !ok.has(id))}.productId`,
      'Produk tidak ditemukan atau tidak memakai stok',
    );
  }
}

/**
 * R9 a6-01: a product made without starting stock is `non_stock`; the owner can still buy it. A purchase line may name
 * one (never a service or a deleted product), and receiving the purchase turns its stock counting on
 * (`startTracking`). UMKMall's agent never changes an existing product, so its stock-in keeps the stocked types only.
 */
async function assertPurchasable(tx: Tx, tenantId: string, ids: string[]) {
  const found = await tx
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.tenantId, tenantId),
        inArray(products.id, ids),
        isNull(products.deletedAt),
        inArray(products.type, [...STOCKED_TYPES, 'non_stock']),
      ),
    );
  if (found.length !== new Set(ids).size) {
    const ok = new Set(found.map((f) => f.id));
    throw fieldError(
      `lines.${ids.findIndex((id) => !ok.has(id))}.productId`,
      'Produk tidak ditemukan atau tidak bisa dibeli',
    );
  }
}

/** Receiving goods for a `non_stock` product starts counting its stock: it becomes a stocked `product`. */
async function startTracking(tx: Tx, tenantId: string, ids: string[]) {
  if (!ids.length) return;
  await tx
    .update(products)
    .set({ type: 'product', updatedAt: new Date() })
    .where(
      and(
        eq(products.tenantId, tenantId),
        inArray(products.id, ids),
        eq(products.type, 'non_stock'),
        // A product deleted after the draft was saved is not brought back to life as stocked (PR 216 review).
        isNull(products.deletedAt),
      ),
    );
}

/** `GET /purchasing/orders` (design 71): one page, filtered on the server. */
export const PurchaseListQuery = z
  .object({
    ...Paging,
    pay: z.enum(['belum_bayar', 'sebagian', 'lunas', 'terlambat']).optional(),
    status: z.enum(['draft', 'approved', 'cancelled']).optional(),
    from: LocalDate.optional(),
    to: LocalDate.optional(),
  })
  .refine((q) => !q.from || !q.to || q.to >= q.from, {
    message: 'Harus sama atau setelah tanggal awal',
    path: ['to'],
  });
export type PurchaseListQuery = z.infer<typeof PurchaseListQuery>;

@Injectable()
export class PurchasingService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly stock: StockService,
    private readonly payments: PurchasePaymentsService,
  ) {}

  /** The latest 200 purchases, each with its debt figures and payment status (UMK-1970). */
  /**
   * One page of the purchase list (design 71), newest first, filtered on the server: payment status (`pay`, the same
   * rule as `debtOf`: late = approved, something owed, past its due date), document status and the store days the
   * purchase was written (`from`/`to`, inclusive).
   */
  async list(tenantId: string, q: PurchaseListQuery) {
    const today = storeToday(tenantId);
    const owed = sql`(${purchaseOrders.total} - ${returnedSql} - ${paidSql})`;
    const approved = eq(purchaseOrders.status, 'approved');
    const pay = {
      lunas: and(approved, sql`${owed} <= 0`),
      sebagian: and(approved, sql`${owed} > 0`, sql`${paidSql} > 0`),
      belum_bayar: and(approved, sql`${owed} > 0`, sql`${paidSql} = 0`),
      terlambat: and(
        approved,
        sql`${owed} > 0`,
        sql`${purchaseOrders.dueDate} < ${today}`,
      ),
    } as const;
    const where = and(
      eq(purchaseOrders.tenantId, tenantId),
      q.pay ? pay[q.pay] : undefined,
      q.status ? eq(purchaseOrders.status, q.status) : undefined,
      q.from
        ? sql`${storeDayOf(tenantId, purchaseOrders.createdAt)} >= ${q.from}::date`
        : undefined,
      q.to
        ? sql`${storeDayOf(tenantId, purchaseOrders.createdAt)} <= ${q.to}::date`
        : undefined,
    );
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(purchaseOrders)
      .where(where);
    const rows = await this.db
      .select({
        id: purchaseOrders.id,
        number: purchaseOrders.number,
        status: purchaseOrders.status,
        supplierId: purchaseOrders.supplierId,
        supplierName: suppliers.name,
        paymentMethod: purchaseOrders.paymentMethod,
        total: purchaseOrders.total,
        dueDate: purchaseOrders.dueDate,
        approvedAt: purchaseOrders.approvedAt,
        createdAt: purchaseOrders.createdAt,
        paid: paidSql,
        returned: returnedSql,
        refunded: refundedSql,
        dueInDays: dueInDaysSql(tenantId),
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .where(where)
      .orderBy(desc(purchaseOrders.createdAt), desc(purchaseOrders.id))
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage);
    const data = rows.map(({ paid, returned, refunded, dueInDays, ...r }) => ({
      ...r,
      code: purchaseNumber(r.number),
      ...debtFromRow({ ...r, paid, returned, refunded, dueInDays }),
    }));
    return { data, total, page: q.page, perPage: q.perPage };
  }

  /**
   * The store's debt to its suppliers over EVERY approved purchase (not only the listed page): what is owed, the part
   * past its due date, and the part due within 7 days counting today (today up to today + 6). Store calendar days.
   */
  async summary(tenantId: string) {
    const today = storeToday(tenantId);
    const [r] = await this.db.execute(sql`
      select coalesce(sum(x.remaining), 0) as total,
             coalesce(sum(x.remaining) filter (where x.due_date < ${today}), 0) as overdue,
             coalesce(sum(x.remaining) filter (
               where x.due_date >= ${today} and x.due_date < ${today} + 7), 0) as due_soon,
             count(*) filter (where x.remaining > 0)::int as open_count,
             count(*) filter (where x.remaining > 0 and x.due_date < ${today})::int as overdue_count
        from (select o.due_date,
                     greatest(o.total
                       - coalesce((select sum(pr.total) from pos.purchase_returns pr
                                    where pr.tenant_id = o.tenant_id and pr.order_id = o.id
                                      and not exists (select 1 from pos.purchase_return_reversals rr
                                                       where rr.tenant_id = pr.tenant_id
                                                         and rr.return_id = pr.id)), 0)
                       - coalesce((select sum(pp.amount) from pos.purchase_payments pp
                                    where pp.tenant_id = o.tenant_id and pp.order_id = o.id
                                      and pp.voided_at is null), 0), 0) as remaining
                from pos.purchase_orders o
               where o.tenant_id = ${tenantId} and o.status = 'approved') x`);
    return {
      total: Number(r.total),
      overdue: Number(r.overdue),
      dueSoon: Number(r.due_soon),
      openCount: Number(r.open_count),
      overdueCount: Number(r.overdue_count),
    };
  }

  async get(tenantId: string, id: string, db: Db | Tx = this.db) {
    const [order] = await db
      .select({
        id: purchaseOrders.id,
        number: purchaseOrders.number,
        status: purchaseOrders.status,
        supplierId: purchaseOrders.supplierId,
        supplierName: suppliers.name,
        paymentMethod: purchaseOrders.paymentMethod,
        note: purchaseOrders.note,
        total: purchaseOrders.total,
        dueDate: purchaseOrders.dueDate,
        approvedBy: purchaseOrders.approvedBy,
        approvedAt: purchaseOrders.approvedAt,
        createdAt: purchaseOrders.createdAt,
        paid: paidSql,
        returned: returnedSql,
        refunded: refundedSql,
        dueInDays: dueInDaysSql(tenantId),
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .where(
        and(eq(purchaseOrders.tenantId, tenantId), eq(purchaseOrders.id, id)),
      );
    if (!order) throw new NotFoundException();
    const lines = await db
      .select({
        id: purchaseOrderLines.id,
        productId: purchaseOrderLines.productId,
        productName: products.name,
        sku: products.sku,
        qty: purchaseOrderLines.qty,
        unitCost: purchaseOrderLines.unitCost,
        expiresAt: purchaseOrderLines.expiresAt,
        unitName: purchaseOrderLines.unitName,
        unitQty: purchaseOrderLines.unitQty,
        unitCount: purchaseOrderLines.unitCount,
        unitPrice: purchaseOrderLines.unitPrice,
      })
      .from(purchaseOrderLines)
      .innerJoin(products, eq(products.id, purchaseOrderLines.productId))
      .where(
        and(
          eq(purchaseOrderLines.tenantId, tenantId),
          eq(purchaseOrderLines.orderId, id),
        ),
      )
      .orderBy(products.name);
    const { paid, returned, refunded, dueInDays, ...head } = order;
    // UMK-1970: the debt, its history (payments, voided ones too, and returns) and per line what may still go back.
    const [payments, returns, refunds, stock] = await Promise.all([
      this.payments.payments(tenantId, id),
      this.payments.returns(tenantId, id),
      this.payments.refunds(tenantId, id),
      this.payments.lineStock(tenantId, id),
    ]);
    return {
      ...head,
      code: purchaseNumber(head.number),
      ...debtFromRow({ ...head, paid, returned, refunded, dueInDays }),
      lines: lines.map((l) => ({
        ...l,
        lineTotal:
          l.unitCount !== null && l.unitPrice !== null
            ? l.unitCount * l.unitPrice
            : l.qty * l.unitCost,
        returnedQty: stock.get(l.id)?.returnedQty ?? 0,
        // What is left in the line's stock batch: the most a return may take (0 before approval).
        returnable: stock.get(l.id)?.returnable ?? 0,
      })),
      payments,
      returns,
      refunds,
    };
  }

  async create(
    tenantId: string,
    actorId: string,
    input: z.infer<typeof OrderCreate>,
  ) {
    const id = await this.db.transaction((tx) =>
      this.insertOrder(tx, tenantId, actorId, input),
    );
    return this.get(tenantId, id);
  }

  /**
   * UMK-2070: goods received in one step: the purchase is written and approved (stock in at its costs) in ONE
   * transaction, once per Idempotency-Key: a retry with the same key and body answers the first purchase, another
   * body under the key is 422. Used by UMKMall's agent (`stock_in`), so nothing is ever left half done.
   */
  async stockIn(
    actor: AuditActor,
    key: string,
    input: z.infer<typeof OrderCreate>,
  ) {
    const requestHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    const { tenantId, actorId } = actor;
    const id = await this.db.transaction(async (tx) => {
      const id = await this.insertOrder(
        tx,
        tenantId,
        actorId,
        input,
        { key, requestHash },
        { untracked: false },
      );
      const wasDraft = await this.receiveOrder(tx, tenantId, actorId, id);
      // UMK-2171: goods UMKMall's agent booked in show in Log aktivitas (once: a replay receives nothing).
      if (wasDraft && actor.kind === 'agent')
        await recordAudit(tx, actor, 'agent_stock_in', {
          target: { type: 'purchase', id },
          details: { orderId: id, lines: input.lines.length },
        });
      return id;
    });
    return this.get(tenantId, id);
  }

  /**
   * Feature 61: written, received and (with `payment`) paid in full in ONE transaction, once per Idempotency-Key, so
   * a cash purchase never sits as "Belum dibayar". The payment's own key is derived from the purchase's (`<key>:pay`):
   * a retry finds both and changes nothing. Not an agent route: the agent never pays from a drawer.
   */
  async received(
    s: PosSession,
    key: string,
    input: z.infer<typeof ReceivedCreate>,
  ) {
    const { payment, ...order } = input;
    const requestHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    const id = await this.db.transaction(async (tx) => {
      const id = await this.insertOrder(tx, s.tenantId, s.actorId, order, {
        key,
        requestHash,
      });
      await this.receiveOrder(tx, s.tenantId, s.actorId, id);
      if (payment) {
        const [row] = await tx
          .select({ total: purchaseOrders.total })
          .from(purchaseOrders)
          .where(eq(purchaseOrders.id, id));
        if (row.total > 0)
          await this.payments.payInTx(tx, s, id, `${key}:pay`, {
            amount: row.total,
            source: payment.source,
          });
      }
      return id;
    });
    return this.get(s.tenantId, id);
  }

  /** A new draft under the store's next number; with a key, the purchase already made under it instead. */
  private async insertOrder(
    tx: Tx,
    tenantId: string,
    actorId: string,
    input: z.infer<typeof OrderCreate>,
    idem?: { key: string; requestHash: string },
    opts: { untracked: boolean } = { untracked: true },
  ): Promise<string> {
    await this.assertSupplier(tx, tenantId, input.supplierId);
    // The next number of this store, one creation at a time (released at commit). It also serializes two
    // requests with one Idempotency-Key: the second finds the first's purchase below.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('pos.purchase_number'), hashtext(${tenantId}))`,
    );
    if (idem) {
      const [prev] = await tx
        .select({
          id: purchaseOrders.id,
          requestHash: purchaseOrders.requestHash,
        })
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.tenantId, tenantId),
            eq(purchaseOrders.idempotencyKey, idem.key),
          ),
        );
      if (prev) {
        if (prev.requestHash !== idem.requestHash)
          throw fieldError(
            'idempotencyKey',
            'Idempotency-Key ini sudah dipakai untuk pembelian lain',
          );
        return prev.id;
      }
    }
    const [last] = await tx
      .select({ n: sql<number | null>`max(${purchaseOrders.number})` })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.tenantId, tenantId));
    const [order] = await tx
      .insert(purchaseOrders)
      .values({
        tenantId,
        number: Number(last?.n ?? 0) + 1,
        supplierId: input.supplierId,
        paymentMethod: input.paymentMethod,
        note: input.note,
        dueDate: input.dueDate ?? null,
        createdBy: actorId,
        ...(idem && {
          idempotencyKey: idem.key,
          requestHash: idem.requestHash,
        }),
      })
      .returning({ id: purchaseOrders.id });
    await this.writeLines(tx, tenantId, order.id, input.lines, opts.untracked);
    return order.id;
  }

  /**
   * A draft changes freely. An approved purchase changes only its due date (UMK-1970: the supplier's terms can move
   * after the goods came in); anything else, or a cancelled purchase, is 409.
   */
  async update(tenantId: string, id: string, input: OrderInput) {
    await this.db.transaction(async (tx) => {
      const status = await this.lock(tx, tenantId, id);
      const onlyDueDate = Object.keys(input).every((k) => k === 'dueDate');
      if (status !== 'draft' && !(status === 'approved' && onlyDueDate))
        throw new ConflictException(
          status === 'approved'
            ? 'Pembelian yang sudah disetujui hanya bisa diubah jatuh temponya'
            : 'Hanya draf yang bisa diubah',
        );
      if (input.supplierId)
        await this.assertSupplier(tx, tenantId, input.supplierId);
      await tx
        .update(purchaseOrders)
        .set({
          supplierId: input.supplierId,
          paymentMethod: input.paymentMethod,
          note: input.note,
          dueDate: input.dueDate,
          updatedAt: new Date(),
        })
        .where(eq(purchaseOrders.id, id));
      if (input.lines) {
        await tx
          .delete(purchaseOrderLines)
          .where(eq(purchaseOrderLines.orderId, id));
        await this.writeLines(tx, tenantId, id, input.lines, true);
      }
    });
    return this.get(tenantId, id);
  }

  async remove(tenantId: string, id: string) {
    await this.db.transaction(async (tx) => {
      await this.lockDraft(tx, tenantId, id);
      await tx.delete(purchaseOrders).where(eq(purchaseOrders.id, id));
    });
  }

  /**
   * Draft → approved, receiving every line as a stock batch at its unit cost, in one transaction under
   * the order's row lock. Approving an approved order changes nothing (Lakasir re-ran it: no status
   * check); a cancelled one is 409.
   */
  async approve(tenantId: string, actorId: string, id: string) {
    await this.db.transaction((tx) =>
      this.receiveOrder(tx, tenantId, actorId, id),
    );
    return this.get(tenantId, id);
  }

  /** Draft → approved under the order's row lock; approved stays approved (no second receipt); cancelled → 409. */
  private async receiveOrder(
    tx: Tx,
    tenantId: string,
    actorId: string,
    id: string,
  ): Promise<boolean> {
    const status = await this.lock(tx, tenantId, id);
    if (status === 'approved') return false;
    if (status === 'cancelled')
      throw new ConflictException('Pembelian sudah dibatalkan');
    const lines = await tx
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.orderId, id))
      .orderBy(purchaseOrderLines.productId);
    await startTracking(
      tx,
      tenantId,
      lines.map((l) => l.productId),
    );
    for (const l of lines)
      await this.stock.receive(tx, {
        tenantId,
        productId: l.productId,
        qty: l.qty,
        unitCost: l.unitCost,
        expiresAt: l.expiresAt,
        savedExpiry: true,
        source: 'purchase',
        sourceId: id,
        actorId,
      });
    await tx
      .update(purchaseOrders)
      .set({
        status: 'approved',
        approvedBy: actorId,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(purchaseOrders.id, id));
    return true;
  }

  /** Draft → cancelled; cancelled stays cancelled; approved → 409 (its stock is already in). */
  async cancel(tenantId: string, id: string) {
    await this.db.transaction(async (tx) => {
      const status = await this.lock(tx, tenantId, id);
      if (status === 'approved')
        throw new ConflictException('Pembelian sudah disetujui');
      if (status === 'draft')
        await tx
          .update(purchaseOrders)
          .set({ status: 'cancelled', updatedAt: new Date() })
          .where(eq(purchaseOrders.id, id));
    });
    return this.get(tenantId, id);
  }

  /** Locks the order row for the rest of the transaction; 404 for another store's id. */
  private async lock(tx: Tx, tenantId: string, id: string) {
    const [row] = await tx
      .select({ status: purchaseOrders.status })
      .from(purchaseOrders)
      .where(
        and(eq(purchaseOrders.tenantId, tenantId), eq(purchaseOrders.id, id)),
      )
      .for('update');
    if (!row) throw new NotFoundException();
    return row.status;
  }

  private async lockDraft(tx: Tx, tenantId: string, id: string) {
    if ((await this.lock(tx, tenantId, id)) !== 'draft')
      throw new ConflictException('Hanya draf yang bisa diubah');
  }

  private async assertSupplier(tx: Tx, tenantId: string, supplierId: string) {
    const [row] = await tx
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(
        and(
          eq(suppliers.tenantId, tenantId),
          eq(suppliers.id, supplierId),
          isNull(suppliers.deletedAt),
        ),
      );
    if (!row) throw fieldError('supplierId', 'Pemasok tidak ditemukan');
  }

  private async writeLines(
    tx: Tx,
    tenantId: string,
    orderId: string,
    lines: LineInput[],
    untracked: boolean,
  ) {
    const ids = lines.map((l) => l.productId);
    if (untracked) await assertPurchasable(tx, tenantId, ids);
    else await assertStockProducts(tx, tenantId, ids);
    for (const [i, l] of lines.entries())
      await this.stock.assertNotExpired(
        tx,
        tenantId,
        l.expiresAt,
        `lines.${i}.expiresAt`,
      );
    const unitIds = lines.flatMap((l) => (l.unitId ? [l.unitId] : []));
    const units = new Map(
      (unitIds.length
        ? await tx
            .select({
              id: productUnits.id,
              productId: productUnits.productId,
              name: productUnits.name,
              unitQty: productUnits.unitQty,
            })
            .from(productUnits)
            .where(
              and(
                eq(productUnits.tenantId, tenantId),
                inArray(productUnits.id, unitIds),
              ),
            )
        : []
      ).map((u) => [u.id, u]),
    );
    const measured = lines.flatMap((l) => (l.measure ? [l.productId] : []));
    const baseUnits = new Map(
      (measured.length
        ? await tx
            .select({ id: products.id, unit: products.unit })
            .from(products)
            .where(
              and(
                eq(products.tenantId, tenantId),
                inArray(products.id, measured),
              ),
            )
        : []
      ).map((p) => [p.id, p.unit]),
    );
    const rows = lines.map((l, i) => {
      const base = {
        tenantId,
        orderId,
        productId: l.productId,
        expiresAt: l.expiresAt ?? null,
      };
      if (!l.unitId && !l.measure)
        return { ...base, qty: l.qty ?? 0, unitCost: l.unitCost ?? 0 };
      let u: { name: string; unitQty: number };
      if (l.measure) {
        const perMeasure = measureQty(
          l.measure,
          baseUnits.get(l.productId) ?? '',
        );
        if (perMeasure === null)
          throw fieldError(
            `lines.${i}.measure`,
            `Produk ini tidak dihitung dalam ${l.measure === 'liter' ? 'ml' : 'gram'}, jadi tidak bisa dibeli per ${l.measure}`,
          );
        u = { name: l.measure, unitQty: perMeasure };
      } else {
        const found = units.get(l.unitId!);
        if (!found || found.productId !== l.productId)
          throw fieldError(`lines.${i}.unitId`, 'Satuan tidak ditemukan');
        u = found;
      }
      const unitCount = l.unitCount ?? 0;
      const unitPrice = l.unitPrice ?? 0;
      const qty = unitCount * u.unitQty;
      if (qty > 100_000)
        throw fieldError(
          `lines.${i}.unitCount`,
          'Jumlah maksimal 100.000 dalam satuan dasar',
        );
      return {
        ...base,
        qty,
        // The cost per base unit, rounded up (shown as "dibulatkan"); the line keeps the invoice's money.
        unitCost: Math.ceil(unitPrice / u.unitQty),
        unitName: u.name,
        unitQty: u.unitQty,
        unitCount,
        unitPrice,
      };
    });
    await tx.insert(purchaseOrderLines).values(rows);
    const total = lines.reduce((sum, l) => sum + lineMoney(l), 0);
    await tx
      .update(purchaseOrders)
      .set({ total })
      .where(eq(purchaseOrders.id, orderId));
  }
}
