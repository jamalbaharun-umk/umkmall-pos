import { Analytics } from '../analytics/analytics';
import { soloOwnerSelfApproves } from '../sales/solo-discount';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { codedError, formatRupiah } from '../common/validation';
import type { DifferenceReason } from './difference-reasons';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  AGENT_LABEL,
  expenses,
  FINAL_SALE_STATUSES,
  GATEWAY_METHODS,
  MANUAL_CASH_REASON_LABELS,
  manualCashEntries,
  paymentMethods,
  receivablePayments,
  receivables,
  sales,
  saleVoids,
  shiftCashEntries,
  shifts,
  staff,
  storeCashDeposits,
} from '../db/schema';
import { isUniqueViolation } from '../staff/http';
import { recordAudit } from '../audit/record';
import { hasPermission } from '../staff/require-permission';
import type { Tx } from '../stock/stock.service';
import type { PosSession } from '../tenancy/session';
import {
  cashTotals,
  expectedCash,
  isSoloOwner,
  lockOpenShift,
  NO_CASH,
} from './cash-ledger';
import { HOLD_NUMBER_TIMEZONE } from '../sales/numbers';
import { shiftActorName, shiftNumbers } from './shift-read';
import { correctionMarks } from '../cash-corrections/marks';

/** The ledger kinds whose source a cash correction can undo (UMK-2173). */
const CORRECTABLE_KINDS: string[] = [
  'manual_in',
  'manual_out',
  'collector_deposit',
];

/** The `code` of the 409 that refuses to close a shift while sales of it await payment (UMK-2044). */
export const SALES_AWAITING_PAYMENT = 'sales_awaiting_payment';
/** UMK-2122: the close named a shift that is no longer the actor's open one (PR 105 review). */
export const SHIFT_CHANGED = 'shift_changed';

/**
 * UMK-2122: writes the owner's take at "Tutup hari" (`recordOwnerTakeAtClose` in cash-entries.service, the one
 * writer of manual drawer cash). Passed in by the controller: that service depends on this one.
 */
export type TakeWriter = (
  tx: Tx,
  s: PosSession,
  shiftId: string,
  amount: number,
  drawerCashBefore: number,
) => Promise<void>;

const shiftColumns = {
  id: shifts.id,
  actorId: shifts.actorId,
  actorKind: shifts.actorKind,
  openingCash: shifts.openingCash,
  openedAt: shifts.openedAt,
  closedAt: shifts.closedAt,
  countedCash: shifts.countedCash,
  expectedCash: shifts.expectedCash,
  cashSales: shifts.cashSales,
  salesCount: shifts.salesCount,
  openedAutomatically: shifts.openedAutomatically,
  openingCheckedAt: shifts.openingCheckedAt,
  openingCashCorrectedFrom: shifts.openingCashCorrectedFrom,
  differenceReason: shifts.differenceReason,
  differenceNote: shifts.differenceNote,
};

/** For a select: the stored columns plus whose shift it is. `numbered` adds the shift's number. */
const shiftReadColumns = {
  ...shiftColumns,
  actorName: shiftActorName,
  // R10 g70-08: the sales that brought cash into the drawer (a cash sale, or a kasbon with a down payment), the
  // count beside "Penjualan tunai"; `salesCount` stays every sale of the shift. Read live for open and closed shifts.
  // The outer table is named in full: drizzle writes a column of the selected table without its table name.
  cashSalesCount: sql<number>`(
    select count(*)::int from pos.sales cs
      join pos.payment_methods cm on cm.tenant_id = cs.tenant_id and cm.id = cs.payment_method_id
     where cs.tenant_id = "shifts"."tenant_id" and cs.shift_id = "shifts"."id"
       and cs.status in (${sql.raw(FINAL_SALE_STATUSES.map((x) => `'${x}'`).join(', '))})
       and (cm.is_cash or (cm.is_credit and cs.paid > 0)))`.mapWith(Number),
  // UMK-2385 RM3 (design 76): what the ojol apps collected for the shift's orders, "Dibayar lewat aplikasi ojol". It is
  // never drawer cash; a voided order still counts here, as a voided cash sale counts in `cashSales`.
  platformSales: sql<number>`(
    select coalesce(sum(ps.total), 0) from pos.sales ps
      join pos.payment_methods pm on pm.tenant_id = ps.tenant_id and pm.id = ps.payment_method_id
     where ps.tenant_id = "shifts"."tenant_id" and ps.shift_id = "shifts"."id"
       and ps.status in (${sql.raw(FINAL_SALE_STATUSES.map((x) => `'${x}'`).join(', '))})
       and pm.is_platform)`.mapWith(Number),
};

