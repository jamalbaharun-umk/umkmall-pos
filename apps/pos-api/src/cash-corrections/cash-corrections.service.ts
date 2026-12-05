import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { recordAudit } from '../audit/record';
import { isSelfApproval } from '../sales/line-discount';
import {
  codedError,
  formatRupiah,
  DrawerRupiah,
  UuidField,
} from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import {
  CASH_CORRECTION_PIN_ABOVE,
  CASH_CORRECTION_REASON_LABELS,
  CASH_CORRECTION_REASONS,
  type CashCorrectionTarget,
  cashCorrections,
  MANUAL_CASH_REASON_LABELS,
  manualCashEntries,
  shifts,
  staff,
  storeCashDeposits,
  tenants,
} from '../db/schema';
import {
  assertPersonAtTill,
  recordShiftCashInShift,
} from '../shifts/cash-ledger';
import { ShiftsService } from '../shifts/shifts.service';
import { isUniqueViolation } from '../staff/http';
import type { Tx } from '../stock/stock.service';
import { StoreCashDepositsService } from '../store-cash/store-cash-deposits.service';
import {
  assertStoreCashCovers,
  recordStoreCash,
} from '../store-cash/store-cash-ledger';
import type { PosSession } from '../tenancy/session';
import { VoidPins } from '../void/void-pin';
import { VoidPin } from '../void/void.schemas';

const reasonFields = {
  reasonCode: z.enum(CASH_CORRECTION_REASONS, {
    errorMap: () => ({ message: 'Pilih alasan' }),
  }),
  note: z.string().trim().max(200).optional(),
  // Batalkan: the owner's PIN, needed only above CASH_CORRECTION_PIN_ABOVE.
  // Koreksi of a closed shift: the PIN of `approverId`, a second person (owner ruling 2026-11-26); above
  // CASH_CORRECTION_PIN_ABOVE that person is the owner (owner ruling 2026-12-05).
  pin: VoidPin.optional(),
  approverId: UuidField.optional(),
};
const noteForOther = (
  v: { reasonCode: string; note?: string },
  ctx: z.RefinementCtx,
) => {
  if (v.reasonCode === 'other' && !v.note)
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['note'],
      message: 'Catatan wajib diisi untuk alasan Lainnya',
    });
};

export const CancelInput = z
  .object(reasonFields)
  .strict()
  .superRefine(noteForOther);
export const CorrectInput = z
  .object({ amount: DrawerRupiah, ...reasonFields })
  .strict()
  .superRefine(noteForOther);
export type CancelInput = z.infer<typeof CancelInput>;
export type CorrectInput = z.infer<typeof CorrectInput>;
type Input = { amount?: number } & CancelInput;
type Mode = 'cancel' | 'correct';

/** 409 with a stable `code` the screen acts on (SHIFT_CLOSED offers Koreksi). */
const conflict = (code: string, message: string) =>
  new HttpException(
    { message, error: 'Conflict', statusCode: 409, code },
    HttpStatus.CONFLICT,
  );

const KEY_REUSED = 'Kunci ini sudah dipakai untuk koreksi lain';

/** The corrected entry as one shape, whichever table it is in. */
type Target = {
  type: CashCorrectionTarget;
  id: string;
  /** Effect on the drawer it went into: `in` for cash put in and every deposit. */
  direction: 'in' | 'out';
  amount: number;
  label: string;
  note: string | null;
  shiftId: string | null;
  shiftOpen: boolean;
  shiftActorId: string | null;
  collectorId: string | null;
  createdAt: Date;
};

