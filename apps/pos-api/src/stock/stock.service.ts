import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { storeToday } from '../common/store-day';
import { codedError, fieldError } from '../common/validation';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  products,
  recipes,
  stockBatches,
  stockMovements,
  stockWriteOffs,
  type StockReason,
  type StockSource,
  isStocked,
  STOCKED_TYPES,
  WRITE_OFF_REASON_LABELS,
  type WriteOffReason,
} from '../db/schema';
import { isUniqueViolation } from '../staff/http';
import { CostTooLargeError } from '../recipes/cost';

/** A Drizzle transaction: every stock write runs inside the caller's (sale, purchase, opname) transaction. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

type Draw = {
  tenantId: string;
  productId: string;
  qty: number;
  refId?: string | null;
  actorId: string;
};

const MAX_SAFE_COST = BigInt(Number.MAX_SAFE_INTEGER);

/** A draw whose cost left the safe integer range answers 422, never a rounded number (UMK-2132). */
async function costOr422<T>(draw: Promise<T>): Promise<T> {
  try {
    return await draw;
  } catch (e) {
    if (e instanceof CostTooLargeError)
      throw new UnprocessableEntityException('Nilai modal stok terlalu besar');
    throw e;
  }
}

const positiveInt = (n: number, what: string) => {
  if (!Number.isSafeInteger(n) || n <= 0)
    throw new UnprocessableEntityException(`${what} harus bilangan bulat > 0`);
};

/**
 * Stock in batches, drawn FIFO (oldest `received_at` first) under row locks. Ported from Lakasir's
 * StockService with flaw 8 fixed: Lakasir read the batch, then saved an absolute value with no lock.
 * Only the stocked types (`STOCKED_TYPES`: product, ingredient) track stock.
 */
@Injectable()
export class StockService {
  constructor(@InjectDb() private readonly db: Db) {}

  /** The tenant's live product; 404 for a path id, 422 on `productId` for a body (`inBody`). Not locked. */
  private async product(
    tx: Tx | Db,
    tenantId: string,
    productId: string,
    inBody = true,
  ) {
    const [p] = await tx
      .select({ type: products.type, costPrice: products.costPrice })
      .from(products)
      .where(
        and(
          eq(products.tenantId, tenantId),
          eq(products.id, productId),
          isNull(products.deletedAt),
        ),
      );
    if (!p)
      throw inBody
        ? fieldError('productId', 'Produk tidak ditemukan')
        : new NotFoundException('Produk tidak ditemukan');
    return p;
  }

  private async tracked(tx: Tx, tenantId: string, productId: string) {
    const p = await this.product(tx, tenantId, productId);
    if (!isStocked(p.type))
      throw new UnprocessableEntityException('Produk ini tidak memakai stok');
    return p;
  }

  /**
   * UMK-2087: 422 on `field` when `expiresAt` is before today (the store's calendar day, the day the stock is
   * received). Today itself is allowed: it expires at the end of the day.
   */
  async assertNotExpired(
    tx: Tx | Db,
    tenantId: string,
    expiresAt: string | null | undefined,
    field = 'expiresAt',
  ) {
    if (!expiresAt) return;
    const [r] = await tx.execute<{ before: boolean }>(
      sql`select (${expiresAt}::date < ${storeToday(tenantId)}) as before`,
    );
    if (r.before)
      throw fieldError(
        field,
        'Tanggal kedaluwarsa tidak boleh sebelum tanggal penerimaan',
      );
  }

