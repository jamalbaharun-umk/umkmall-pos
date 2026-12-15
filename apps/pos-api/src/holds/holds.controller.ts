import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Db, InjectDb } from '../db/db.module';
import { BUYER_SOURCES } from '../db/schema/sales';
import {
  cartHolds,
  members,
  productUnits,
  products,
  staff,
} from '../db/schema';
import { takeNumber } from '../sales/numbers';
import { isUniqueViolation, parseBody, parseId } from '../staff/http';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';

/** A store keeps this many held carts at once: a till is not a filing cabinet. */
export const MAX_LIVE_HOLDS = 30;

/** A taken hold can be opened again for this long (a lost answer must not lose the cart). */
export const TAKEN_GRACE_MINUTES = 10;

const IdempotencyKey = z.string().trim().min(8).max(100);

const HoldLine = z
  .object({
    productId: z.string().uuid(),
    qty: z.number().int().min(1).max(100_000),
    unit: z.string().trim().min(1).max(40).nullish(),
  })
  .strict();
const HoldDiscount = z
  .object({
    kind: z.enum(['percent', 'amount', 'price']),
    value: z.number().int().min(1).max(1_000_000_000),
  })
  .strict();
const HoldInput = z
  .object({
    lines: z.array(HoldLine).min(1).max(100),
    note: z.string().trim().max(200).default(''),
    // Keyed like the till's lines (product id, unit); the key is only matched back to a line when it is opened.
    discounts: z.record(z.string().max(100), HoldDiscount).default({}),
    memberId: z.string().uuid().nullish(),
    // F2-02: the voucher code only; it is checked again (quota, minimum, dates) when the cart is opened and paid.
    voucherCode: z.string().trim().toUpperCase().max(40).nullish(),
    // V3-08 (g68-02): the buyer source the cashier picked goes aside with the cart and comes back with it.
    buyerSource: z.enum(BUYER_SOURCES).nullish(),
  })
  .strict();

type Held = z.infer<typeof HoldInput>;

const summary = {
  id: cartHolds.id,
  number: cartHolds.number,
  day: cartHolds.day,
  actorId: cartHolds.actorId,
  actorKind: cartHolds.actorKind,
  itemCount: cartHolds.itemCount,
  createdAt: cartHolds.createdAt,
};

const alive = (tenantId: string) =>
  and(
    eq(cartHolds.tenantId, tenantId),
    gt(cartHolds.expiresAt, sql`now()`),
    isNull(cartHolds.takenAt),
  );

@Injectable()
export class HoldsService {
  constructor(@InjectDb() private readonly db: Db) {}

  async create(s: PosSession, input: Held, key?: string) {
    try {
      return await this.createOnce(s, input, key);
    } catch (e) {
      // Two taps of one request raced: the second one answers the first one's hold.
      if (key && isUniqueViolation(e)) {
        const again = await this.byKey(s.tenantId, key);
        if (again) return again;
      }
      throw e;
    }
  }

  private async byKey(tenantId: string, key: string) {
    const [row] = await this.db
      .select(summary)
      .from(cartHolds)
      .where(
        and(
          eq(cartHolds.tenantId, tenantId),
          eq(cartHolds.idempotencyKey, key),
        ),
      )
      .limit(1);
    return row;
  }

