import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pos } from './_base';
import { categories } from './catalog';
import { sales } from './sales';
import { tenants } from './tenants';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'restrict' });

/**
 * UMK-2385 RM6 (design 77): the places an order is cooked or made ("Dapur", "Bar"). Each takes the menu of its
 * categories; a category belongs to one station at most. Which printer prints a station's ticket is set on the
 * device, never here (R8).
 */
export const kitchenStations = pos
  .table(
    'kitchen_stations',
    {
      id: id(),
      tenantId: tenantId(),
      name: text('name').notNull(),
      position: integer('position').notNull().default(0),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('kitchen_stations_tenant_name_uq').on(
        t.tenantId,
        sql`lower(${t.name})`,
      ),
    ],
  )
  .enableRLS();

export const kitchenStationCategories = pos
  .table(
    'kitchen_station_categories',
    {
      id: id(),
      tenantId: tenantId(),
      stationId: uuid('station_id')
        .notNull()
        .references(() => kitchenStations.id, { onDelete: 'cascade' }),
      categoryId: uuid('category_id')
        .notNull()
        .references(() => categories.id, { onDelete: 'cascade' }),
    },
    (t) => [
      uniqueIndex('kitchen_station_categories_category_uq').on(t.categoryId),
      index('kitchen_station_categories_station_idx').on(t.stationId),
      index('kitchen_station_categories_tenant_idx').on(t.tenantId),
    ],
  )
  .enableRLS();

/**
 * Which kitchen tickets of a sale a device printed ("Tercetak" / "Belum tercetak"), and the "BATAL" ticket of a voided
 * sale. Printing again changes nothing here but the time; stock and money never move on a print. `station_id` has no
 * FK: a deleted station's history stays.
 */
export const kitchenTicketPrints = pos
  .table(
    'kitchen_ticket_prints',
    {
      id: id(),
      tenantId: tenantId(),
      saleId: uuid('sale_id').notNull(),
      stationId: uuid('station_id').notNull(),
      printedAt: timestamp('printed_at', { withTimezone: true }),
      voidPrintedAt: timestamp('void_printed_at', { withTimezone: true }),
    },
    (t) => [
      uniqueIndex('kitchen_ticket_prints_uq').on(t.saleId, t.stationId),
      index('kitchen_ticket_prints_tenant_idx').on(t.tenantId),
      foreignKey({
        columns: [t.tenantId, t.saleId],
        foreignColumns: [sales.tenantId, sales.id],
      }).onDelete('restrict'),
    ],
  )
  .enableRLS();
