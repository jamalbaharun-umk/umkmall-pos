import { ConflictException } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { fieldError, formatRupiah } from '../common/validation';
import { members, receivables } from '../db/schema';
import type { Tx } from '../stock/stock.service';

/** UMK-2167: a kasbon that would take the customer past their limit, without the owner's approval. */
export const CREDIT_LIMIT_EXCEEDED = 'credit_limit_exceeded';

export type MemberCredit = {
  creditLimit: number | null;
  defaultDueDays: number;
  /** What the customer still owes over every open kasbon. */
  owed: number;
};

/**
 * The customer's limit and open balance, under the customer's row lock: two kasbon sales of one customer, or a sale
 * and the customer's deletion, run one after the other, so neither reads a balance the other is about to change.
 */
export async function lockMemberCredit(
  tx: Tx,
  tenantId: string,
  memberId: string,
): Promise<MemberCredit> {
  const [m] = await tx
    .select({
      creditLimit: members.creditLimit,
      defaultDueDays: members.defaultDueDays,
    })
    .from(members)
    .where(
      and(
        eq(members.tenantId, tenantId),
        eq(members.id, memberId),
        isNull(members.deletedAt),
      ),
    )
    .for('update');
  // Deleted between the sale's checks and this lock: a field error, never a TypeError (PR 156 review).
  if (!m) throw fieldError('memberId', 'Pelanggan tidak ditemukan');
  const owed = await openBalance(tx, tenantId, memberId);
  return { creditLimit: m.creditLimit, defaultDueDays: m.defaultDueDays, owed };
}

export async function openBalance(
  db: Pick<Tx, 'select'>,
  tenantId: string,
  memberId: string,
) {
  const [r] = await db
    .select({ owed: sql<string>`coalesce(sum(${receivables.rest}), 0)` })
    .from(receivables)
    .where(
      and(
        eq(receivables.tenantId, tenantId),
        eq(receivables.memberId, memberId),
        gt(receivables.rest, 0),
      ),
    );
  return Number(r.owed);
}

/** True when `amount` more would take the customer past a limit they have. */
export const overLimit = (c: MemberCredit, amount: number) =>
  c.creditLimit !== null && c.owed + amount > c.creditLimit;

/**
 * 409 with what the till's "Melewati batas utang" screen shows: the limit, what is owed, this kasbon and the most it
 * may still be without approval (never below 0).
 */
export function creditLimitExceeded(c: MemberCredit, amount: number) {
  const limit = c.creditLimit ?? 0;
  const maxAllowed = Math.max(0, limit - c.owed);
  return new ConflictException({
    message: `Kasbon melewati batas utang ${formatRupiah(limit)}. Sudah berutang ${formatRupiah(c.owed)}, kasbon ini ${formatRupiah(amount)}.`,
    code: CREDIT_LIMIT_EXCEEDED,
    limit,
    owed: c.owed,
    amount,
    maxAllowed,
  });
}