  /** A new batch plus its ledger row. Source `adjustment` records reason `opname` unless told otherwise. */
  async receive(
    tx: Tx,
    input: {
      tenantId: string;
      productId: string;
      qty: number;
      unitCost: number;
      source: StockSource;
      sourceId?: string | null;
      actorId: string;
      reason?: StockReason;
      /** Optional best-before date, `YYYY-MM-DD` (UMK-2087). */
      expiresAt?: string | null;
      /**
       * The date belongs to an already-saved draft that was checked when it was written (a purchase order being
       * approved): it may have elapsed since, and the batch then simply shows as expired. A date taken from a request
       * is always checked.
       */
      savedExpiry?: boolean;
    },
  ) {
    positiveInt(input.qty, 'Jumlah');
    if (!Number.isSafeInteger(input.unitCost) || input.unitCost < 0)
      throw new UnprocessableEntityException('Harga modal tidak valid');
    await this.tracked(tx, input.tenantId, input.productId);
    // UMK-2162: a product whose recipe deducts on sale sells from its ingredients, so stock of its own would never
    // be drawn. The recipe's switch refuses a product that holds stock for the same reason (PRODUCT_HAS_STOCK).
    const [deducting] = await tx
      .select({ id: recipes.id })
      .from(recipes)
      .where(
        and(
          eq(recipes.tenantId, input.tenantId),
          eq(recipes.productId, input.productId),
          eq(recipes.deductOnSale, true),
        ),
      )
      .limit(1);
    if (deducting)
      throw codedError(
        'PRODUCT_DEDUCTS_INGREDIENTS',
        'productId',
        `Produk ini dijual dari bahannya, jadi stoknya tidak diisi sendiri. Isi stok bahannya, atau matikan "Potong bahan saat terjual" dulu`,
      );
    if (!input.savedExpiry)
      await this.assertNotExpired(tx, input.tenantId, input.expiresAt);
    const [batch] = await tx
      .insert(stockBatches)
      .values({
        tenantId: input.tenantId,
        productId: input.productId,
        qtyInitial: input.qty,
        qtyRemaining: input.qty,
        unitCost: input.unitCost,
        expiresAt: input.expiresAt ?? null,
        source: input.source,
        sourceId: input.sourceId ?? null,
      })
      .returning();
    await tx.insert(stockMovements).values({
      tenantId: input.tenantId,
      productId: input.productId,
      batchId: batch.id,
      delta: input.qty,
      reason:
        input.reason ??
        (input.source === 'adjustment' ? 'opname' : input.source),
      refId: input.sourceId ?? null,
      actorId: input.actorId,
    });
    return batch;
  }

  /**
   * Takes `qty` out FIFO and returns its cost. 422 when the locked batches hold less than `qty`.
   * A service or non-stock product draws nothing and costs `cost_price × qty`.
   * Callers consuming several products must call in product-id order (no deadlocks).
   */
  async consume(tx: Tx, input: Draw): Promise<{ costTotal: number }> {
    positiveInt(input.qty, 'Jumlah');
    const p = await this.product(tx, input.tenantId, input.productId);
    if (!isStocked(p.type)) return { costTotal: p.costPrice * input.qty };
    return costOr422(this.draw(tx, input, 'sale'));
  }

  /**
   * UMK-2132: an ingredient a production run uses, out FIFO under the same row locks as a sale (ledger reason
   * `production_use`, `ref_id` = the run) and its cost. 422 when the batches hold less. Same lock order as
   * `consume`: callers drawing several products call in product-id order. Throws `CostTooLargeError` when the
   * cost passes `Number.MAX_SAFE_INTEGER` (the caller answers 422).
   */
  async drawForProduction(tx: Tx, input: Draw): Promise<{ costTotal: number }> {
    positiveInt(input.qty, 'Jumlah');
    await this.tracked(tx, input.tenantId, input.productId);
    return this.draw(tx, input, 'production_use');
  }

  /** Opname or correction: positive adds a batch at the latest batch cost, negative draws FIFO. */
  async adjust(
    tx: Tx,
    input: Omit<Draw, 'qty'> & { delta: number; reason: StockReason },
  ) {
    if (!Number.isSafeInteger(input.delta) || input.delta === 0)
      throw new UnprocessableEntityException('Selisih stok tidak valid');
    const p = await this.tracked(tx, input.tenantId, input.productId);
    if (input.delta < 0) {
      return costOr422(
        this.draw(tx, { ...input, qty: -input.delta }, input.reason),
      );
    }
    const [last] = await tx
      .select({ unitCost: stockBatches.unitCost })
      .from(stockBatches)
      .where(
        and(
          eq(stockBatches.tenantId, input.tenantId),
          eq(stockBatches.productId, input.productId),
        ),
      )
      .orderBy(desc(stockBatches.receivedAt), desc(stockBatches.id))
      .limit(1);
    const batch = await this.receive(tx, {
      tenantId: input.tenantId,
      productId: input.productId,
      qty: input.delta,
      unitCost: last?.unitCost ?? p.costPrice,
      source: 'adjustment',
      sourceId: input.refId,
      actorId: input.actorId,
      reason: input.reason,
    });
    return { costTotal: batch.unitCost * input.delta };
  }

