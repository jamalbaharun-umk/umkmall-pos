import { ForbiddenException, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { fieldError } from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import {
  OJOL_APPS,
  ORDER_TYPES,
  restaurantSettings,
  type OjolApp,
  type OrderType,
} from '../db/schema';
import { DateRange } from '../reports/reports.schemas';
import { ReportsService } from '../reports/reports.service';
import type { PosSession } from '../tenancy/session';
import {
  columns,
  RESTAURANT_OFF,
  restaurantOf,
  type RestaurantSettingsInput,
} from './restaurant';

/** The report's words for each row (design 76: ojol split by app). */
export const ORDER_TYPE_LABELS: Record<
  Exclude<OrderType, 'ojol'> | OjolApp | 'unset',
  string
> = {
  dine_in: 'Makan di sini',
  takeaway: 'Bungkus',
  gofood: 'GoFood',
  grabfood: 'GrabFood',
  shopeefood: 'ShopeeFood',
  unset: 'Tanpa jenis',
};

const ORDER_TYPE_KEYS = [
  'dineIn',
  'takeaway',
  'ojol',
  'defaultOrderType',
] as const;

type Row = { kind: string | null; sales: unknown; revenue: unknown };

@Injectable()
export class RestaurantService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly reports: ReportsService,
  ) {}

  get(tenantId: string) {
    return restaurantOf(this.db, tenantId);
  }

  /** Design 74: only the owner changes the mode; an admin sees it without changing it. */
  async update(s: PosSession, input: RestaurantSettingsInput) {
    if (s.kind !== 'owner')
      throw new ForbiddenException({
        message: 'Hanya pemilik yang bisa mengubah Mode restoran',
      });
    return this.db.transaction(async (tx) => {
      const current = await tx
        .select(columns)
        .from(restaurantSettings)
        .where(eq(restaurantSettings.tenantId, s.tenantId))
        .for('update');
      const next = { ...(current[0] ?? RESTAURANT_OFF), ...input };
      const offered = {
        dine_in: next.dineIn,
        takeaway: next.takeaway,
        ojol: next.ojol,
      };
      if (!next.dineIn && !next.takeaway && !next.ojol)
        throw fieldError('dineIn', 'Nyalakan minimal satu jenis pesanan');
      if (!offered[next.defaultOrderType]) {
        // The starting type follows the switches when the owner turned it off and named no other one.
        if (input.defaultOrderType !== undefined)
          throw fieldError(
            'defaultOrderType',
            'Pilihan awal harus jenis pesanan yang menyala',
          );
        next.defaultOrderType = ORDER_TYPES.find((t) => offered[t])!;
      }
      // Design 74's step "Pilih jenis pesanan" is done once the owner saves any of the order-type choices.
      const choseTypes = ORDER_TYPE_KEYS.some((k) => input[k] !== undefined);
      const stamp = choseTypes
        ? {
            orderTypesSetAt: sql`coalesce(${restaurantSettings.orderTypesSetAt}, now())`,
          }
        : {};
      await tx
        .insert(restaurantSettings)
        .values({
          tenantId: s.tenantId,
          ...next,
          ...(choseTypes ? { orderTypesSetAt: sql`now()` } : {}),
        })
        .onConflictDoUpdate({
          target: restaurantSettings.tenantId,
          set: { ...next, ...stamp, updatedAt: sql`now()` },
        });
      return next;
    });
  }

  /**
   * Design 74: a till's test print succeeded. Stamped once per store (the setup card's "Hubungkan printer"); it says
   * nothing about the printer later, the till shows the live status itself.
   */
  async printerReady(tenantId: string) {
    await this.db
      .insert(restaurantSettings)
      .values({ tenantId, printerReadyAt: sql`now()` })
      .onConflictDoUpdate({
        target: restaurantSettings.tenantId,
        set: {
          printerReadyAt: sql`coalesce(${restaurantSettings.printerReadyAt}, now())`,
        },
      });
  }

  /**
   * Design 74's dashboard card "Siapkan toko makan minum": five steps, shown only while the mode is on and until
   * every step is done (like "Kelengkapan toko").
   */
  async setup(tenantId: string) {
    const [r] = [
      ...(await this.db.execute(sql`
        select coalesce((select enabled from pos.restaurant_settings where tenant_id = ${tenantId}), false) as enabled,
               exists (select 1 from pos.product_option_groups pog
                         join pos.products p on p.id = pog.product_id and p.tenant_id = pog.tenant_id
                        where pog.tenant_id = ${tenantId} and p.deleted_at is null and p.type <> 'bundle') as options,
               exists (select 1 from pos.restaurant_settings
                        where tenant_id = ${tenantId} and order_types_set_at is not null) as order_types,
               exists (select 1 from pos.restaurant_settings
                        where tenant_id = ${tenantId} and printer_ready_at is not null) as printer,
               exists (select 1 from pos.kitchen_stations where tenant_id = ${tenantId}) as kitchen,
               exists (select 1 from pos.products
                        where tenant_id = ${tenantId} and deleted_at is null and type = 'bundle') as bundle`)),
    ] as Record<string, unknown>[];
    const step = (key: string, label: string, done: unknown, to: string) => ({
      key,
      label,
      done: done === true,
      to,
    });
    const steps = [
      step(
        'menu_options',
        'Isi pilihan menu pertama',
        r.options,
        '/catalog/products',
      ),
      step(
        'order_types',
        'Pilih jenis pesanan',
        r.order_types,
        '/pengaturan/mode-restoran',
      ),
      step('printer', 'Hubungkan printer', r.printer, '/pengaturan/printer'),
      step(
        'kitchen_tickets',
        'Atur tiket dapur',
        r.kitchen,
        '/pengaturan/tiket-dapur',
      ),
      step('bundle', 'Buat satu paket', r.bundle, '/catalog/products'),
    ];
    const complete = steps.every((x) => x.done);
    return {
      visible: r.enabled === true && !complete,
      steps,
      doneCount: steps.filter((x) => x.done).length,
      complete,
    };
  }

  /** Design 76: revenue (without tax) per order type, ojol split by app. Completed sales, dated by `paid_at`. */
  async report(tenantId: string, range: DateRange) {
    const tz = await this.reports.timezone(tenantId);
    const { start, end } = this.reports.bounds(range, tz);
    const rows = [
      ...(await this.db.execute(sql`
        select coalesce(s.ojol_app, s.order_type) as kind, count(*) as sales,
               coalesce(sum(s.total - s.tax), 0) as revenue
          from pos.sales s
         where s.tenant_id = ${tenantId} and s.status = 'completed'
           and s.paid_at >= ${start} and s.paid_at < ${end}
         group by 1`)),
    ] as Row[];
    const found = new Map(
      rows.map((r) => [
        r.kind ?? 'unset',
        { sales: Number(r.sales), revenue: Number(r.revenue) },
      ]),
    );
    const keys = [
      'dine_in',
      'takeaway',
      ...OJOL_APPS,
      'unset',
    ] as (keyof typeof ORDER_TYPE_LABELS)[];
    const all = keys.map((key) => ({
      kind: key,
      label: ORDER_TYPE_LABELS[key],
      ojol: (OJOL_APPS as readonly string[]).includes(key),
      ...(found.get(key) ?? { sales: 0, revenue: 0 }),
    }));
    return {
      from: range.from,
      to: range.to,
      totals: {
        sales: all.reduce((t, r) => t + r.sales, 0),
        revenue: all.reduce((t, r) => t + r.revenue, 0),
      },
      rows: all,
    };
  }
}
