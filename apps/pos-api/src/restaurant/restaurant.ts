import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/db.module';
import { ORDER_TYPES, restaurantSettings, type OrderType } from '../db/schema';
import { HOLD_NUMBER_TIMEZONE } from '../sales/numbers';
import type { Tx } from '../stock/stock.service';

const FEATURES = {
  enabled: z.boolean(),
  menuOptions: z.boolean(),
  lineNotes: z.boolean(),
  orderTypes: z.boolean(),
  bundles: z.boolean(),
  kitchenTickets: z.boolean(),
  queueNumbers: z.boolean(),
  dineIn: z.boolean(),
  takeaway: z.boolean(),
  ojol: z.boolean(),
  defaultOrderType: z.enum(ORDER_TYPES, {
    errorMap: () => ({ message: 'Jenis pesanan tidak dikenal' }),
  }),
};

/** `PUT /restaurant/settings`: any subset of the switches; what is left out keeps its value. */
export const RestaurantSettingsInput = z
  .object(FEATURES)
  .partial()
  .strict()
  .refine((o) => Object.keys(o).length > 0, 'Tidak ada yang diubah');
export type RestaurantSettingsInput = z.infer<typeof RestaurantSettingsInput>;

export type RestaurantSettings = {
  [K in keyof typeof FEATURES]: z.infer<(typeof FEATURES)[K]>;
};

/** A store without a row: the mode is off, and every feature would start on once the owner turns it on. */
export const RESTAURANT_OFF: RestaurantSettings = {
  enabled: false,
  menuOptions: true,
  lineNotes: true,
  orderTypes: true,
  bundles: true,
  kitchenTickets: true,
  queueNumbers: true,
  dineIn: true,
  takeaway: true,
  ojol: true,
  defaultOrderType: 'dine_in',
};

export const columns = {
  enabled: restaurantSettings.enabled,
  menuOptions: restaurantSettings.menuOptions,
  lineNotes: restaurantSettings.lineNotes,
  orderTypes: restaurantSettings.orderTypes,
  bundles: restaurantSettings.bundles,
  kitchenTickets: restaurantSettings.kitchenTickets,
  queueNumbers: restaurantSettings.queueNumbers,
  dineIn: restaurantSettings.dineIn,
  takeaway: restaurantSettings.takeaway,
  ojol: restaurantSettings.ojol,
  defaultOrderType: restaurantSettings.defaultOrderType,
};

export async function restaurantOf(
  db: Db | Tx,
  tenantId: string,
): Promise<RestaurantSettings> {
  const [row] = await db
    .select(columns)
    .from(restaurantSettings)
    .where(eq(restaurantSettings.tenantId, tenantId));
  return row ?? RESTAURANT_OFF;
}

/** The order types the till offers now: none while the mode or its order types are off. */
export const offeredOrderTypes = (r: RestaurantSettings): OrderType[] =>
  r.enabled && r.orderTypes
    ? ORDER_TYPES.filter((t) =>
        t === 'dine_in' ? r.dineIn : t === 'takeaway' ? r.takeaway : r.ojol,
      )
    : [];

/** "A-014": the queue number as the till, the receipt and the ticket print it (one sequence, owner ruling). */
export const queueLabel = (n: number | null) =>
  n === null ? null : `A-${String(n).padStart(3, '0')}`;

/**
 * RM5: the next queue number, taken in the transaction that completes a sale (like the receipt number), from 1
 * every store day. Null while the mode or its queue numbers are off. The update locks the store's row until the
 * transaction ends, so two sales never share a number and a rollback gives it back.
 */
export async function takeQueueNumber(
  tx: Tx,
  tenantId: string,
): Promise<{ queueNumber: number; queueDay: string } | null> {
  const today = sql`(now() at time zone ${HOLD_NUMBER_TIMEZONE})::date`;
  const [row] = await tx
    .update(restaurantSettings)
    .set({
      // A later day starts again at 1; an earlier one (a clock that went back) keeps counting in the counter's day.
      lastQueueNumber: sql`case when ${restaurantSettings.queueDay} >= ${today}
        then ${restaurantSettings.lastQueueNumber} + 1 else 1 end`,
      queueDay: sql`greatest(${restaurantSettings.queueDay}, ${today})`,
    })
    .where(
      and(
        eq(restaurantSettings.tenantId, tenantId),
        eq(restaurantSettings.enabled, true),
        eq(restaurantSettings.queueNumbers, true),
      ),
    )
    .returning({
      queueNumber: restaurantSettings.lastQueueNumber,
      queueDay: restaurantSettings.queueDay,
    });
  return row ? { queueNumber: row.queueNumber, queueDay: row.queueDay! } : null;
}
