import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { recordAudit } from '../audit/record';
import { storeDayOf, storeToday } from '../common/store-day';
import { loadEnv } from '../config';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  aiCreditAccounts,
  aiCreditHolds,
  aiCreditLedger,
  aiCreditPurchases,
} from '../db/schema';
import { PAID_CREDIT_MONTHS } from './packages';
import {
  costMicroUsd,
  creditsFor,
  type ModelPrice,
  type TokenUsage,
} from './credits';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** The staff member a model call is for. Owners and cashiers only: an agent or a helper has no assistant. */
export type QuotaActor = {
  tenantId: string;
  kind: 'owner' | 'cashier';
  id: string;
};

/** The model that answered a call, with the list price its credits are counted from (`aiSettings`). */
export type ChargedModel = {
  provider: string;
  model: string;
  price: ModelPrice;
};

export type QuotaBalance = {
  /** Store month (Asia/Jakarta) of the free credits, 'YYYY-MM'. */
  period: string;
  freeCredits: number;
  paidCredits: number;
  /** Credits set aside for calls still running. */
  heldCredits: number;
  /** What a new call may use: free + paid - held, never below zero. */
  availableCredits: number;
  freeCreditsMonthly: number;
};

/** A hold lives this long; a call still running after it (or one that crashed) no longer blocks the credits. */
export const HOLD_TTL_SECONDS = 600;

/** Asisten otomatis never spends the store's last credits: these stay for questions (design 81). */
export const AUTO_RESERVE_CREDITS = 30;

export const quotaExhausted = () =>
  new HttpException(
    {
      message:
        'Kuota asisten habis. Pemilik toko bisa membeli kuota, atau tunggu kuota gratis bulan depan.',
      code: 'quota_exhausted',
    },
    HttpStatus.PAYMENT_REQUIRED,
  );

/**
 * The store's assistant credits (plan 2026-12-11-001, unit A1). Every change locks the store's account row, so
 * "read the balance, check, write" is one step: two calls at once never spend the same credits and a balance never
 * goes below zero. Every change writes its ledger row in the same transaction.
 */
@Injectable()
export class QuotaService {
  private readonly env = loadEnv();

  constructor(@InjectDb() private readonly db: Db) {}

  balance(tenantId: string): Promise<QuotaBalance> {
    return this.db.transaction(async (tx) => {
      const account = await this.lock(tx, tenantId);
      return this.view(tx, tenantId, account);
    });
  }

  /**
   * Sets aside `credits` for a call about to run (at most what one call can cost). Answers 402 `quota_exhausted` when
   * the store has fewer available credits than that.
   */
  hold(actor: QuotaActor, credits: number): Promise<{ holdId: string }> {
    if (!Number.isInteger(credits) || credits <= 0)
      throw new Error('A hold is a positive whole number of credits');
    return this.db.transaction(async (tx) => {
      const account = await this.lock(tx, actor.tenantId);
      const view = await this.view(tx, actor.tenantId, account);
      if (view.availableCredits < credits) throw quotaExhausted();
      const [row] = await tx
        .insert(aiCreditHolds)
        .values({
          tenantId: actor.tenantId,
          actorKind: actor.kind,
          actorId: actor.id,
          credits,
          expiresAt: sql`now() + make_interval(secs => ${HOLD_TTL_SECONDS})`,
        })
        .returning({ id: aiCreditHolds.id });
      return { holdId: row.id };
    });
  }

  /**
   * Holds `max` credits for a call, or all the store has left when that is less (the charge after is capped at what
   * is left anyway). 402 `quota_exhausted` when nothing is left. Answers the credits held.
   */
  holdUpTo(
    actor: QuotaActor,
    max: number,
  ): Promise<{ holdId: string; credits: number }> {
    return this.db.transaction(async (tx) => {
      const account = await this.lock(tx, actor.tenantId);
      const view = await this.view(tx, actor.tenantId, account);
      const credits = Math.min(max, view.availableCredits);
      if (credits <= 0) throw quotaExhausted();
      const [row] = await tx
        .insert(aiCreditHolds)
        .values({
          tenantId: actor.tenantId,
          actorKind: actor.kind,
          actorId: actor.id,
          credits,
          expiresAt: sql`now() + make_interval(secs => ${HOLD_TTL_SECONDS})`,
        })
        .returning({ id: aiCreditHolds.id });
      return { holdId: row.id, credits };
    });
  }