/**
 * Undoing a wrong drawer entry or collector deposit (UMK-2173). An entry is never changed or deleted: one
 * `pos.cash_corrections` row plus one reversing ledger line (kind `cash_correction`), in one transaction with the
 * audit row. An entry of a still OPEN shift is cancelled in that shift (`cancel`, refused with 409 `SHIFT_CLOSED` once
 * it has closed); an entry of a CLOSED shift is corrected to the right amount through the store cash (`correct`), so
 * the closed shift keeps the figures it closed with. A Batalkan or a Koreksi of more than Rp100.000 needs the owner's PIN (`verifyOwner`, or the owner as Koreksi's approver:
 * the owner may type their own). This file is the only writer of `pos.cash_corrections` and of the ledger kind
 * `cash_correction` (guard in src/guards.spec.ts).
 *
 * Lock order (the one a deposit and a manual entry use): the collector's staff row, the shift, then the store cash.
 * Refusals carry a `code`: `SHIFT_CLOSED`, `SHIFT_OPEN`, `ALREADY_CORRECTED`, `SAME_AS_ORIGINAL`, `OWNER_PIN_REQUIRED`,
 * `DRAWER_INSUFFICIENT`, `STORE_CASH_INSUFFICIENT`, `DEPOSIT_EXCEEDS_OUTSTANDING`, `IDEMPOTENCY_KEY_REUSED`,
 * `AGENT_FORBIDDEN`, `OWNER_APPROVAL_REQUIRED`; a wrong PIN is VoidPins' own 422/429.
 */
