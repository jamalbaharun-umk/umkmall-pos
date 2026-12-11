import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, lt, sql } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  aiCreditPurchases,
  paymentSyncIssues,
  storeProfiles,
} from '../db/schema';
import type { CreditPackage } from './packages';
import { QuotaService, type QuotaActor } from './quota.service';

export type PurchaseRow = typeof aiCreditPurchases.$inferSelect;

/** How a purchase that was never paid ended. */
export type ClosedStatus = 'expired' | 'failed' | 'cancelled';

/**
 * The store's credit purchases in the database (plan 2026-12-11-005, unit A4). Every query filters the tenant, which
 * comes from the session or from the purchase row the job is working on. Nothing here talks to payment-api: the
 * payment's side is `payments-client/credit-payments.service.ts`, which reads a row, asks, and then calls back here.
 */
@Injectable()
export class CreditPurchases {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly quota: QuotaService,
  ) {}

  /**
   * Writes the purchase before anything is billed. The key is the request's `Idempotency-Key`: a repeat answers the
   * first purchase, and the same key for another package is refused.
   */
  async create(
    actor: QuotaActor,
    pack: CreditPackage,
    method: string,
    key: string,
  ): Promise<{ created: boolean; purchase: PurchaseRow }> {
    const [made] = await this.db
      .insert(aiCreditPurchases)
      .values({
        tenantId: actor.tenantId,
        packageCode: pack.code,
        amount: pack.price,
        credits: pack.credits,
        method,
        actorKind: actor.kind,
        actorId: actor.id,
        idempotencyKey: key,
      })
      .onConflictDoNothing({
        target: [aiCreditPurchases.tenantId, aiCreditPurchases.idempotencyKey],
      })
      .returning();
    if (made) return { created: true, purchase: made };
    const [first] = await this.db
      .select()
      .from(aiCreditPurchases)
      .where(
        and(
          eq(aiCreditPurchases.tenantId, actor.tenantId),
          eq(aiCreditPurchases.idempotencyKey, key),
        ),
      );
    if (!first || first.packageCode !== pack.code)
      throw new ConflictException({
        message: 'Permintaan ini sudah dipakai untuk pembelian lain.',
        code: 'idempotency_key_reused',
      });
    return { created: false, purchase: first };
  }

  /** 404 for an id that is not this store's, exactly like one that does not exist. */
  async find(tenantId: string, id: string): Promise<PurchaseRow> {
    const [row] = await this.db
      .select()
      .from(aiCreditPurchases)
      .where(
        and(
          eq(aiCreditPurchases.tenantId, tenantId),
          eq(aiCreditPurchases.id, id),
        ),
      );
    if (!row) throw new NotFoundException();
    return row;
  }

  async list(tenantId: string, q: { page: number; perPage: number }) {
    const where = eq(aiCreditPurchases.tenantId, tenantId);
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(aiCreditPurchases)
      .where(where);
    const items = await this.db
      .select()
      .from(aiCreditPurchases)
      .where(where)
      .orderBy(desc(aiCreditPurchases.createdAt), desc(aiCreditPurchases.id))
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage);
    return { items, page: q.page, perPage: q.perPage, total };
  }

  /** payment-api's id of the bill, kept once it is known. */
  async keepPaymentId(tenantId: string, id: string, paymentId: string) {
    await this.db
      .update(aiCreditPurchases)
      .set({ paymentId, updatedAt: new Date() })
      .where(
        and(
          eq(aiCreditPurchases.tenantId, tenantId),
          eq(aiCreditPurchases.id, id),
          eq(aiCreditPurchases.status, 'awaiting_payment'),
        ),
      );
  }

  /** payment-api said paid: the credits are granted, once (`QuotaService.grantPurchase`). */
  grant(
    tenantId: string,
    id: string,
    payment: { id: string; paidAt: Date },
  ): Promise<boolean> {
    return this.quota.grantPurchase(tenantId, id, payment);
  }

  /** payment-api said the bill is closed unpaid. Only a purchase still waiting moves; a paid one never does. */
  async close(
    tenantId: string,
    id: string,
    status: ClosedStatus,
    paymentId: string,
  ): Promise<void> {
    await this.db
      .update(aiCreditPurchases)
      .set({ status, paymentId, closedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(aiCreditPurchases.tenantId, tenantId),
          eq(aiCreditPurchases.id, id),
          eq(aiCreditPurchases.status, 'awaiting_payment'),
        ),
      );
  }

  /** The job's rows: purchases still waiting that are older than `before`, across stores, parked ones left out. */
  waitingSince(before: Date, limit: number) {
    return this.db
      .select({
        id: aiCreditPurchases.id,
        tenantId: aiCreditPurchases.tenantId,
      })
      .from(aiCreditPurchases)
      .where(
        and(
          eq(aiCreditPurchases.status, 'awaiting_payment'),
          lt(aiCreditPurchases.createdAt, before),
          sql`not exists (
            select 1 from ${paymentSyncIssues}
            where ${paymentSyncIssues.kind} = 'credit_purchase'
              and ${paymentSyncIssues.refId} = ${aiCreditPurchases.id}
              and ${paymentSyncIssues.parkedAt} is not null)`,
        ),
      )
      .orderBy(asc(aiCreditPurchases.createdAt))
      .limit(limit);
  }

  /** The buyer's name on a receipt: the store's own name, or null before the store has a profile. */
  async storeName(tenantId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ name: storeProfiles.name })
      .from(storeProfiles)
      .where(eq(storeProfiles.tenantId, tenantId));
    return row?.name ?? null;
  }
}