  /**
   * Holds `credits` for one automatic message (A5, design 81), or answers why it may not run: `quota` when it would
   * leave the store fewer than `AUTO_RESERVE_CREDITS` for questions, `cap` when the month's automatic messages would
   * pass `cap`. Decided under the account lock, like every change.
   */
  holdAuto(
    actor: QuotaActor,
    credits: number,
    cap: number,
  ): Promise<{ holdId: string } | { paused: 'quota' | 'cap' }> {
    if (!Number.isInteger(credits) || credits <= 0)
      throw new Error('A hold is a positive whole number of credits');
    return this.db.transaction(async (tx) => {
      const account = await this.lock(tx, actor.tenantId);
      const view = await this.view(tx, actor.tenantId, account);
      if (view.availableCredits - credits < AUTO_RESERVE_CREDITS)
        return { paused: 'quota' as const };
      if ((await this.autoSpent(tx, actor.tenantId)) + credits > cap)
        return { paused: 'cap' as const };
      const [row] = await tx
        .insert(aiCreditHolds)
        .values({
          tenantId: actor.tenantId,
          actorKind: actor.kind,
          actorId: actor.id,
          credits,
          expiresAt: sql`now() + make_interval(secs => ${HOLD_TTL_SECONDS})`,
        })
        .returning({ id: aiCreditHolds.id });
      return { holdId: row.id };
    });
  }

  /** Credits the store's automatic messages used this store month. */
  async autoSpentThisMonth(tenantId: string): Promise<number> {
    return this.db.transaction((tx) => this.autoSpent(tx, tenantId));
  }

  private async autoSpent(tx: Tx, tenantId: string): Promise<number> {
    const [{ spent }] = await tx
      .select({
        spent: sql<number>`coalesce(sum(-(${aiCreditLedger.freeDelta} + ${aiCreditLedger.paidDelta})), 0)::int`,
      })
      .from(aiCreditLedger)
      .where(
        and(
          eq(aiCreditLedger.tenantId, tenantId),
          eq(aiCreditLedger.kind, 'usage'),
          sql`${aiCreditLedger.ref} like 'auto:%'`,
          sql`date_trunc('month', ${storeDayOf(tenantId, aiCreditLedger.createdAt)}) = date_trunc('month', ${storeToday(tenantId)})`,
        ),
      );
    return spent;
  }

  /**
   * An automatic message was made: its hold is dropped and it costs its fixed price (`credits`), free credits
   * first, never below zero. `ref` names the message (`auto:<id>`): a second settle of it charges nothing.
   * `costMicro` is what the call cost us when it is not tokens (a Composio tool call); else it is counted from them.
   */
  settleFlat(
    actor: QuotaActor,
    holdId: string,
    credits: number,
    ref: string,
    usage: TokenUsage,
    charged: ChargedModel,
    costMicro?: number,
  ): Promise<{ creditsCharged: number }> {
    return this.db.transaction(async (tx) => {
      const account = await this.lock(tx, actor.tenantId);
      await tx
        .delete(aiCreditHolds)
        .where(
          and(
            eq(aiCreditHolds.tenantId, actor.tenantId),
            eq(aiCreditHolds.id, holdId),
          ),
        );
      const fromFree = Math.min(credits, account.freeCredits);
      const fromPaid = Math.min(credits - fromFree, account.paidCredits);
      const written = await tx
        .insert(aiCreditLedger)
        .values({
          tenantId: actor.tenantId,
          kind: 'usage',
          freeDelta: -fromFree,
          paidDelta: -fromPaid,
          actorKind: actor.kind,
          actorId: actor.id,
          provider: charged.provider,
          model: charged.model,
          inputTokens: usage.input,
          outputTokens: usage.output,
          cacheReadTokens: usage.cacheRead ?? 0,
          cacheWriteTokens: usage.cacheWrite ?? 0,
          costMicroUsd: costMicro ?? costMicroUsd(usage, charged.price),
          creditsDue: credits,
          ref,
        })
        .onConflictDoNothing({
          target: [aiCreditLedger.tenantId, aiCreditLedger.ref],
          where: sql`${aiCreditLedger.kind} = 'usage'`,
        })
        .returning({ id: aiCreditLedger.id });
      if (written.length === 0) return { creditsCharged: 0 };
      await this.drawLots(tx, actor.tenantId, fromPaid);
      if (fromFree + fromPaid > 0) {
        await tx
          .update(aiCreditAccounts)
          .set({
            freeCredits: account.freeCredits - fromFree,
            paidCredits: account.paidCredits - fromPaid,
            updatedAt: new Date(),
          })
          .where(eq(aiCreditAccounts.tenantId, actor.tenantId));
      }
      return { creditsCharged: fromFree + fromPaid };
    });
  }

