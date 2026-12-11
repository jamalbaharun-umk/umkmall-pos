import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { and, eq, gt, lte, sql } from 'drizzle-orm';
import { storeToday } from '../common/store-day';
import { loadEnv } from '../config';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { aiCreditAccounts, aiCreditHolds, aiCreditLedger } from '../db/schema';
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
   * The store's account, locked until the transaction ends; made on first use. A new store month replaces what is
   * left of the free credits with the month's grant (an `expiry` row for the rest, then a `grant` row).
   */
  private async lock(tx: Tx, tenantId: string) {
    await tx
      .insert(aiCreditAccounts)
      .values({ tenantId })
      .onConflictDoNothing({ target: aiCreditAccounts.tenantId });
    const [account] = await tx
      .select({
        freeCredits: aiCreditAccounts.freeCredits,
        freePeriod: aiCreditAccounts.freePeriod,
        paidCredits: aiCreditAccounts.paidCredits,
        period: sql<string>`to_char(${storeToday(tenantId)}, 'YYYY-MM')`,
      })
      .from(aiCreditAccounts)
      .where(eq(aiCreditAccounts.tenantId, tenantId))
      .for('update');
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
