import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { pos, rupiah } from './_base';
import { tenants } from './tenants';

// G3a "Bandingkan tokoku" (plan 2026-12-15-003, design 85): an opt-in comparison with stores of the same kind
// nearby. A store that joins gives its own ratios, computed every night; it sees only aggregates of a cell of at
// least BENCHMARK_MIN_STORES stores, never another store's row. Leaving deletes both rows.

const tenantRef = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'restrict' });

/** The owner's consent and the store's region, as typed (normalised: lower case, single spaces). */
export const benchmarkMembers = pos
  .table(
    'benchmark_members',
    {
      tenantId: tenantRef(),
      province: text('province').notNull(),
      city: text('city').notNull(),
      district: text('district').notNull(),
      joinedAt: timestamp('joined_at', { withTimezone: true })
        .notNull()
        .defaultNow(),
      joinedBy: uuid('joined_by').notNull(),
      /** When the nightly job last looked at this store (also while it is too young to compare). */
      checkedAt: timestamp('checked_at', { withTimezone: true }),
    },
    (t) => [
      primaryKey({ columns: [t.tenantId] }),
      index('benchmark_members_region_ix').on(t.province, t.city, t.district),
    ],
  )
  .enableRLS();

/**
 * One store's ratios from its last complete 3 months, written by the nightly job. Ratios and the store's own basket
 * only: never a rupiah total. `business_type` is copied from the store profile when it is computed, so a cell is
 * one query.
 */
export const benchmarkSnapshots = pos
  .table(
    'benchmark_snapshots',
    {
      tenantId: tenantRef(),
      businessType: text('business_type').notNull(),
      computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
      /** The last whole month the figures cover, `YYYY-MM-01`. */
      monthTo: text('month_to').notNull(),
      growthPct: integer('growth_pct'),
      marginPct: integer('margin_pct'),
      basket: rupiah('basket'),
      stockDays: integer('stock_days'),
      qrisPct: integer('qris_pct'),
      /** The busiest 2-hour window of the day (its first hour, 0-22), by count of sales. */
      peakHour: integer('peak_hour'),
    },
    (t) => [
      primaryKey({ columns: [t.tenantId] }),
      check(
        'benchmark_snapshots_peak_ck',
        sql`${t.peakHour} is null or ${t.peakHour} between 0 and 22`,
      ),
    ],
  )
  .enableRLS();