  private async draw(tx: Tx, input: Draw, reason: StockReason) {
    // FOR UPDATE: a concurrent draw waits here, then re-reads qty_remaining (READ COMMITTED re-check),
    // so two cashiers cannot both take the last unit.
    const batches = await tx
      .select({
        id: stockBatches.id,
        qtyRemaining: stockBatches.qtyRemaining,
        unitCost: stockBatches.unitCost,
      })
      .from(stockBatches)
      .where(
        and(
          eq(stockBatches.tenantId, input.tenantId),
          eq(stockBatches.productId, input.productId),
          gt(stockBatches.qtyRemaining, 0),
        ),
      )
      .orderBy(asc(stockBatches.receivedAt), asc(stockBatches.id))
      .for('update');

    const available = batches.reduce((n, b) => n + b.qtyRemaining, 0);
    if (available < input.qty) {
      const [p] = await tx
        .select({ name: products.name })
        .from(products)
        .where(
          and(
            eq(products.tenantId, input.tenantId),
            eq(products.id, input.productId),
          ),
        );
      throw new UnprocessableEntityException({
        message: `Stok ${p?.name ?? 'produk'} tidak cukup (sisa ${available})`,
        productId: input.productId,
        available,
      });
    }

    let left = input.qty;
    // Summed in BigInt: qty × unit_cost may pass the safe integer range, and is refused then, never rounded.
    let costTotal = 0n;
    for (const b of batches) {
      if (left === 0) break;
      const take = Math.min(left, b.qtyRemaining);
      await tx
        .update(stockBatches)
        .set({ qtyRemaining: b.qtyRemaining - take })
        .where(eq(stockBatches.id, b.id));
      await tx.insert(stockMovements).values({
        tenantId: input.tenantId,
        productId: input.productId,
        batchId: b.id,
        delta: -take,
        reason,
        refId: input.refId ?? null,
        actorId: input.actorId,
      });
      costTotal += BigInt(take) * BigInt(b.unitCost);
      left -= take;
    }
    if (costTotal > MAX_SAFE_COST) throw new CostTooLargeError();
    return { costTotal: Number(costTotal) };
  }

