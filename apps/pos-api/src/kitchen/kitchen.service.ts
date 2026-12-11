import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { fieldError } from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import {
  categories,
  kitchenStationCategories,
  kitchenStations,
  kitchenTicketPrints,
  products,
  saleLineItems,
  saleLineOptions,
  saleLines,
} from '../db/schema';
import { Uuid } from '../catalog/catalog.schemas';
import { restaurantOf } from '../restaurant/restaurant';
import { SalesService } from '../sales/sales.service';
import type { PosSession } from '../tenancy/session';

export const MAX_STATIONS = 10;

export const StationInput = z
  .object({
    name: z
      .string({ required_error: 'Nama station wajib diisi' })
      .trim()
      .min(1, 'Nama station wajib diisi')
      .max(30, 'Maksimal 30 karakter'),
    categoryIds: z
      .array(Uuid)
      .max(100)
      .refine(
        (xs) => new Set(xs).size === xs.length,
        'Kategori tidak boleh ganda',
      )
      .default([]),
  })
  .strict();
export type StationInput = z.infer<typeof StationInput>;

export const PrintedInput = z
  .object({ kind: z.enum(['order', 'void']).default('order') })
  .strict();
export type PrintedInput = z.infer<typeof PrintedInput>;

/** What the ticket says the order is (design 76): big under the queue number. */
const ORDER_LABELS: Record<string, string> = {
  dine_in: 'Makan di sini',
  takeaway: 'Bungkus',
  gofood: 'GoFood',
  grabfood: 'GrabFood',
  shopeefood: 'ShopeeFood',
};

type Entry = {
  qty: number;
  name: string;
  // A paket's fixed items at this station, the line's options, and its note: printed under the line.
  details: string[];
  options: string[];
  note: string | null;
};

const isNameTaken = (e: unknown) =>
  (e as { code?: string; constraint_name?: string }).code === '23505' &&
  (e as { constraint_name?: string }).constraint_name ===
    'kitchen_stations_tenant_name_uq';
const isCategoryTaken = (e: unknown) =>
  (e as { code?: string; constraint_name?: string }).code === '23505' &&
  (e as { constraint_name?: string }).constraint_name ===
    'kitchen_station_categories_category_uq';

/**
 * UMK-2385 RM6 (design 77): kitchen stations and the tickets of a sale, one per station, without prices or the
 * customer's name. The device prints them (R8) and reports back; a print never moves stock or money.
 */