  /** The store's calendar date (its timezone, default Asia/Jakarta), YYYY-MM-DD. */
  async today(tenantId: string): Promise<string> {
    const [row] = await this.db.execute<{ today: string }>(
      sql`select to_char(${storeToday(tenantId)}, 'YYYY-MM-DD') as today`,
    );
    return row.today;
  }

  /** The call failed before the model answered anything billable: give the credits back. */
  async release(tenantId: string, holdId: string): Promise<void> {
    await this.db
      .delete(aiCreditHolds)
      .where(
        and(eq(aiCreditHolds.tenantId, tenantId), eq(aiCreditHolds.id, holdId)),
      );
  }

  /**
   * The call ended: its hold is dropped and its real use is charged, free credits first. A call that cost more than
   * the store had left is charged what was left (never below zero); the ledger keeps what it came to (`creditsDue`).
   */
  settle(
    actor: QuotaActor,
    holdId: string,
    usage: TokenUsage,
    charged: ChargedModel,
  ): Promise<{ creditsDue: number; creditsCharged: number }> {
    const cost = costMicroUsd(usage, charged.price);
    const due = creditsFor(cost, this.env.AI_CREDIT_COST_MICRO_USD);
    return this.db.transaction(async (tx) => {
      const account = await this.lock(tx, actor.tenantId);
      await tx
        .delete(aiCreditHolds)
        .where(
          and(
            eq(aiCreditHolds.tenantId, actor.tenantId),
            eq(aiCreditHolds.id, holdId),
          ),
        );
      const fromFree = Math.min(due, account.freeCredits);
      const fromPaid = Math.min(due - fromFree, account.paidCredits);
      // The hold id is the usage row's ref (unique per store for usage rows): a second settle of the same hold
      // writes nothing and charges nothing.
      const written = await tx
        .insert(aiCreditLedger)
        .values({
          tenantId: actor.tenantId,
          kind: 'usage',
          freeDelta: -fromFree,
          paidDelta: -fromPaid,
          actorKind: actor.kind,
          actorId: actor.id,
          provider: charged.provider,
          model: charged.model,
          inputTokens: usage.input,
          outputTokens: usage.output,
          cacheReadTokens: usage.cacheRead ?? 0,
          cacheWriteTokens: usage.cacheWrite ?? 0,
          costMicroUsd: cost,
          creditsDue: due,
          ref: holdId,
        })
        .onConflictDoNothing({
          target: [aiCreditLedger.tenantId, aiCreditLedger.ref],
          where: sql`${aiCreditLedger.kind} = 'usage'`,
        })
        .returning({ id: aiCreditLedger.id });
      if (written.length === 0) return { creditsDue: due, creditsCharged: 0 };
      await this.drawLots(tx, actor.tenantId, fromPaid);
      if (fromFree + fromPaid > 0) {
        await tx
          .update(aiCreditAccounts)
          .set({
            freeCredits: account.freeCredits - fromFree,
            paidCredits: account.paidCredits - fromPaid,
            updatedAt: new Date(),
          })
          .where(eq(aiCreditAccounts.tenantId, actor.tenantId));
      }
      return { creditsDue: due, creditsCharged: fromFree + fromPaid };
    });
  }

