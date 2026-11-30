import { and, eq, inArray, or } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import {
  CASH_CORRECTION_REASON_LABELS,
  cashCorrections,
  MANUAL_CASH_REASON_LABELS,
  manualCashEntries,
} from '../db/schema';

/** A correction as a ledger list shows it, next to the entry it undid and next to its own reversing line. */
export type CorrectionMark = {
  id: string;
  mode: 'cancel' | 'correct';
  reasonCode: string;
  reasonLabel: string;
  note: string | null;
  /** The corrected entry's own label: its reason ("Setor ke bank") or "Setoran penagih". */
  targetLabel: string;
  originalAmount: number;
  correctedAmount: number;
  adjustment: number;
};

/**
 * The corrections (UMK-2173) behind a page of ledger rows, one query: `byTarget` by the corrected entry's id (a
 * manual entry's or a deposit's, the ledger rows' `ref_id`), `byId` by the correction's own id (the `ref_id` of a
 * `cash_correction` line).
 */
export async function correctionMarks(
  db: Db,
  tenantId: string,
  refIds: (string | null)[],
) {
  const ids = [...new Set(refIds.filter((x): x is string => !!x))];
  const byTarget = new Map<string, CorrectionMark>();
  const byId = new Map<string, CorrectionMark>();
  if (ids.length === 0) return { byTarget, byId };
  const c = cashCorrections;
  const rows = await db
    .select({
      id: c.id,
      targetId: c.targetId,
      mode: c.mode,
      reasonCode: c.reasonCode,
      note: c.note,
      originalAmount: c.originalAmount,
      correctedAmount: c.correctedAmount,
      adjustment: c.adjustment,
      manualReason: manualCashEntries.reason,
    })
    .from(c)
    .leftJoin(
      manualCashEntries,
      and(
        eq(manualCashEntries.tenantId, c.tenantId),
        eq(manualCashEntries.id, c.targetId),
        eq(c.targetType, 'manual_entry'),
      ),
    )
    .where(
      and(
        eq(c.tenantId, tenantId),
        or(inArray(c.targetId, ids), inArray(c.id, ids)),
      ),
    );
  for (const { targetId, manualReason, ...r } of rows) {
    const mark: CorrectionMark = {
      ...r,
      reasonLabel: CASH_CORRECTION_REASON_LABELS[r.reasonCode],
      targetLabel: manualReason
        ? MANUAL_CASH_REASON_LABELS[manualReason]
        : 'Setoran penagih',
    };
    byTarget.set(targetId, mark);
    byId.set(r.id, mark);
  }
  return { byTarget, byId };
}