type ShiftRow = {
  openingCash: number;
  closedAt: Date | null;
  countedCash: number | null;
  expectedCash: number | null;
};

/** counted − expected (negative = cash short); null while the shift is open. */
const withDifference = <T extends ShiftRow>(s: T) => ({
  ...s,
  difference:
    s.countedCash === null || s.expectedCash === null
      ? null
      : s.countedCash - s.expectedCash,
});

/**
 * Cash shifts (Lakasir CashDrawer), one open per actor. Fixes flaw 4: the shift is required by every
 * sale and closing reconciles counted cash against the shift's own sales and its cash ledger
 * (cash-ledger.ts): expected cash = opening cash + cash sales + cash in − cash out.
 */
@Injectable()
export class ShiftsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly analytics: Analytics,
  ) {}

  private async totals(db: Db | Tx, shiftId: string) {
    const [t] = await db
      .select({
        // Cash in the drawer: cash sales' paid − change and a kasbon's down payment (U7); debit/wallet none.
        // paid − change of a cash sale is total + rounding (UMK-1993), so the rounding is counted once.
        cashSales: sql<string>`coalesce(sum(case when ${paymentMethods.isCash} then ${sales.paid} - ${sales.change} when ${paymentMethods.isCredit} then ${sales.paid} else 0 end), 0)`,
        // Sales rung up in the shift. A voided one still counts here: its cash came in, and its return is
        // a ledger cash-out in the shift where the void was done (UMK-1962).
        salesCount: count(),
      })
      .from(sales)
      .innerJoin(paymentMethods, eq(paymentMethods.id, sales.paymentMethodId))
      // A sale awaiting its payment, or cancelled for want of one, was never a receipt (UMK-1991).
      .where(
        and(
          eq(sales.shiftId, shiftId),
          inArray(sales.status, [...FINAL_SALE_STATUSES]),
        ),
      );
    return { cashSales: Number(t.cashSales), salesCount: t.salesCount };
  }

  /**
   * UMK-2122 "Tutup hari": what the shift sold and earned, by the reports' one definition (reports.service
   * `metrics`): revenue = sale totals; gross profit = revenue - tax - cost, so it never includes tax. The
   * sales rung up in the shift minus the voids done in it, as the shift report counts a shift.
   */
  private async profitOf(db: Db | Tx, tenantId: string, shiftId: string) {
    const sums = (table: SQL, only: SQL) => sql`
      select coalesce(sum(x.total), 0) as revenue, coalesce(sum(x.tax), 0) as tax,
             coalesce(sum(x.cost_total), 0) as cost
        from ${table} x
       where x.tenant_id = ${tenantId} and x.shift_id = ${shiftId} ${only}`;
    const final = sql.raw(FINAL_SALE_STATUSES.map((v) => `'${v}'`).join(', '));
    const [r] = [
      ...(await db.execute(sql`
        select s.revenue - v.revenue as revenue, s.tax - v.tax as tax, s.cost - v.cost as cost
          from (${sums(sql`pos.sales`, sql`and x.status in (${final})`)}) s,
               (${sums(sql`pos.sale_voids`, sql``)}) v`)),
    ] as { revenue: string; tax: string; cost: string }[];
    const revenue = Number(r.revenue);
    return {
      revenue,
      grossProfit: revenue - Number(r.tax) - Number(r.cost),
    };
  }

  private async cashOf(db: Db | Tx, tenantId: string, shiftId: string) {
    return (await cashTotals(db, tenantId, [shiftId])).get(shiftId) ?? NO_CASH;
  }

  /**
   * What the drawer of this store's shift should hold right now. Inside a transaction that holds the
   * shift's row lock the figure cannot move (UMK-1984: the "more than the drawer holds" warning).
   */
  async expectedCashOf(db: Db | Tx, tenantId: string, shiftId: string) {
    const [shift] = await db
      .select({ openingCash: shifts.openingCash })
      .from(shifts)
      .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, shiftId)));
    if (!shift) throw new NotFoundException();
    const t = await this.totals(db, shiftId);
    const cash = await this.cashOf(db, tenantId, shiftId);
    return expectedCash(shift.openingCash, t.cashSales, cash);
  }

  /** Adds `number` (the store's n-th shift) to a page of shifts, with one query for the page. */
  private async numbered<T extends { id: string }>(
    db: Db | Tx,
    tenantId: string,
    rows: T[],
  ): Promise<(T & { number: number })[]> {
    const numbers = await shiftNumbers(
      db,
      tenantId,
      rows.map((r) => r.id),
    );
    return rows.map((r) => ({ ...r, number: numbers.get(r.id) ?? 0 }));
  }

  /** The actor's open shift with its running totals, or null. */
  async current(s: PosSession) {
    const [found] = await this.db
      .select(shiftReadColumns)
      .from(shifts)
      .where(
        and(
          eq(shifts.tenantId, s.tenantId),
          eq(shifts.actorId, s.actorId),
          isNull(shifts.closedAt),
        ),
      );
    if (!found) return null;
    const [shift] = await this.numbered(this.db, s.tenantId, [found]);
    const [t, cash, profit] = await Promise.all([
      this.totals(this.db, shift.id),
      this.cashOf(this.db, s.tenantId, shift.id),
      this.profitOf(this.db, s.tenantId, shift.id),
    ]);
    return {
      ...withDifference(shift),
      ...t,
      ...cash,
      ...profit,
      expectedCash: expectedCash(shift.openingCash, t.cashSales, cash),
    };
  }

  /**
   * True when the actor has no open shift and their next cash action would open one (solo-owner mode,
   * UMK-2120): what `GET /shifts/current` tells a screen or the agent instead of "open a shift first".
   */
  async autoOpens(s: PosSession, open: boolean) {
    return !open && (await isSoloOwner(this.db, s));
  }

  /**
   * What the drawer held when the store last closed a shift, and who closed it (a4-08): the next person to open
   * sees it and can start from it. Null when the store never closed one. Names only, no ids.
   */
  async lastClosing(s: PosSession) {
    const [last] = await this.db
      .select({
        countedCash: shifts.countedCash,
        closedAt: shifts.closedAt,
        actorKind: shifts.actorKind,
        name: staff.name,
      })
      .from(shifts)
      .leftJoin(
        staff,
        and(eq(staff.tenantId, shifts.tenantId), eq(staff.id, shifts.actorId)),
      )
      .where(and(eq(shifts.tenantId, s.tenantId), isNotNull(shifts.closedAt)))
      .orderBy(desc(shifts.closedAt), desc(shifts.id))
      .limit(1);
    if (!last || last.countedCash === null || last.closedAt === null)
      return null;
    return {
      countedCash: last.countedCash,
      closedAt: last.closedAt,
      closedBy: last.actorKind === 'owner' ? 'Pemilik' : (last.name ?? 'Staf'),
    };
  }

  /** UMK-2123: whether this actor's reductions above 30% need a PIN approval (false for a solo owner). */
  async discountPinRequired(s: PosSession) {
    return !(await soloOwnerSelfApproves(this.db, s));
  }

  /** One shift of this store as a screen reads it (after a write). */
  private async read(db: Db | Tx, tenantId: string, id: string) {
    const [row] = await this.numbered(
      db,
      tenantId,
      await db
        .select(shiftReadColumns)
        .from(shifts)
        .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, id))),
    );
    return row;
  }

  async open(s: PosSession, openingCash: number) {
    try {
      const row = await this.db.transaction(async (tx) => {
        const [shift] = await tx
          .insert(shifts)
          .values({
            tenantId: s.tenantId,
            actorId: s.actorId,
            actorKind: s.kind,
            openingCash,
          })
          .returning({ id: shifts.id });
        const opened = await this.read(tx, s.tenantId, shift.id);
        await recordAudit(tx, s, 'shift_open', {
          target: {
            type: 'shift',
            id: shift.id,
            label: `Sesi kasir #${opened.number}`,
          },
          details: { shiftId: shift.id, openingCash },
        });
        return opened;
      });
      return { ...withDifference(row), ...NO_CASH };
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException('Sesi kasir Anda masih terbuka');
      throw e;
    }
  }

  /**
   * Locks the shift row (the lock every sale and cash movement takes), so nothing lands after the count.
   *
   * UMK-2122 "Tutup hari": `ownerTakes` is the cash the owner takes home from the counted drawer. It is written
   * as a "Diambil pemilik" manual cash-out of this shift, in this transaction and before the close (a closed shift
   * takes no entry), so the stored count and the expected cash both exclude it and the difference is the count's.
   * The next automatic opening (`autoOpeningCash`, the last closed shift's count) is then what stays in the drawer.
   * The take is at most what the drawer holds: the count, and the expected cash under the lock (every manual
   * cash-out is refused above the drawer amount, PR 105 review).
   *
   * `shiftId` names the shift the screen counted (required with a take, PR 105 review): a close that finds another
   * open shift (a sale opened a new one after a lost answer) or none answers 409 `shift_changed` and writes nothing,
   * so a repeated "Tutup hari" never closes or takes from the next day's shift.
   */
  async close(
    s: PosSession,
    countedCash: number,
    ownerTakes = 0,
    writeTake?: TakeWriter,
    shiftId?: string,
    why?: { reason: DifferenceReason; note?: string },
  ) {
    if (ownerTakes > 0 && s.kind !== 'owner')
      throw new ForbiddenException(
        'Hanya pemilik yang bisa mencatat uang diambil pemilik',
      );
    if (ownerTakes > countedCash)
      throw codedError(
        'OWNER_TAKES_TOO_MUCH',
        'ownerTakes',
        `Jumlah diambil lebih besar dari uang di laci (${formatRupiah(countedCash)})`,
      );
    const closed = await this.db.transaction(async (tx) => {
      const shift = await lockOpenShift(tx, s);
      if (shiftId !== undefined && shift?.id !== shiftId)
        throw new ConflictException({
          message:
            'Sesi kasir ini sudah ditutup. Muat ulang untuk melihat kasir yang buka sekarang.',
          code: SHIFT_CHANGED,
        });
      if (!shift) throw new ConflictException('Tidak ada kasir yang buka');
      // Owner decision (UMK-1991): a shift does not close while a sale of it awaits payment. Under the
      // shift's row lock, which a new sale also takes, so none appears after this check.
      // UMK-2038: a waiting sale has no receipt number yet; it is named by its hold number.
      const waiting = await tx
        .select({
          id: sales.id,
          holdNumber: sales.holdNumber,
          // Hold numbers start at 1 every store day: a sale that waits since another day says which day.
          holdDay: sales.holdDay,
          today: sql<boolean>`${sales.holdDay} = (now() at time zone ${HOLD_NUMBER_TIMEZONE})::date`,
          dayLabel: sql<string>`to_char(${sales.holdDay}, 'DD/MM')`,
          total: sales.total,
          rounding: sales.rounding,
          paymentMethod: paymentMethods.name,
          code: sales.paymentMethodCode,
          createdAt: sales.createdAt,
        })
        .from(sales)
        .innerJoin(
          paymentMethods,
          and(
            eq(paymentMethods.tenantId, sales.tenantId),
            eq(paymentMethods.id, sales.paymentMethodId),
          ),
        )
        .where(
          and(
            eq(sales.tenantId, s.tenantId),
            eq(sales.shiftId, shift.id),
            eq(sales.status, 'awaiting_payment'),
          ),
        )
        .orderBy(asc(sales.holdDay), asc(sales.holdNumber));
      if (waiting.length)
        // UMK-2044: a stable code and the sales themselves (this shift's, so the actor's own, in the
        // session's store), for the screen to name and open. The message keeps its first words.
        throw new ConflictException({
          message: `Masih ada penjualan yang menunggu pembayaran: ${waiting
            // "#1 (25/11), #1": yesterday's #1 and today's are two sales.
            .map((w) => `#${w.holdNumber}${w.today ? '' : ` (${w.dayLabel})`}`)
            .join(', ')}`,
          code: SALES_AWAITING_PAYMENT,
          sales: waiting.map(
            ({ code, total, rounding, today, dayLabel, ...w }) => ({
              ...w,
              holdToday: today,
              holdDayLabel: today ? null : dayLabel,
              // What the customer owes: the total, plus the cash rounding of a cash sale.
              amountDue: total + rounding,
              // Waits for a payment gateway (the waiting screen opens it); else a cash or EDC sale between
              // its two steps, which a repeat of the sale or the job finishes.
              onlinePayment: (GATEWAY_METHODS as readonly string[]).includes(
                code ?? '',
              ),
            }),
          ),
        });
      if (ownerTakes > 0) {
        if (!writeTake) throw new Error('close: a take needs its writer');
        await this.takeAtClose(tx, s, shift, ownerTakes, writeTake);
      }
      const profit = await this.profitOf(tx, s.tenantId, shift.id);
      const t = await this.totals(tx, shift.id);
      const cash = await this.cashOf(tx, s.tenantId, shift.id);
      const stored = countedCash - ownerTakes;
      await tx
        .update(shifts)
        .set({
          closedAt: new Date(),
          countedCash: stored,
          expectedCash: expectedCash(shift.openingCash, t.cashSales, cash),
          cashSales: t.cashSales,
          salesCount: t.salesCount,
          differenceReason: why?.reason ?? null,
          differenceNote: why?.reason === 'other' ? (why.note ?? null) : null,
        })
        .where(eq(shifts.id, shift.id));
      const row = await this.read(tx, s.tenantId, shift.id);
      await recordAudit(tx, s, 'shift_close', {
        target: {
          type: 'shift',
          id: shift.id,
          label: `Sesi kasir #${row.number}`,
        },
        details: {
          shiftId: shift.id,
          openedAt: row.openedAt.toISOString(),
          openingCash: row.openingCash,
          countedCash: stored,
          expectedCash: row.expectedCash,
          ...(ownerTakes > 0 ? { ownerTakes } : {}),
          difference: withDifference(row).difference,
          // The code only: the note is free text and never goes to the audit log.
          ...(why ? { differenceReason: why.reason } : {}),
        },
      });
      return { ...withDifference(row), ...cash, ...profit, ownerTakes };
    });
    // UMK-1960: after the commit; a second close finds no open shift and refuses above.
    this.analytics.shiftClosed(s.tenantId, s.kind, closed.salesCount ?? 0);
    return closed;
  }

  /**
   * Design 40 screen 7 (UMK-2120, owner decision 2026-11-28, option A): the owner checks the opening cash of a
   * shift that opened by itself (the last count), and may correct it once. Without `openingCash` it is only marked
   * checked ("Sudah benar"). The opening of an open shift is no ledger entry (the expected cash is worked out at
   * read time), so the correction changes no closed figure; it is audited as `shift_opening_correct`. After the
   * check, the drawer is corrected with a recorded movement instead (409 `opening_checked`).
   */
  async checkOpening(s: PosSession, shiftId: string, openingCash?: number) {
    await this.db.transaction(async (tx) => {
      const [shift] = await tx
        .select({
          id: shifts.id,
          openingCash: shifts.openingCash,
          openedAutomatically: shifts.openedAutomatically,
          openingCheckedAt: shifts.openingCheckedAt,
        })
        .from(shifts)
        .where(
          and(
            eq(shifts.tenantId, s.tenantId),
            eq(shifts.actorId, s.actorId),
            isNull(shifts.closedAt),
          ),
        )
        .for('update');
      if (shift?.id !== shiftId)
        throw new ConflictException({
          message:
            'Sesi kasir ini sudah ditutup. Muat ulang untuk melihat kasir yang buka sekarang.',
          code: SHIFT_CHANGED,
        });
      if (!shift.openedAutomatically)
        throw new ConflictException({
          message:
            'Modal awal sesi kasir ini diisi sendiri saat membuka kasir. Betulkan isi laci dengan Tambah modal atau uang keluar.',
          code: 'opening_not_automatic',
        });
      const changes =
        openingCash !== undefined && openingCash !== shift.openingCash;
      if (shift.openingCheckedAt) {
        if (!changes) return; // a repeat of the check, or of the same correction
        throw new ConflictException({
          message:
            'Modal awal sudah dicek. Betulkan isi laci dengan Tambah modal atau uang keluar.',
          code: 'opening_checked',
        });
      }
      if (changes) {
        // Cash already taken out of this shift may not leave the drawer below nothing.
        const t = await this.totals(tx, shift.id);
        const cash = await this.cashOf(tx, s.tenantId, shift.id);
        const movements =
          expectedCash(shift.openingCash, t.cashSales, cash) -
          shift.openingCash;
        if (openingCash + movements < 0)
          throw codedError(
            'OPENING_TOO_LOW',
            'openingCash',
            `Modal awal minimal ${formatRupiah(-movements)}, karena uang itu sudah keluar dari laci di sesi kasir ini`,
            { minimum: -movements },
          );
      }
      await tx
        .update(shifts)
        .set({
          openingCheckedAt: sql`now()`,
          // The automatic figure stays on the shift, so Tutup hari and the shift report show what it was.
          ...(changes
            ? { openingCash, openingCashCorrectedFrom: shift.openingCash }
            : {}),
        })
        .where(and(eq(shifts.tenantId, s.tenantId), eq(shifts.id, shift.id)));
      if (changes) {
        const read = await this.read(tx, s.tenantId, shift.id);
        await recordAudit(tx, s, 'shift_opening_correct', {
          target: {
            type: 'shift',
            id: shift.id,
            label: `Sesi kasir #${read.number}`,
          },
          details: {
            shiftId: shift.id,
            openingCashBefore: shift.openingCash,
            openingCash,
          },
        });
      }
    });
    return this.current(s);
  }

  /** The owner's take at "Tutup hari", written by the one writer of manual drawer cash (`cash-entries.service`). */
  private async takeAtClose(
    tx: Tx,
    s: PosSession,
    shift: { id: string; openingCash: number },
    amount: number,
    writeTake: TakeWriter,
  ) {
    const t = await this.totals(tx, shift.id);
    const before = expectedCash(
      shift.openingCash,
      t.cashSales,
      await this.cashOf(tx, s.tenantId, shift.id),
    );
    // Under the shift lock the figure cannot move. Above it, the drawer would be said to hold less than nothing.
    if (amount > before)
      throw codedError(
        'OWNER_TAKES_TOO_MUCH',
        'ownerTakes',
        `Jumlah diambil lebih besar dari uang yang seharusnya ada di laci (${formatRupiah(Math.max(before, 0))})`,
        { drawerCash: Math.max(before, 0) },
      );
    await writeTake(tx, s, shift.id, amount, before);
  }

  /** Cashiers see their own shifts; `reports.view` sees the store's. */
  private scope(s: PosSession): SQL {
    return hasPermission(s, 'reports.view')
      ? eq(shifts.tenantId, s.tenantId)
      : and(eq(shifts.tenantId, s.tenantId), eq(shifts.actorId, s.actorId))!;
  }

  async list(s: PosSession, page: number, perPage: number) {
    const where = this.scope(s);
    const [found, [{ total }]] = await Promise.all([
      this.db
        .select(shiftReadColumns)
        .from(shifts)
        .where(where)
        .orderBy(desc(shifts.openedAt))
        .limit(perPage)
        .offset((page - 1) * perPage),
      this.db.select({ total: count() }).from(shifts).where(where),
    ]);
    const rows = await this.numbered(this.db, s.tenantId, found);
    const cash = await cashTotals(
      this.db,
      s.tenantId,
      rows.map((r) => r.id),
    );
    // An open shift stores no expected cash yet: show what the drawer should hold right now.
    const live = await Promise.all(
      rows.map(async (r) =>
        r.closedAt === null
          ? await this.expectedCashOf(this.db, s.tenantId, r.id)
          : r.expectedCash,
      ),
    );
    return {
      data: rows.map((r, i) => ({
        ...withDifference(r),
        ...(cash.get(r.id) ?? NO_CASH),
        expectedCash: live[i],
      })),
      total,
      page,
      perPage,
    };
  }

  async get(s: PosSession, id: string) {
    const [row] = await this.numbered(
      this.db,
      s.tenantId,
      await this.db
        .select(shiftReadColumns)
        .from(shifts)
        .where(and(this.scope(s), eq(shifts.id, id))),
    );
    if (!row) throw new NotFoundException();
    const e = shiftCashEntries;
    // Who recorded the entry, and for a collector's deposit who handed the cash over: names only.
    const recorder = alias(staff, 'recorder');
    const collector = alias(staff, 'collector');
    // The `expense` entry an `expense_reversal` puts back (same expense, same shift).
    const undone = alias(shiftCashEntries, 'undone');
    const [cash, cashEntries] = await Promise.all([
      this.cashOf(this.db, s.tenantId, id),
      this.db
        .select({
          id: e.id,
          direction: e.direction,
          kind: e.kind,
          amount: e.amount,
          refId: e.refId,
          note: e.note,
          // Manual cash in/out only (UMK-1924 U3): why the cash moved.
          reason: manualCashEntries.reason,
          actorId: e.actorId,
          actorKind: e.actorKind,
          actorName: sql<string>`case when ${e.actorKind} = 'owner' then 'Pemilik'
            when ${e.actorKind} = 'agent' then ${AGENT_LABEL}
            else coalesce(${recorder.name}, 'Staf') end`,
          collectorId: storeCashDeposits.collectorId,
          collectorName: collector.name,
          // Reversal markers (design fitur 20: "Dibatalkan", "Pembalik"), derived from rows the server
          // already writes: a voided expense, a void of a sale, a kasbon cancelled with its sale.
          expenseVoidedAt: expenses.voidedAt,
          undoneEntryId: undone.id,
          voidedSaleId: saleVoids.saleId,
          receivableCancelledAt: receivables.cancelledAt,
          // UMK-1971: a kasbon instalment corrected later; for a `receivable_reversal`, the payment it cancels.
          paymentReversed: sql<boolean>`${e.kind} = 'receivable_payment' and exists (
            select 1 from pos.receivable_payments x
             where x.tenant_id = ${e.tenantId} and x.reverses_id = ${e.refId})`,
          reversedPaymentId: sql<
            string | null
          >`case when ${e.kind} = 'receivable_reversal' then (
            select x.reverses_id from pos.receivable_payments x
             where x.tenant_id = ${e.tenantId} and x.id = ${e.refId}) end`,
          createdAt: e.createdAt,
        })
        .from(e)
        .leftJoin(
          recorder,
          and(eq(recorder.tenantId, e.tenantId), eq(recorder.id, e.actorId)),
        )
        .leftJoin(
          storeCashDeposits,
          and(
            eq(storeCashDeposits.tenantId, e.tenantId),
            eq(storeCashDeposits.id, e.refId),
            eq(e.kind, 'collector_deposit'),
          ),
        )
        .leftJoin(
          collector,
          and(
            eq(collector.tenantId, e.tenantId),
            eq(collector.id, storeCashDeposits.collectorId),
          ),
        )
        .leftJoin(
          expenses,
          and(
            eq(expenses.tenantId, e.tenantId),
            eq(expenses.id, e.refId),
            inArray(e.kind, ['expense', 'expense_reversal']),
          ),
        )
        .leftJoin(
          undone,
          and(
            eq(undone.tenantId, e.tenantId),
            eq(undone.refId, e.refId),
            eq(undone.kind, 'expense'),
            eq(e.kind, 'expense_reversal'),
          ),
        )
        .leftJoin(
          saleVoids,
          and(
            eq(saleVoids.tenantId, e.tenantId),
            eq(saleVoids.id, e.refId),
            eq(e.kind, 'void_refund'),
          ),
        )
        .leftJoin(
          receivablePayments,
          and(
            eq(receivablePayments.tenantId, e.tenantId),
            eq(receivablePayments.id, e.refId),
            eq(e.kind, 'receivable_payment'),
          ),
        )
        .leftJoin(
          receivables,
          and(
            eq(receivables.tenantId, e.tenantId),
            eq(receivables.id, receivablePayments.receivableId),
          ),
        )
        .leftJoin(
          manualCashEntries,
          and(
            eq(manualCashEntries.tenantId, e.tenantId),
            eq(manualCashEntries.id, e.refId),
            inArray(e.kind, ['manual_in', 'manual_out']),
          ),
        )
        .where(and(eq(e.tenantId, s.tenantId), eq(e.shiftId, id)))
        .orderBy(asc(e.createdAt), asc(e.id)),
    ]);
    const marks = await correctionMarks(
      this.db,
      s.tenantId,
      cashEntries.map((c) => c.refId),
    );
    return {
      ...withDifference(row),
      ...cash,
      // Open shift: the stored column is still null, so compute it from the same ledger the close uses.
      expectedCash:
        row.closedAt === null
          ? await this.expectedCashOf(this.db, s.tenantId, id)
          : row.expectedCash,
      cashEntries: cashEntries.map(
        ({
          expenseVoidedAt,
          undoneEntryId,
          voidedSaleId,
          receivableCancelledAt,
          paymentReversed,
          reversedPaymentId,
          ...c
        }) => ({
          ...c,
          reasonLabel: c.reason ? MANUAL_CASH_REASON_LABELS[c.reason] : null,
          // UMK-2173: this manual entry or deposit was cancelled or corrected later.
          correction:
            c.refId && CORRECTABLE_KINDS.includes(c.kind)
              ? (marks.byTarget.get(c.refId) ?? null)
              : null,
          // This line is the reversal of such a correction.
          correctionOf:
            c.kind === 'cash_correction' && c.refId
              ? (marks.byId.get(c.refId) ?? null)
              : null,
          // This entry's source was undone later.
          reversed:
            (c.kind === 'expense' && expenseVoidedAt !== null) ||
            (c.kind === 'receivable_payment' &&
              (receivableCancelledAt !== null || paymentReversed)),
          // This entry undoes something: an expense's cash-out (`entryId`: that ledger row), or a
          // sale's cash (a sale's cash is not a ledger row, so no `entryId`).
          reversalOf:
            c.kind === 'expense_reversal' && c.refId
              ? {
                  type: 'expense' as const,
                  id: c.refId,
                  entryId: undoneEntryId,
                }
              : c.kind === 'void_refund' && voidedSaleId
                ? { type: 'sale' as const, id: voidedSaleId, entryId: null }
                : reversedPaymentId
                  ? {
                      type: 'receivable_payment' as const,
                      id: reversedPaymentId,
                      entryId: null,
                    }
                  : null,
        }),
      ),
    };
  }
}