@Injectable()
export class KitchenService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  async stations(tenantId: string) {
    const rows = await this.db
      .select()
      .from(kitchenStations)
      .where(eq(kitchenStations.tenantId, tenantId))
      .orderBy(asc(kitchenStations.position), asc(kitchenStations.name));
    const links = await this.db
      .select({
        stationId: kitchenStationCategories.stationId,
        id: categories.id,
        name: categories.name,
      })
      .from(kitchenStationCategories)
      .innerJoin(
        categories,
        eq(categories.id, kitchenStationCategories.categoryId),
      )
      .where(eq(kitchenStationCategories.tenantId, tenantId))
      .orderBy(asc(categories.name));
    const routed = new Set(links.map((l) => l.id));
    const live = await this.db
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(
        and(eq(categories.tenantId, tenantId), isNull(categories.deletedAt)),
      )
      .orderBy(asc(categories.name));
    return {
      stations: rows.map((st) => ({
        id: st.id,
        name: st.name,
        categories: links
          .filter((l) => l.stationId === st.id)
          .map(({ id, name }) => ({ id, name })),
      })),
      // The settings screen warns: these categories print on no ticket.
      unroutedCategories: live.filter((c) => !routed.has(c.id)),
    };
  }

  async create(tenantId: string, input: StationInput) {
    await this.write(async () =>
      this.db.transaction(async (tx) => {
        const [{ n }] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(kitchenStations)
          .where(eq(kitchenStations.tenantId, tenantId));
        if (n >= MAX_STATIONS)
          throw fieldError('name', `Maksimal ${MAX_STATIONS} station`);
        const [st] = await tx
          .insert(kitchenStations)
          .values({ tenantId, name: input.name, position: n })
          .returning({ id: kitchenStations.id });
        await this.setCategories(tx, tenantId, st.id, input.categoryIds);
      }),
    );
    return this.stations(tenantId);
  }

  async update(tenantId: string, id: string, input: StationInput) {
    await this.write(async () =>
      this.db.transaction(async (tx) => {
        const [st] = await tx
          .update(kitchenStations)
          .set({ name: input.name })
          .where(
            and(
              eq(kitchenStations.tenantId, tenantId),
              eq(kitchenStations.id, id),
            ),
          )
          .returning({ id: kitchenStations.id });
        if (!st) throw new NotFoundException('Station tidak ditemukan');
        await this.setCategories(tx, tenantId, id, input.categoryIds);
      }),
    );
    return this.stations(tenantId);
  }

  async remove(tenantId: string, id: string) {
    const gone = await this.db
      .delete(kitchenStations)
      .where(
        and(eq(kitchenStations.tenantId, tenantId), eq(kitchenStations.id, id)),
      )
      .returning({ id: kitchenStations.id });
    if (!gone.length) throw new NotFoundException('Station tidak ditemukan');
    return this.stations(tenantId);
  }

  private async setCategories(
    tx: Parameters<Parameters<Db['transaction']>[0]>[0],
    tenantId: string,
    stationId: string,
    categoryIds: string[],
  ) {
    if (categoryIds.length) {
      const found = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(
            eq(categories.tenantId, tenantId),
            inArray(categories.id, categoryIds),
            isNull(categories.deletedAt),
          ),
        );
      const ok = new Set(found.map((c) => c.id));
      const bad = categoryIds.findIndex((c) => !ok.has(c));
      if (bad >= 0)
        throw fieldError(`categoryIds.${bad}`, 'Kategori tidak ditemukan');
    }
    await tx
      .delete(kitchenStationCategories)
      .where(
        and(
          eq(kitchenStationCategories.tenantId, tenantId),
          eq(kitchenStationCategories.stationId, stationId),
        ),
      );
    if (categoryIds.length)
      await tx.insert(kitchenStationCategories).values(
        categoryIds.map((categoryId) => ({
          tenantId,
          stationId,
          categoryId,
        })),
      );
  }

  private async write(op: () => Promise<unknown>) {
    try {
      await op();
    } catch (e) {
      if (isNameTaken(e))
        throw fieldError('name', 'Nama station sudah dipakai', 409);
      if (isCategoryTaken(e))
        throw fieldError(
          'categoryIds',
          'Kategori ini sudah masuk station lain',
          409,
        );
      throw e;
    }
  }

  /**
   * The sale's tickets, one per station that has something to make. A paket's fixed items go to their own
   * categories' stations under the paket's name, and the product chosen in its slot goes to its station as
   * "Es teh (dari Paket Hemat A)". A line whose category is in no station prints on no ticket.
   */
  async tickets(s: PosSession, saleId: string) {
    // The receipt's own rules decide who may read it, and that it is a receipt (completed or voided).
    const receipt = await this.sales.receipt(s, saleId);
    const resto = await restaurantOf(this.db, s.tenantId);
    const stationOf = await this.stationOfCategory(s.tenantId);
    const lines = await this.db
      .select({
        id: saleLines.id,
        name: saleLines.name,
        qty: saleLines.qty,
        unitQty: saleLines.unitQty,
        unit: saleLines.unit,
        note: saleLines.note,
        categoryId: products.categoryId,
        type: products.type,
      })
      .from(saleLines)
      .innerJoin(products, eq(products.id, saleLines.productId))
      .where(
        and(eq(saleLines.tenantId, s.tenantId), eq(saleLines.saleId, saleId)),
      )
      .orderBy(asc(saleLines.name), asc(saleLines.id));
    const opts = await this.db
      .select({
        saleLineId: saleLineOptions.saleLineId,
        name: saleLineOptions.name,
        productQty: saleLineOptions.productQty,
        categoryId: products.categoryId,
        type: products.type,
      })
      .from(saleLineOptions)
      .leftJoin(products, eq(products.id, saleLineOptions.productId))
      .where(
        and(
          eq(saleLineOptions.tenantId, s.tenantId),
          eq(saleLineOptions.saleId, saleId),
        ),
      )
      .orderBy(asc(saleLineOptions.position));
    const items = await this.db
      .select({
        saleLineId: saleLineItems.saleLineId,
        name: saleLineItems.name,
        qty: saleLineItems.qty,
        categoryId: products.categoryId,
      })
      .from(saleLineItems)
      .innerJoin(products, eq(products.id, saleLineItems.productId))
      .where(
        and(
          eq(saleLineItems.tenantId, s.tenantId),
          eq(saleLineItems.saleId, saleId),
        ),
      )
      .orderBy(asc(saleLineItems.position));

    const byStation = new Map<string, Entry[]>();
    const add = (categoryId: string | null, e: Entry) => {
      const st = categoryId ? stationOf.get(categoryId) : undefined;
      if (!st) return;
      byStation.set(st, [...(byStation.get(st) ?? []), e]);
    };
    for (const l of lines) {
      const qty = l.qty;
      const name = l.unitQty === 1 ? l.name : `${l.name} (${l.unit})`;
      const lineOpts = opts.filter((o) => o.saleLineId === l.id);
      if (l.type !== 'bundle') {
        add(l.categoryId, {
          qty,
          name,
          details: [],
          options: lineOpts.map((o) => o.name),
          note: l.note,
        });
        continue;
      }
      // A paket: its fixed items by station, under the paket's name; its slot products each at their station.
      const perPaket = (n: number) => n / (l.qty * l.unitQty);
      const fixed = items.filter((x) => x.saleLineId === l.id);
      const stations = new Map<string, string[]>();
      for (const x of fixed) {
        const st = stationOf.get(x.categoryId);
        if (!st) continue;
        const each = perPaket(x.qty);
        stations.set(st, [
          ...(stations.get(st) ?? []),
          each === 1 ? x.name : `${each} ${x.name}`,
        ]);
      }
      const plain = lineOpts.filter(
        (o) => !o.categoryId || o.type === 'ingredient',
      );
      for (const [st, details] of stations)
        byStation.set(st, [
          ...(byStation.get(st) ?? []),
          {
            qty,
            name,
            details,
            options: plain.map((o) => o.name),
            note: l.note,
          },
        ]);
      for (const o of lineOpts)
        if (o.categoryId && o.type !== 'ingredient')
          add(o.categoryId, {
            qty: o.productQty ?? qty,
            name: `${o.name} (dari ${l.name})`,
            details: [],
            options: [],
            note: stations.size ? null : l.note,
          });
    }

    const { stations } = await this.stations(s.tenantId);
    const prints = await this.db
      .select()
      .from(kitchenTicketPrints)
      .where(
        and(
          eq(kitchenTicketPrints.tenantId, s.tenantId),
          eq(kitchenTicketPrints.saleId, saleId),
        ),
      );
    const cancelled = receipt.status === 'void';
    return {
      // The till prints them by itself after payment only while the owner has kitchen tickets on.
      enabled: resto.enabled && resto.kitchenTickets,
      tickets: stations
        .filter((st) => byStation.has(st.id))
        .map((st) => {
          const p = prints.find((x) => x.stationId === st.id);
          return {
            stationId: st.id,
            stationName: st.name,
            receiptNumber: receipt.receiptNumber,
            queueLabel: receipt.queueLabel,
            orderType: receipt.orderType,
            orderLabel: receipt.ojolApp
              ? ORDER_LABELS[receipt.ojolApp]
              : receipt.orderType
                ? ORDER_LABELS[receipt.orderType]
                : null,
            ojolRef: receipt.ojolRef,
            tableLabel: receipt.tableLabel,
            cashier: receipt.cashier,
            createdAt: receipt.createdAt,
            entries: byStation.get(st.id)!,
            printedAt: p?.printedAt ?? null,
            // A voided sale whose ticket was printed prints a "BATAL" ticket once.
            cancelled,
            voidPrintedAt: p?.voidPrintedAt ?? null,
            needsVoidTicket: cancelled && !!p?.printedAt && !p?.voidPrintedAt,
          };
        }),
    };
  }

  /** The device printed a station's ticket (or its "BATAL" ticket). Stock and money never move here. */
  async printed(
    s: PosSession,
    saleId: string,
    stationId: string,
    input: PrintedInput,
  ) {
    const { tickets } = await this.tickets(s, saleId);
    const t = tickets.find((x) => x.stationId === stationId);
    if (!t) throw new NotFoundException('Tiket tidak ditemukan');
    if (input.kind === 'void' && !t.cancelled)
      throw fieldError('kind', 'Penjualan ini tidak dibatalkan');
    const now = sql`now()`;
    await this.db
      .insert(kitchenTicketPrints)
      .values({
        tenantId: s.tenantId,
        saleId,
        stationId,
        ...(input.kind === 'order'
          ? { printedAt: now }
          : { voidPrintedAt: now }),
      })
      .onConflictDoUpdate({
        target: [kitchenTicketPrints.saleId, kitchenTicketPrints.stationId],
        set:
          input.kind === 'order' ? { printedAt: now } : { voidPrintedAt: now },
      });
    return this.tickets(s, saleId);
  }

  private async stationOfCategory(tenantId: string) {
    const rows = await this.db
      .select({
        categoryId: kitchenStationCategories.categoryId,
        stationId: kitchenStationCategories.stationId,
      })
      .from(kitchenStationCategories)
      .where(eq(kitchenStationCategories.tenantId, tenantId));
    return new Map(rows.map((r) => [r.categoryId, r.stationId]));
  }
}