  /**
   * Puts back what a voided sale drew (UMK-1962): every unit returns to the batch it came from, so it
   * keeps that batch's cost and its place in the FIFO order. The caller holds the sale's row lock and
   * has checked the sale is not voided yet, so this runs once per sale. Batches are locked in the
   * order a sale locks them (product id, then FIFO). A product that draws no stock has nothing to return.
   */
  async restoreSale(
    tx: Tx,
    input: { tenantId: string; saleId: string; actorId: string },
  ): Promise<{ qty: number }> {
    const drawn = await tx
      .select({
        batchId: stockMovements.batchId,
        productId: stockMovements.productId,
        qty: sql<string>`-sum(${stockMovements.delta})`,
      })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.tenantId, input.tenantId),
          eq(stockMovements.refId, input.saleId),
          eq(stockMovements.reason, 'sale'),
        ),
      )
      .groupBy(stockMovements.batchId, stockMovements.productId);
    if (drawn.length === 0) return { qty: 0 };
    const byBatch = new Map(drawn.map((d) => [d.batchId, d]));
    const batches = await tx
      .select({ id: stockBatches.id })
      .from(stockBatches)
      .where(
        and(
          eq(stockBatches.tenantId, input.tenantId),
          inArray(stockBatches.id, [...byBatch.keys()]),
        ),
      )
      .orderBy(
        asc(stockBatches.productId),
        asc(stockBatches.receivedAt),
        asc(stockBatches.id),
      )
      .for('update');
    let total = 0;
    for (const b of batches) {
      const d = byBatch.get(b.id)!;
      const qty = Number(d.qty);
      await tx
        .update(stockBatches)
        .set({ qtyRemaining: sql`${stockBatches.qtyRemaining} + ${qty}` })
        .where(
          and(
            eq(stockBatches.tenantId, input.tenantId),
            eq(stockBatches.id, b.id),
          ),
        );
      await tx.insert(stockMovements).values({
        tenantId: input.tenantId,
        productId: d.productId,
        batchId: b.id,
        delta: qty,
        reason: 'sale_void',
        refId: input.saleId,
        actorId: input.actorId,
      });
      total += qty;
    }
    return { qty: total };
  }

  /**
   * Sends `qty` units of ONE batch back to its supplier (UMK-1970, purchase return): exactly that batch, under its
   * row lock, so the units leave at the batch's own cost and what was already sold keeps its cost. 422
   * `RETURN_EXCEEDS_BATCH` on `field` when the batch holds less. A caller returning several batches calls in
   * product-id order, the order a sale locks them.
   */
  async returnToSupplier(
    tx: Tx,
    input: {
      tenantId: string;
      batchId: string;
      qty: number;
      refId: string;
      actorId: string;
      field: string;
    },
  ): Promise<{ unitCost: number; productId: string }> {
    positiveInt(input.qty, 'Jumlah');
    const [b] = await tx
      .select({
        productId: stockBatches.productId,
        qtyRemaining: stockBatches.qtyRemaining,
        unitCost: stockBatches.unitCost,
      })
      .from(stockBatches)
      .where(
        and(
          eq(stockBatches.tenantId, input.tenantId),
          eq(stockBatches.id, input.batchId),
        ),
      )
      .for('update');
    if (!b || b.qtyRemaining < input.qty)
      throw codedError(
        'RETURN_EXCEEDS_BATCH',
        input.field,
        `Jumlah retur melebihi barang yang tersisa di stok batch itu (sisa ${b?.qtyRemaining ?? 0})`,
        { available: b?.qtyRemaining ?? 0 },
      );
    await tx
      .update(stockBatches)
      .set({ qtyRemaining: b.qtyRemaining - input.qty })
      .where(
        and(
          eq(stockBatches.tenantId, input.tenantId),
          eq(stockBatches.id, input.batchId),
        ),
      );
    await tx.insert(stockMovements).values({
      tenantId: input.tenantId,
      productId: b.productId,
      batchId: input.batchId,
      delta: -input.qty,
      reason: 'purchase_return',
      refId: input.refId,
      actorId: input.actorId,
    });
    return { unitCost: b.unitCost, productId: b.productId };
  }

  /**
   * A purchase return undone (UMK-1970): `qty` units back into the batch they left, at that batch's cost, under its
   * row lock. Units sold since do not matter. Refused (`RETURN_UNDO_BATCH_FULL`) only when the batch would hold more
   * than it received, which no normal flow reaches.
   */
  async undoReturnToSupplier(
    tx: Tx,
    input: {
      tenantId: string;
      batchId: string;
      qty: number;
      refId: string;
      actorId: string;
    },
  ): Promise<void> {
    positiveInt(input.qty, 'Jumlah');
    const [b] = await tx
      .select({
        productId: stockBatches.productId,
        qtyInitial: stockBatches.qtyInitial,
        qtyRemaining: stockBatches.qtyRemaining,
      })
      .from(stockBatches)
      .where(
        and(
          eq(stockBatches.tenantId, input.tenantId),
          eq(stockBatches.id, input.batchId),
        ),
      )
      .for('update');
    if (!b || b.qtyRemaining + input.qty > b.qtyInitial)
      throw codedError(
        'RETURN_UNDO_BATCH_FULL',
        '_',
        'Stok batch pembelian ini tidak bisa menampung barang retur lagi',
      );
    await tx
      .update(stockBatches)
      .set({ qtyRemaining: b.qtyRemaining + input.qty })
      .where(
        and(
          eq(stockBatches.tenantId, input.tenantId),
          eq(stockBatches.id, input.batchId),
        ),
      );
    await tx.insert(stockMovements).values({
      tenantId: input.tenantId,
      productId: b.productId,
      batchId: input.batchId,
      delta: input.qty,
      reason: 'purchase_return_reversal',
      refId: input.refId,
      actorId: input.actorId,
    });
  }

  /** On-hand of one product with its batches locked FOR UPDATE: a concurrent sale waits until the caller commits. */
  async lockedOnHand(tx: Tx, tenantId: string, productId: string) {
    const batches = await tx
      .select({ qty: stockBatches.qtyRemaining })
      .from(stockBatches)
      .where(
        and(
          eq(stockBatches.tenantId, tenantId),
          eq(stockBatches.productId, productId),
          gt(stockBatches.qtyRemaining, 0),
        ),
      )
      .orderBy(asc(stockBatches.receivedAt), asc(stockBatches.id))
      .for('update');
    return batches.reduce((n, b) => n + b.qty, 0);
  }

  /** On-hand per tracked product id (0 when it has no batches). Untracked products are omitted. */
  async onHand(
    tenantId: string,
    productIds: string[],
    tx: Tx | Db = this.db,
  ): Promise<Record<string, number>> {
    if (productIds.length === 0) return {};
    const rows = await tx
      .select({
        productId: products.id,
        qty: sql<string>`coalesce(sum(${stockBatches.qtyRemaining}), 0)`,
      })
      .from(products)
      .leftJoin(
        stockBatches,
        and(
          eq(stockBatches.productId, products.id),
          eq(stockBatches.tenantId, tenantId),
        ),
      )
      .where(
        and(
          eq(products.tenantId, tenantId),
          inArray(products.id, productIds),
          inArray(products.type, [...STOCKED_TYPES]),
        ),
      )
      .groupBy(products.id);
    return Object.fromEntries(rows.map((r) => [r.productId, Number(r.qty)]));
  }

  /** `GET /stock/products/:id`: on-hand and the batches still holding stock. */
  async productStock(tenantId: string, productId: string) {
    const p = await this.product(this.db, tenantId, productId, false);
    if (!isStocked(p.type))
      return { productId, tracked: false, onHand: null, batches: [] };
    const batches = await this.db
      .select({
        id: stockBatches.id,
        qtyInitial: stockBatches.qtyInitial,
        qtyRemaining: stockBatches.qtyRemaining,
        unitCost: stockBatches.unitCost,
        source: stockBatches.source,
        receivedAt: stockBatches.receivedAt,
        expiresAt: stockBatches.expiresAt,
        // F6-03: whole days from the store's today to the batch's expiry (negative = past); null without a date.
        daysLeft: sql<
          number | null
        >`(${stockBatches.expiresAt} - ${storeToday(tenantId)}::date)::int`,
      })
      .from(stockBatches)
      .where(
        and(
          eq(stockBatches.tenantId, tenantId),
          eq(stockBatches.productId, productId),
          gt(stockBatches.qtyRemaining, 0),
        ),
      )
      .orderBy(asc(stockBatches.receivedAt), asc(stockBatches.id));
    const onHand = batches.reduce((n, b) => n + b.qtyRemaining, 0);
    return { productId, tracked: true, onHand, batches };
  }

  /** `GET /stock/products/:id/movements`: one page of the product's stock changes, newest first (stock history tab). */
  async movements(tenantId: string, productId: string, page = 1, perPage = 20) {
    await this.product(this.db, tenantId, productId, false);
    const scope = and(
      eq(stockMovements.tenantId, tenantId),
      eq(stockMovements.productId, productId),
    );
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(stockMovements)
      .where(scope);
    const rows = await this.db
      .select({
        id: stockMovements.id,
        delta: stockMovements.delta,
        reason: stockMovements.reason,
        createdAt: stockMovements.createdAt,
        // a6-07: why units were written off, and the note typed with it.
        writeOffReason: stockWriteOffs.reason,
        writeOffNote: stockWriteOffs.note,
      })
      .from(stockMovements)
      .leftJoin(
        stockWriteOffs,
        and(
          eq(stockMovements.reason, 'write_off'),
          eq(stockWriteOffs.tenantId, stockMovements.tenantId),
          eq(stockWriteOffs.id, stockMovements.refId),
        ),
      )
      .where(scope)
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(perPage)
      .offset((page - 1) * perPage);
    const data = rows.map(({ writeOffReason, writeOffNote, ...m }) => ({
      ...m,
      detail: writeOffReason
        ? [WRITE_OFF_REASON_LABELS[writeOffReason], writeOffNote]
            .filter(Boolean)
            .join(': ')
        : null,
    }));
    return { data, total, page, perPage };
  }

  /**
   * a6-07 "Kurangi stok": takes `qty` out FIFO (ledger reason `write_off`, ref_id = the write-off) for a reason, and
   * keeps the batch cost so it counts in "Susut stok". One write-off per idempotency key: a retry answers the first
   * one, the same key with another request is refused.
   */
  async writeOff(
    tenantId: string,
    actorId: string,
    productId: string,
    key: string,
    input: { qty: number; reason: WriteOffReason; note?: string },
  ) {
    const hash = createHash('sha256')
      .update(
        JSON.stringify([productId, input.qty, input.reason, input.note ?? '']),
      )
      .digest('hex');
    const byKey = async (db: Db | Tx) => {
      const [prior] = await db
        .select({ id: stockWriteOffs.id, hash: stockWriteOffs.requestHash })
        .from(stockWriteOffs)
        .where(
          and(
            eq(stockWriteOffs.tenantId, tenantId),
            eq(stockWriteOffs.idempotencyKey, key),
          ),
        );
      if (prior && prior.hash !== hash)
        throw fieldError(
          'idempotencyKey',
          'Kunci ini sudah dipakai untuk pengurangan stok lain',
        );
      return prior?.id ?? null;
    };
    let id: string;
    try {
      id = await this.db.transaction(async (tx) => {
        const prior = await byKey(tx);
        if (prior) return prior;
        const p = await this.product(tx, tenantId, productId, false);
        if (!isStocked(p.type))
          throw new UnprocessableEntityException(
            'Produk ini tidak memakai stok',
          );
        const newId = randomUUID();
        const { costTotal } = await costOr422(
          this.draw(
            tx,
            { tenantId, productId, qty: input.qty, refId: newId, actorId },
            'write_off',
          ),
        );
        await tx.insert(stockWriteOffs).values({
          id: newId,
          tenantId,
          productId,
          qty: input.qty,
          reason: input.reason,
          note: input.note || null,
          costTotal,
          actorId,
          idempotencyKey: key,
          requestHash: hash,
        });
        return newId;
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      const prior = await byKey(this.db);
      if (!prior) throw e;
      id = prior;
    }
    const [row] = await this.db
      .select({
        id: stockWriteOffs.id,
        productId: stockWriteOffs.productId,
        qty: stockWriteOffs.qty,
        reason: stockWriteOffs.reason,
        note: stockWriteOffs.note,
        costTotal: stockWriteOffs.costTotal,
        createdAt: stockWriteOffs.createdAt,
      })
      .from(stockWriteOffs)
      .where(
        and(eq(stockWriteOffs.tenantId, tenantId), eq(stockWriteOffs.id, id)),
      );
    const { onHand } = await this.productStock(tenantId, productId);
    return {
      ...row,
      reasonLabel: WRITE_OFF_REASON_LABELS[row.reason],
      onHand,
    };
  }

  /** `POST /stock/opening`: once per product (later stock is a purchase or opname, U6). */
  async opening(
    tenantId: string,
    actorId: string,
    input: {
      productId: string;
      qty: number;
      unitCost?: number;
      expiresAt?: string;
    },
  ) {
    return this.db.transaction(async (tx) => {
      const p = await this.tracked(tx, tenantId, input.productId);
      // Serialize two concurrent openings of one product on the product row.
      await tx.execute(
        sql`select 1 from pos.products where id = ${input.productId} for no key update`,
      );
      const [any] = await tx
        .select({ id: stockBatches.id })
        .from(stockBatches)
        .where(
          and(
            eq(stockBatches.tenantId, tenantId),
            eq(stockBatches.productId, input.productId),
          ),
        )
        .limit(1);
      if (any)
        throw new ConflictException(
          'Stok awal sudah dicatat; tambah stok lewat pembelian atau hitung stok',
        );
      return this.receive(tx, {
        tenantId,
        productId: input.productId,
        qty: input.qty,
        unitCost: input.unitCost ?? p.costPrice,
        source: 'opening',
        actorId,
        expiresAt: input.expiresAt,
      });
    });
  }
}