@Injectable()
export class CashCorrectionsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly shifts: ShiftsService,
    private readonly pins: VoidPins,
    private readonly deposits: StoreCashDepositsService,
  ) {}

  reasons() {
    return CASH_CORRECTION_REASONS.map((code) => ({
      code,
      label: CASH_CORRECTION_REASON_LABELS[code],
      noteRequired: code === 'other',
    }));
  }

  /** The entry, what can be done with it now, and its correction if it has one. */
  private async ownerId(tenantId: string): Promise<string> {
    const [t] = await this.db
      .select({ userId: tenants.userId })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    return t.userId;
  }

  /** The approver picker of Koreksi: who holds sales.void with a PIN, never the asking person (the owner sees themself). */
  async approvers(s: PosSession) {
    assertPersonAtTill(s.kind);
    const all = await this.pins.approvers(s.tenantId);
    return all.filter((a) => !isSelfApproval(s, a.id));
  }

  async read(s: PosSession, type: CashCorrectionTarget, id: string) {
    const t = await this.target(this.db, s, type, id);
    return this.view(s.tenantId, t);
  }

  async cancel(
    s: PosSession,
    type: CashCorrectionTarget,
    id: string,
    key: string,
    input: CancelInput,
  ) {
    return this.apply(s, type, id, key, 'cancel', input);
  }

  async correct(
    s: PosSession,
    type: CashCorrectionTarget,
    id: string,
    key: string,
    input: CorrectInput,
  ) {
    return this.apply(s, type, id, key, 'correct', input);
  }

  private async apply(
    s: PosSession,
    type: CashCorrectionTarget,
    id: string,
    key: string,
    mode: Mode,
    input: Input,
  ) {
    // An agent never undoes cash: refused before any lookup.
    assertPersonAtTill(s.kind);
    const hash = createHash('sha256')
      .update(
        JSON.stringify([
          mode,
          type,
          id,
          input.amount ?? null,
          input.reasonCode,
          input.note || null,
        ]),
      )
      .digest('hex');
    const replay = (prior: { hash: string; actorId: string; id: string }) => {
      if (prior.hash !== hash || prior.actorId !== s.actorId)
        throw codedError(
          'IDEMPOTENCY_KEY_REUSED',
          'idempotencyKey',
          KEY_REUSED,
        );
      return prior.id;
    };
    // A retry answers the first correction, also after its shift has closed.
    const done = await this.byKey(this.db, s.tenantId, key);
    if (done) {
      replay(done);
      return this.read(s, type, id);
    }

    // Every refusal that needs no PIN first, so a request that cannot succeed never costs a PIN attempt.
    const early = await this.target(this.db, s, type, id);
    const plan = this.plan(early, mode, input);
    await this.precheck(this.db, s, early, plan);
    let approvedBy: string | null = null;
    if (mode === 'correct') {
      // A closed shift is corrected through store cash and a second person approves it with their PIN; only the
      // owner may approve their own. Refused before the PIN is counted.
      if (!input.approverId || !input.pin)
        throw codedError(
          'APPROVAL_REQUIRED',
          'approverId',
          'Koreksi sesi kasir yang sudah tutup perlu PIN admin lain atau pemilik',
        );
      if (isSelfApproval(s, input.approverId))
        throw codedError(
          'CASH_CORRECTION_SELF_APPROVAL',
          'approverId',
          'Koreksi ini harus disetujui admin lain atau pemilik',
        );
      // Above the threshold only the owner approves (owner ruling 2026-12-05: escalate by amount, as a cancel does).
      // Refused before the PIN is counted, so an admin's PIN is never spent on a request that cannot pass.
      if (
        Math.abs(plan.adjustment) > CASH_CORRECTION_PIN_ABOVE &&
        input.approverId !== (await this.ownerId(s.tenantId))
      )
        throw codedError(
          'OWNER_APPROVAL_REQUIRED',
          'approverId',
          `Koreksi di atas ${formatRupiah(CASH_CORRECTION_PIN_ABOVE)} perlu disetujui pemilik dengan PIN-nya`,
        );
      approvedBy = (
        await this.pins.verify(s.tenantId, input.approverId, input.pin)
      ).id;
    } else if (Math.abs(plan.adjustment) > CASH_CORRECTION_PIN_ABOVE) {
      if (!input.pin)
        throw codedError(
          'OWNER_PIN_REQUIRED',
          'pin',
          `Di atas ${formatRupiah(CASH_CORRECTION_PIN_ABOVE)} perlu PIN pemilik`,
        );
      approvedBy = (
        await this.pins.verifyOwner(
          s.tenantId,
          await this.ownerId(s.tenantId),
          input.pin,
          s.kind === 'owner' ? 'owner' : 'till',
        )
      ).id;
    }

    try {
      await this.db.transaction(async (tx) => {
        // The collector's staff row first (the lock a deposit takes), then the entry's shift: a duplicate in
        // flight waits here and then finds the first correction.
        if (early.collectorId)
          await tx
            .select({ id: staff.id })
            .from(staff)
            .where(
              and(
                eq(staff.tenantId, s.tenantId),
                eq(staff.id, early.collectorId),
              ),
            )
            .for('update');
        if (early.shiftId)
          await tx
            .select({ id: shifts.id })
            .from(shifts)
            .where(
              and(
                eq(shifts.tenantId, s.tenantId),
                eq(shifts.id, early.shiftId),
              ),
            )
            .for('update');
        const prior = await this.byKey(tx, s.tenantId, key);
        if (prior) return replay(prior);
        // Under the locks: the shift may have closed meanwhile, or another correction landed.
        const t = await this.target(tx, s, type, id);
        const p = this.plan(t, mode, input);
        await this.precheck(tx, s, t, p);
        const correctionId = randomUUID();
        const line = {
          direction: p.adjustment > 0 ? 'in' : 'out',
          kind: 'cash_correction',
          amount: Math.abs(p.adjustment),
          refId: correctionId,
        } as const;
        if (p.lands === 'shift') {
          const written = await recordShiftCashInShift(tx, s, t.shiftId!, line);
          if (!written) throw shiftClosed();
          if (line.direction === 'out') {
            // Cash cannot leave a drawer that does not hold it: refused, and the line rolls back.
            const after = await this.shifts.expectedCashOf(
              tx,
              s.tenantId,
              t.shiftId!,
            );
            if (after < 0)
              throw codedError(
                'DRAWER_INSUFFICIENT',
                'amount',
                `Uang di laci (${formatRupiah(Math.max(after + line.amount, 0))}) kurang dari ${formatRupiah(line.amount)} yang harus dikeluarkan`,
                { drawerCash: Math.max(after + line.amount, 0) },
              );
          }
          // A cancelled deposit's cash goes back to its collector: out of the drawer, back into the store cash
          // as what the collector holds.
          if (t.type === 'collector_deposit')
            await recordStoreCash(tx, s, { ...line, direction: 'in' });
        } else {
          // A deposit moves the collector's held cash with it, so the store's own cash stays as it was: no cover
          // check. A manual entry's difference is the store's own cash, which never goes negative.
          await recordStoreCash(tx, s, line, {
            mustCover: t.type === 'manual_entry',
          });
        }
        await tx.insert(cashCorrections).values({
          id: correctionId,
          tenantId: s.tenantId,
          targetType: t.type,
          targetId: t.id,
          shiftId: t.shiftId,
          mode,
          originalAmount: t.amount,
          correctedAmount: p.corrected,
          adjustment: p.adjustment,
          lands: p.lands,
          reasonCode: input.reasonCode,
          note: input.note || null,
          approvedBy,
          actorId: s.actorId,
          actorKind: s.kind,
          idempotencyKey: key,
          requestHash: hash,
        });
        // The note is free text: not copied into the log.
        await recordAudit(tx, s, 'cash_correction', {
          target: t.shiftId
            ? { type: 'shift', id: t.shiftId }
            : { type: 'deposit', id: t.id },
          details: {
            correctionId,
            targetType: t.type,
            targetId: t.id,
            mode,
            originalAmount: t.amount,
            correctedAmount: p.corrected,
            adjustment: p.adjustment,
            lands: p.lands,
            reasonCode: input.reasonCode,
            approvedBy,
          },
        });
        return correctionId;
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      const prior = await this.byKey(this.db, s.tenantId, key);
      if (prior) replay(prior);
      else throw alreadyCorrected();
    }
    return this.read(s, type, id);
  }

  /**
   * What the request does to the cash: `adjustment` is signed, what the reversing line adds to (+) or takes from (−)
   * the cash where it lands. A deposit took cash out of the store cash into a drawer, so its store-cash line runs the
   * other way round from a manual entry's.
   */
  private plan(t: Target, mode: Mode, input: Input) {
    if (mode === 'cancel') {
      if (!t.shiftOpen) throw shiftClosed();
      return {
        corrected: 0,
        lands: 'shift' as const,
        adjustment: t.direction === 'in' ? -t.amount : t.amount,
      };
    }
    if (t.shiftOpen)
      throw conflict(
        'SHIFT_OPEN',
        'Sesi kasir entri ini masih buka. Batalkan entrinya, lalu catat ulang jumlah yang benar.',
      );
    const corrected = input.amount ?? 0;
    if (corrected === t.amount)
      throw codedError(
        'SAME_AS_ORIGINAL',
        'amount',
        'Jumlahnya sama dengan yang tercatat',
      );
    const drawerChange =
      t.direction === 'in' ? corrected - t.amount : t.amount - corrected;
    return {
      corrected,
      lands: 'store_cash' as const,
      adjustment: t.type === 'collector_deposit' ? -drawerChange : drawerChange,
    };
  }

  /** The refusals that depend on money elsewhere; run without locks first, then again under them. */
  private async precheck(
    db: Db | Tx,
    s: PosSession,
    t: Target,
    p: ReturnType<CashCorrectionsService['plan']>,
  ) {
    const [prior] = await db
      .select({ id: cashCorrections.id })
      .from(cashCorrections)
      .where(
        and(
          eq(cashCorrections.tenantId, s.tenantId),
          eq(cashCorrections.targetType, t.type),
          eq(cashCorrections.targetId, t.id),
        ),
      );
    if (prior) throw alreadyCorrected();
    if (p.lands !== 'store_cash' || p.adjustment > 0) return;
    if (t.type === 'manual_entry')
      await assertStoreCashCovers(db, s.tenantId, -p.adjustment);
    else {
      // More was handed over than recorded: only what the collector still holds can be added.
      const [cash] = await this.deposits.collectors(
        s.tenantId,
        db,
        t.collectorId!,
      );
      const outstanding = cash?.outstanding ?? 0;
      if (-p.adjustment > outstanding)
        throw codedError(
          'DEPOSIT_EXCEEDS_OUTSTANDING',
          'amount',
          `Jumlah melebihi uang yang belum disetor (${formatRupiah(outstanding)})`,
          { outstanding },
        );
    }
  }

  private async byKey(db: Db | Tx, tenantId: string, key: string) {
    const [row] = await db
      .select({
        id: cashCorrections.id,
        hash: cashCorrections.requestHash,
        actorId: cashCorrections.actorId,
      })
      .from(cashCorrections)
      .where(
        and(
          eq(cashCorrections.tenantId, tenantId),
          eq(cashCorrections.idempotencyKey, key),
        ),
      );
    return row ?? null;
  }

  /**
   * The entry, read in the session's store only. A manual entry is the owner's to undo or the cashier's whose shift
   * it is in; anyone else gets 404, as for another store's id.
   */
  private async target(
    db: Db | Tx,
    s: PosSession,
    type: CashCorrectionTarget,
    id: string,
  ): Promise<Target> {
    if (type === 'manual_entry') {
      const m = manualCashEntries;
      const [row] = await db
        .select({
          id: m.id,
          direction: m.direction,
          amount: m.amount,
          reason: m.reason,
          note: m.note,
          shiftId: m.shiftId,
          closedAt: shifts.closedAt,
          shiftActorId: shifts.actorId,
          createdAt: m.createdAt,
        })
        .from(m)
        .innerJoin(
          shifts,
          and(eq(shifts.tenantId, m.tenantId), eq(shifts.id, m.shiftId)),
        )
        .where(and(eq(m.tenantId, s.tenantId), eq(m.id, id)));
      if (!row || (s.kind !== 'owner' && row.shiftActorId !== s.actorId))
        throw new NotFoundException();
      return {
        type,
        id: row.id,
        direction: row.direction,
        amount: row.amount,
        label: MANUAL_CASH_REASON_LABELS[row.reason],
        note: row.note,
        shiftId: row.shiftId,
        shiftOpen: row.closedAt === null,
        shiftActorId: row.shiftActorId,
        collectorId: null,
        createdAt: row.createdAt,
      };
    }
    const d = storeCashDeposits;
    const [row] = await db
      .select({
        id: d.id,
        amount: d.amount,
        note: d.note,
        shiftId: d.shiftId,
        collectorId: d.collectorId,
        closedAt: shifts.closedAt,
        shiftActorId: shifts.actorId,
        createdAt: d.createdAt,
      })
      .from(d)
      .leftJoin(
        shifts,
        and(eq(shifts.tenantId, d.tenantId), eq(shifts.id, d.shiftId)),
      )
      .where(and(eq(d.tenantId, s.tenantId), eq(d.id, id)));
    if (!row) throw new NotFoundException();
    return {
      type,
      id: row.id,
      direction: 'in',
      amount: row.amount,
      label: 'Setoran penagih',
      note: row.note,
      shiftId: row.shiftId,
      // A handover from before the drawer rule has no shift: corrected like a closed shift's.
      shiftOpen: row.shiftId !== null && row.closedAt === null,
      shiftActorId: row.shiftActorId,
      collectorId: row.collectorId,
      createdAt: row.createdAt,
    };
  }

  private async view(tenantId: string, t: Target) {
    const [c] = await this.db
      .select({
        id: cashCorrections.id,
        mode: cashCorrections.mode,
        correctedAmount: cashCorrections.correctedAmount,
        adjustment: cashCorrections.adjustment,
        lands: cashCorrections.lands,
        reasonCode: cashCorrections.reasonCode,
        note: cashCorrections.note,
        approvedBy: cashCorrections.approvedBy,
        createdAt: cashCorrections.createdAt,
      })
      .from(cashCorrections)
      .where(
        and(
          eq(cashCorrections.tenantId, tenantId),
          eq(cashCorrections.targetType, t.type),
          eq(cashCorrections.targetId, t.id),
        ),
      );
    return {
      type: t.type,
      id: t.id,
      direction: t.direction,
      amount: t.amount,
      label: t.label,
      note: t.note,
      shiftId: t.shiftId,
      shiftOpen: t.shiftOpen,
      createdAt: t.createdAt,
      // What the screen offers: cancel in an open shift, correct after it closed, nothing once corrected.
      action: c
        ? null
        : t.shiftOpen
          ? ('cancel' as const)
          : ('correct' as const),
      pinAbove: CASH_CORRECTION_PIN_ABOVE,
      correction: c
        ? { ...c, reasonLabel: CASH_CORRECTION_REASON_LABELS[c.reasonCode] }
        : null,
    };
  }
}

const shiftClosed = () =>
  conflict(
    'SHIFT_CLOSED',
    'Sesi kasir entri ini sudah ditutup. Pakai Koreksi agar laporan sesi kasir itu tetap utuh.',
  );
const alreadyCorrected = () =>
  conflict(
    'ALREADY_CORRECTED',
    'Entri ini sudah dibatalkan atau dikoreksi sebelumnya. Muat ulang daftarnya.',
  );
