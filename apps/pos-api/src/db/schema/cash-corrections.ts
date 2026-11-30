import { sql } from 'drizzle-orm';
import { check, index, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, pos, rupiah } from './_base';
import { ACTOR_KINDS } from './sales';
import { tenants } from './tenants';

// UMK-2173 a drawer entry or a collector deposit typed wrong: never changed or deleted, but undone by one
// correction row and its reversing ledger line (kind `cash_correction`). Written only by
// src/cash-corrections/cash-corrections.service.ts. Append-only.

/** What was corrected: a `pos.manual_cash_entries` row or a `pos.store_cash_deposits` row. */
export const CASH_CORRECTION_TARGETS = [
  'manual_entry',
  'collector_deposit',
] as const;
export type CashCorrectionTarget = (typeof CASH_CORRECTION_TARGETS)[number];

/** `cancel`: the entry of a still open shift, reversed in that shift. `correct`: a closed shift's, through store cash. */
export const CASH_CORRECTION_MODES = ['cancel', 'correct'] as const;

/** Where the reversing line was written. */
export const CASH_CORRECTION_LANDS = ['shift', 'store_cash'] as const;

/** Why the entry was wrong; `other` needs a note. */
export const CASH_CORRECTION_REASONS = [
  'typo',
  'duplicate',
  'not_happened',
  'other',
] as const;
export type CashCorrectionReason = (typeof CASH_CORRECTION_REASONS)[number];
export const CASH_CORRECTION_REASON_LABELS: Record<
  CashCorrectionReason,
  string
> = {
  typo: 'Salah ketik',
  duplicate: 'Tercatat dua kali',
  not_happened: 'Tidak jadi',
  other: 'Lainnya',
};

/** Owner decision: the owner's PIN approves a cancel or a correction whose amount is above this (rupiah). */
export const CASH_CORRECTION_PIN_ABOVE = 100_000;

export const cashCorrections = pos
  .table(
    'cash_corrections',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      targetType: text('target_type', {
        enum: CASH_CORRECTION_TARGETS,
      }).notNull(),
      targetId: uuid('target_id').notNull(),
      // The shift the corrected entry was in; null for a deposit from before the drawer rule.
      shiftId: uuid('shift_id'),
      mode: text('mode', { enum: CASH_CORRECTION_MODES }).notNull(),
      originalAmount: rupiah('original_amount').notNull(),
      // 0 when the entry is cancelled outright.
      correctedAmount: rupiah('corrected_amount').notNull(),
      // Signed: what the reversing line added to (+) or took from (−) the cash where it landed.
      adjustment: rupiah('adjustment').notNull(),
      lands: text('lands', { enum: CASH_CORRECTION_LANDS }).notNull(),
      reasonCode: text('reason_code', {
        enum: CASH_CORRECTION_REASONS,
      }).notNull(),
      note: text('note'),
      // Who approved it with their PIN: the owner (a Batalkan above the limit) or another admin or the owner (every
      // Koreksi of a closed shift); null when no PIN was needed.
      approvedBy: uuid('approved_by'),
      actorId: uuid('actor_id').notNull(),
      actorKind: text('actor_kind', { enum: ACTOR_KINDS }).notNull(),
      idempotencyKey: text('idempotency_key').notNull(),
      requestHash: text('request_hash').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      index('cash_corrections_shift_idx').on(t.tenantId, t.shiftId),
      uniqueIndex('cash_corrections_tenant_key_uq').on(
        t.tenantId,
        t.idempotencyKey,
      ),
      // An entry is corrected once: a second correction of the same entry fails instead of reversing it twice.
      uniqueIndex('cash_corrections_target_uq').on(
        t.tenantId,
        t.targetType,
        t.targetId,
      ),
      check(
        'cash_corrections_ck',
        sql`${t.originalAmount} > 0 and ${t.correctedAmount} >= 0
          and ${t.correctedAmount} <> ${t.originalAmount} and ${t.adjustment} <> 0
          and (${t.mode} = 'correct' or ${t.correctedAmount} = 0)`,
      ),
    ],
  )
  .enableRLS();