  /**
   * A purchase was paid (A4): its credits are granted, once. Under the account lock, the purchase moves from
   * `awaiting_payment` to `paid` (the one statement that decides: a second caller changes no row and grants
   * nothing), the `purchase` ledger row is written and the paid balance goes up, with the audit row, all in one
   * transaction. Answers false when the purchase was no longer waiting.
   */
  grantPurchase(
    tenantId: string,
    purchaseId: string,
    payment: { id: string; paidAt: Date },
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const account = await this.lock(tx, tenantId);
      const [paid] = await tx
        .update(aiCreditPurchases)
        .set({
          status: 'paid',
          paymentId: payment.id,
          paidAt: payment.paidAt,
          creditsExpireAt: sql`${payment.paidAt.toISOString()}::timestamptz + make_interval(months => ${PAID_CREDIT_MONTHS})`,
          creditsLeft: sql`${aiCreditPurchases.credits}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(aiCreditPurchases.tenantId, tenantId),
            eq(aiCreditPurchases.id, purchaseId),
            eq(aiCreditPurchases.status, 'awaiting_payment'),
          ),
        )
        .returning({
          credits: aiCreditPurchases.credits,
          amount: aiCreditPurchases.amount,
          packageCode: aiCreditPurchases.packageCode,
          actorKind: aiCreditPurchases.actorKind,
          actorId: aiCreditPurchases.actorId,
        });
      if (!paid) return false;
      await tx.insert(aiCreditLedger).values({
        tenantId,
        kind: 'purchase',
        paidDelta: paid.credits,
        actorKind: paid.actorKind,
        actorId: paid.actorId,
        ref: purchaseId,
      });
      await tx
        .update(aiCreditAccounts)
        .set({
          paidCredits: account.paidCredits + paid.credits,
          updatedAt: new Date(),
        })
        .where(eq(aiCreditAccounts.tenantId, tenantId));
      // The buyer is the actor, also when the job or a poll learned of the payment.
      await recordAudit(
        tx,
        { tenantId, kind: paid.actorKind, actorId: paid.actorId },
        'ai_credit_purchase',
        {
          target: { type: 'ai_credit_purchase', id: purchaseId },
          details: {
            package: paid.packageCode,
            credits: paid.credits,
            amount: paid.amount,
          },
        },
      );
      return true;
    });
  }

  /**
   * Takes `credits` out of the paid lots, the one that expires first going first. Credits the account holds
   * outside any lot (none are sold that way) are simply left to the balance. Called under the account lock.
   */
  private async drawLots(tx: Tx, tenantId: string, credits: number) {
    if (credits <= 0) return;
    const lots = await tx
      .select({ id: aiCreditPurchases.id, left: aiCreditPurchases.creditsLeft })
      .from(aiCreditPurchases)
      .where(
        and(
          eq(aiCreditPurchases.tenantId, tenantId),
          gt(aiCreditPurchases.creditsLeft, 0),
        ),
      )
      .orderBy(
        asc(aiCreditPurchases.creditsExpireAt),
        asc(aiCreditPurchases.createdAt),
        asc(aiCreditPurchases.id),
      );
    let need = credits;
    for (const lot of lots) {
      if (need <= 0) break;
      const take = Math.min(need, lot.left);
      await tx
        .update(aiCreditPurchases)
        .set({ creditsLeft: lot.left - take, updatedAt: new Date() })
        .where(
          and(
            eq(aiCreditPurchases.tenantId, tenantId),
            eq(aiCreditPurchases.id, lot.id),
          ),
        );
      need -= take;
    }
  }

  /**
   * Paid credits end 12 months after their purchase: what is left of a lot past `credits_expire_at` leaves the
   * balance, with an `expiry` ledger row naming the purchase. Called under the account lock, so a call that is
   * charged at the same moment sees the balance either before or after, never half. Answers the paid balance.
   */
  private async expireLots(
    tx: Tx,
    tenantId: string,
    paidCredits: number,
  ): Promise<number> {
    const lots = await tx
      .select({ id: aiCreditPurchases.id, left: aiCreditPurchases.creditsLeft })
      .from(aiCreditPurchases)
      .where(
        and(
          eq(aiCreditPurchases.tenantId, tenantId),
          gt(aiCreditPurchases.creditsLeft, 0),
          lte(aiCreditPurchases.creditsExpireAt, sql`now()`),
        ),
      );
    if (lots.length === 0) return paidCredits;
    let left = paidCredits;
    for (const lot of lots) {
      const gone = Math.min(lot.left, left);
      left -= gone;
      await tx.insert(aiCreditLedger).values({
        tenantId,
        kind: 'expiry',
        paidDelta: -gone,
        ref: lot.id,
      });
    }
    await tx
      .update(aiCreditPurchases)
      .set({ creditsLeft: 0, updatedAt: new Date() })
      .where(
        and(
          eq(aiCreditPurchases.tenantId, tenantId),
          inArray(
            aiCreditPurchases.id,
            lots.map((l) => l.id),
          ),
        ),
      );
    await tx
      .update(aiCreditAccounts)
      .set({ paidCredits: left, updatedAt: new Date() })
      .where(eq(aiCreditAccounts.tenantId, tenantId));
    return left;
  }

  /**
   * The store's account, locked until the transaction ends; made on first use. A new store month replaces what is
   * left of the free credits with the month's grant (an `expiry` row for the rest, then a `grant` row), and paid
   * credits past their 12 months expire (`expireLots`).
   */
  private async lock(tx: Tx, tenantId: string) {
    await tx
      .insert(aiCreditAccounts)
      .values({ tenantId })
      .onConflictDoNothing({ target: aiCreditAccounts.tenantId });
    const [locked] = await tx
      .select({
        freeCredits: aiCreditAccounts.freeCredits,
        freePeriod: aiCreditAccounts.freePeriod,
        paidCredits: aiCreditAccounts.paidCredits,
        period: sql<string>`to_char(${storeToday(tenantId)}, 'YYYY-MM')`,
      })
      .from(aiCreditAccounts)
      .where(eq(aiCreditAccounts.tenantId, tenantId))
      .for('update');
    const account = {
      ...locked,
      paidCredits: await this.expireLots(tx, tenantId, locked.paidCredits),
    };
    if (account.freePeriod === account.period) return account;

    const monthly = this.env.AI_FREE_CREDITS_MONTHLY;
    if (account.freeCredits > 0) {
      await tx.insert(aiCreditLedger).values({
        tenantId,
        kind: 'expiry',
        freeDelta: -account.freeCredits,
        ref: account.freePeriod,
      });
    }
    if (monthly > 0) {
      await tx.insert(aiCreditLedger).values({
        tenantId,
        kind: 'grant',
        freeDelta: monthly,
        ref: account.period,
      });
    }
    await tx
      .update(aiCreditAccounts)
      .set({
        freeCredits: monthly,
        freePeriod: account.period,
        updatedAt: new Date(),
      })
      .where(eq(aiCreditAccounts.tenantId, tenantId));
    return { ...account, freeCredits: monthly, freePeriod: account.period };
  }

  private async view(
    tx: Tx,
    tenantId: string,
    account: { freeCredits: number; paidCredits: number; period: string },
  ): Promise<QuotaBalance> {
    // Expired holds are dropped here, under the account lock, so they never pile up.
    await tx
      .delete(aiCreditHolds)
      .where(
        and(
          eq(aiCreditHolds.tenantId, tenantId),
          lte(aiCreditHolds.expiresAt, sql`now()`),
        ),
      );
    const [{ held }] = await tx
      .select({
        held: sql<number>`coalesce(sum(${aiCreditHolds.credits}), 0)::int`,
      })
      .from(aiCreditHolds)
      .where(
        and(
          eq(aiCreditHolds.tenantId, tenantId),
          gt(aiCreditHolds.expiresAt, sql`now()`),
        ),
      );
    return {
      period: account.period,
      freeCredits: account.freeCredits,
      paidCredits: account.paidCredits,
      heldCredits: held,
      availableCredits: Math.max(
        0,
        account.freeCredits + account.paidCredits - held,
      ),
      freeCreditsMonthly: this.env.AI_FREE_CREDITS_MONTHLY,
    };
  }
}
