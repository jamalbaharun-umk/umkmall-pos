import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  integer,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { pos, updatedAt } from './_base';
import { tenants } from './tenants';

/** UMK-2385 RM3: how an order leaves the till. Ojol orders also name their app (OJOL_APPS). */
export const ORDER_TYPES = ['dine_in', 'takeaway', 'ojol'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
export const OJOL_APPS = ['gofood', 'grabfood', 'shopeefood'] as const;
export type OjolApp = (typeof OJOL_APPS)[number];

/**
 * UMK-2385 (design 74): a store's restaurant mode, one row per store, written by the owner (or by onboarding for a
 * food business). No row is the mode off. Turning a feature off hides it at the till and keeps its data.
 * `last_queue_number` / `queue_day` are the daily queue counter (RM5, "A-014"), taken only when a sale completes.
 */
export const restaurantSettings = pos
  .table(
    'restaurant_settings',
    {
      tenantId: uuid('tenant_id')
        .primaryKey()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      enabled: boolean('enabled').notNull().default(false),
      menuOptions: boolean('menu_options').notNull().default(true),
      lineNotes: boolean('line_notes').notNull().default(true),
      orderTypes: boolean('order_types').notNull().default(true),
      bundles: boolean('bundles').notNull().default(true),
      kitchenTickets: boolean('kitchen_tickets').notNull().default(true),
      queueNumbers: boolean('queue_numbers').notNull().default(true),
      // Which order types the till offers, and the one it starts on.
      dineIn: boolean('dine_in').notNull().default(true),
      takeaway: boolean('takeaway').notNull().default(true),
      ojol: boolean('ojol').notNull().default(true),
      defaultOrderType: text('default_order_type', { enum: ORDER_TYPES })
        .notNull()
        .default('dine_in'),
      lastQueueNumber: integer('last_queue_number').notNull().default(0),
      queueDay: date('queue_day'),
      // Design 74's setup card: when the owner first chose the order types, and when a till's test print first
      // succeeded (set once, never cleared). Neither changes what the till does.
      orderTypesSetAt: timestamp('order_types_set_at', { withTimezone: true }),
      printerReadyAt: timestamp('printer_ready_at', { withTimezone: true }),
      updatedAt: updatedAt(),
    },
    (t) => [
      check(
        'restaurant_settings_order_type_ck',
        sql`${t.defaultOrderType} in ('dine_in', 'takeaway', 'ojol')`,
      ),
      check(
        'restaurant_settings_types_ck',
        sql`(${t.dineIn} or ${t.takeaway} or ${t.ojol})
          and (${t.defaultOrderType} <> 'dine_in' or ${t.dineIn})
          and (${t.defaultOrderType} <> 'takeaway' or ${t.takeaway})
          and (${t.defaultOrderType} <> 'ojol' or ${t.ojol})`,
      ),
    ],
  )
  .enableRLS();