  private async createOnce(s: PosSession, input: Held, key?: string) {
    if (key) {
      const first = await this.byKey(s.tenantId, key);
      if (first) return first;
    }
    const ids = [...new Set(input.lines.map((l) => l.productId))];
    return this.db.transaction(async (tx) => {
      const found = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.tenantId, s.tenantId),
            inArray(products.id, ids),
            isNull(products.deletedAt),
          ),
        );
      if (found.length !== ids.length) {
        throw new NotFoundException('Ada barang yang tidak ditemukan.');
      }
      if (input.memberId) {
        const [m] = await tx
          .select({ id: members.id })
          .from(members)
          .where(
            and(
              eq(members.tenantId, s.tenantId),
              eq(members.id, input.memberId),
              isNull(members.deletedAt),
            ),
          )
          .limit(1);
        if (!m) throw new NotFoundException('Pelanggan tidak ditemukan.');
      }
      // The number is taken first: it locks the store's counter row, so two holds of one store are serialised
      // and the cap below is counted without a race.
      const n = await takeNumber(tx, s.tenantId, 'hold');
      await tx
        .delete(cartHolds)
        .where(
          and(
            eq(cartHolds.tenantId, s.tenantId),
            sql`(${cartHolds.expiresAt} <= now() or ${cartHolds.takenAt} <= now() - make_interval(mins => ${TAKEN_GRACE_MINUTES}))`,
          ),
        );
      const [{ live }] = await tx
        .select({ live: sql<number>`count(*)::int` })
        .from(cartHolds)
        .where(alive(s.tenantId));
      if (live >= MAX_LIVE_HOLDS) {
        throw new ConflictException({
          message: `Sudah ada ${MAX_LIVE_HOLDS} keranjang ditahan. Buka atau hapus salah satunya dulu.`,
          code: 'HOLDS_FULL',
        });
      }
      const [row] = await tx
        .insert(cartHolds)
        .values({
          tenantId: s.tenantId,
          number: n.number,
          day: n.day ?? sql`(now() at time zone 'Asia/Jakarta')::date`,
          actorId: s.actorId,
          actorKind: s.kind === 'cashier' ? 'cashier' : 'owner',
          cart: {
            lines: input.lines,
            note: input.note,
            discounts: input.discounts,
            memberId: input.memberId ?? null,
            voucherCode: input.voucherCode || null,
            buyerSource: input.buyerSource ?? null,
          },
          idempotencyKey: key ?? null,
          itemCount: input.lines.reduce((sum, l) => sum + l.qty, 0),
          // The end of the next store day: day + 2 at 00:00 Jakarta.
          expiresAt: sql`(((now() at time zone 'Asia/Jakarta')::date + 2)::timestamp at time zone 'Asia/Jakarta')`,
        })
        .returning(summary);
      return row;
    });
  }

  /** Every live hold of the store, oldest first, with who held it. `stale`: held on an earlier store day. */
  async list(tenantId: string) {
    const rows = await this.db
      .select({
        ...summary,
        staffName: staff.name,
        cart: cartHolds.cart,
        stale: sql<boolean>`${cartHolds.day} < (now() at time zone 'Asia/Jakarta')::date`,
      })
      .from(cartHolds)
      .leftJoin(
        staff,
        and(
          eq(staff.tenantId, cartHolds.tenantId),
          eq(staff.id, cartHolds.actorId),
        ),
      )
      .where(alive(tenantId))
      .orderBy(asc(cartHolds.createdAt));
    const linesOf = (r: (typeof rows)[number]) =>
      ((r.cart as { lines?: Held['lines'] }).lines ?? []).filter(
        (l) => typeof l.productId === 'string',
      );
    const ids = [
      ...new Set(rows.flatMap((r) => linesOf(r).map((l) => l.productId))),
    ];
    const prods = ids.length
      ? await this.db
          .select({
            id: products.id,
            name: products.name,
            price: products.sellingPrice,
          })
          .from(products)
          .where(
            and(eq(products.tenantId, tenantId), inArray(products.id, ids)),
          )
      : [];
    const units = ids.length
      ? await this.db
          .select({
            productId: productUnits.productId,
            name: productUnits.name,
            price: productUnits.price,
          })
          .from(productUnits)
          .where(
            and(
              eq(productUnits.tenantId, tenantId),
              inArray(productUnits.productId, ids),
            ),
          )
      : [];
    const byId = new Map(prods.map((p) => [p.id, p]));
    const unitPrice = (productId: string, unit?: string | null) =>
      unit
        ? units.find(
            (u) =>
              u.productId === productId &&
              u.name.toLowerCase() === unit.toLowerCase(),
          )?.price
        : undefined;
    return {
      data: rows.map((r) => {
        const lines = linesOf(r);
        return {
          id: r.id,
          number: r.number,
          day: r.day,
          itemCount: r.itemCount,
          createdAt: r.createdAt,
          stale: r.stale,
          heldBy:
            r.actorKind === 'owner' ? 'Pemilik' : (r.staffName ?? 'Kasir'),
          /** Only to tell holds apart: the first item's name and the list-price total (before discounts and wholesale tiers; the till prices the cart again when it is opened). */
          firstItem: byId.get(lines[0]?.productId)?.name ?? null,
          estimatedTotal: lines.reduce(
            (sum, l) =>
              sum +
              l.qty *
                (unitPrice(l.productId, l.unit) ??
                  byId.get(l.productId)?.price ??
                  0),
            0,
          ),
        };
      }),
    };
  }

  /**
   * Opening a hold takes it: one statement marks the row taken and answers its cart, so two cashiers who tap the same
   * hold never both get it. The cart goes into the till's own saved cart at once.
   */
  async take(s: PosSession, id: string) {
    const tenantId = s.tenantId;
    const [taken] = await this.db
      .update(cartHolds)
      .set({ takenAt: sql`now()`, takenBy: s.actorId })
      .where(and(alive(tenantId), eq(cartHolds.id, id)))
      .returning({ ...summary, cart: cartHolds.cart });
    // Already taken a moment ago (the answer never reached the till): the same cart again, for a short grace.
    const [again] = taken
      ? []
      : await this.db
          .select({ ...summary, cart: cartHolds.cart })
          .from(cartHolds)
          .where(
            and(
              eq(cartHolds.tenantId, tenantId),
              eq(cartHolds.id, id),
              eq(cartHolds.takenBy, s.actorId),
              gt(
                cartHolds.takenAt,
                sql`now() - make_interval(mins => ${TAKEN_GRACE_MINUTES})`,
              ),
            ),
          )
          .limit(1);
    const row = taken ?? again;
    if (!row) throw new NotFoundException('Tahanan tidak ditemukan.');
    // The customer is read again: one who was deleted meanwhile is simply not on the reopened cart.
    const memberId = (row.cart as { memberId?: string | null }).memberId;
    const [member] = memberId
      ? await this.db
          .select({ id: members.id, name: members.name, code: members.code })
          .from(members)
          .where(
            and(
              eq(members.tenantId, tenantId),
              eq(members.id, memberId),
              isNull(members.deletedAt),
            ),
          )
          .limit(1)
      : [];
    return {
      id: row.id,
      number: row.number,
      day: row.day,
      itemCount: row.itemCount,
      cart: row.cart,
      member: member ?? null,
    };
  }

  async remove(tenantId: string, id: string) {
    const rows = await this.db
      .delete(cartHolds)
      .where(and(eq(cartHolds.tenantId, tenantId), eq(cartHolds.id, id)))
      .returning({ id: cartHolds.id });
    if (rows.length === 0)
      throw new NotFoundException('Tahanan tidak ditemukan.');
  }
}

@Controller('holds')
export class HoldsController {
  constructor(private readonly holds: HoldsService) {}

  @Post()
  @RequirePermission('sales.create')
  create(
    @CurrentSession() s: PosSession,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.holds.create(
      s,
      parseBody(HoldInput, body),
      key === undefined ? undefined : parseBody(IdempotencyKey, key),
    );
  }

  @Get()
  @RequirePermission('sales.create')
  list(@CurrentSession() s: PosSession) {
    return this.holds.list(s.tenantId);
  }

  @Post(':id/take')
  @HttpCode(200)
  @RequirePermission('sales.create')
  take(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.holds.take(s, parseId(id));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('sales.create')
  async remove(@CurrentSession() s: PosSession, @Param('id') id: string) {
    await this.holds.remove(s.tenantId, parseId(id));
  }
}

@Module({
  controllers: [HoldsController],
  providers: [HoldsService],
  exports: [HoldsService],
})
export class HoldsModule {}
