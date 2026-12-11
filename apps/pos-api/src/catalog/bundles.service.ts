import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { fieldError } from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import { bundleItems, products } from '../db/schema';
import { Uuid } from './catalog.schemas';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export const MAX_BUNDLE_ITEMS = 10;

/** `PUT /catalog/products/:productId/bundle-items`: the paket's fixed items, in order; the list replaces the old one. */
export const BundleItemsInput = z
  .object({
    items: z
      .array(
        z
          .object({
            productId: Uuid,
            qty: z
              .number({ invalid_type_error: 'Jumlah harus berupa angka' })
              .int('Jumlah harus bilangan bulat')
              .min(1, 'Jumlah minimal 1')
              .max(1000, 'Jumlah maksimal 1.000')
              .default(1),
          })
          .strict(),
      )
      .max(MAX_BUNDLE_ITEMS, `Maksimal ${MAX_BUNDLE_ITEMS} isi tetap`)
      .refine(
        (xs) => new Set(xs.map((x) => x.productId)).size === xs.length,
        'Satu produk cukup satu baris, ubah jumlahnya',
      ),
  })
  .strict();
export type BundleItemsInput = z.infer<typeof BundleItemsInput>;

export type BundleItem = {
  productId: string;
  name: string;
  qty: number;
  type: string;
};

/** The fixed items of these pakets (live or deleted components alike: a sold paket keeps drawing what it holds). */
export async function loadBundleItems(
  db: Db | Tx,
  tenantId: string,
  bundleIds: string[],
) {
  const out = new Map<string, BundleItem[]>();
  if (!bundleIds.length) return out;
  const rows = await db
    .select({
      bundleId: bundleItems.bundleId,
      productId: bundleItems.productId,
      name: products.name,
      qty: bundleItems.qty,
      type: products.type,
    })
    .from(bundleItems)
    .innerJoin(products, eq(products.id, bundleItems.productId))
    .where(
      and(
        eq(bundleItems.tenantId, tenantId),
        inArray(bundleItems.bundleId, bundleIds),
      ),
    )
    .orderBy(asc(bundleItems.position));
  for (const { bundleId, ...item } of rows) {
    const list = out.get(bundleId) ?? [];
    list.push(item);
    out.set(bundleId, list);
  }
  return out;
}

/**
 * UMK-2385 RM4 (design 77): a paket's fixed items. Its choice slots are option groups whose options name a product
 * (OptionsService). Every query filters the session's tenant; another store's ids answer 404 or 422.
 */
@Injectable()
export class BundlesService {
  constructor(@InjectDb() private readonly db: Db) {}

  async items(tenantId: string, bundleId: string) {
    await this.bundle(this.db, tenantId, bundleId);
    const byBundle = await loadBundleItems(this.db, tenantId, [bundleId]);
    return { items: byBundle.get(bundleId) ?? [] };
  }

  async setItems(tenantId: string, bundleId: string, input: BundleItemsInput) {
    await this.db.transaction(async (tx) => {
      await this.bundle(tx, tenantId, bundleId, true);
      const ids = input.items.map((i) => i.productId);
      const found = ids.length
        ? await tx
            .select({ id: products.id, type: products.type })
            .from(products)
            .where(
              and(
                eq(products.tenantId, tenantId),
                inArray(products.id, ids),
                isNull(products.deletedAt),
              ),
            )
        : [];
      const types = new Map(found.map((p) => [p.id, p.type]));
      for (const [i, item] of input.items.entries()) {
        const type = types.get(item.productId);
        if (!type)
          throw fieldError(`items.${i}.productId`, 'Produk tidak ditemukan');
        if (type === 'bundle')
          throw fieldError(
            `items.${i}.productId`,
            'Paket tidak bisa menjadi isi paket lain',
          );
      }
      await tx
        .delete(bundleItems)
        .where(
          and(
            eq(bundleItems.tenantId, tenantId),
            eq(bundleItems.bundleId, bundleId),
          ),
        );
      if (input.items.length)
        await tx.insert(bundleItems).values(
          input.items.map((item, position) => ({
            tenantId,
            bundleId,
            productId: item.productId,
            qty: item.qty,
            position,
          })),
        );
    });
    return this.items(tenantId, bundleId);
  }

  private async bundle(
    db: Db | Tx,
    tenantId: string,
    id: string,
    lock = false,
  ) {
    const q = db
      .select({ type: products.type })
      .from(products)
      .where(
        and(
          eq(products.tenantId, tenantId),
          eq(products.id, id),
          isNull(products.deletedAt),
        ),
      );
    const [p] = lock ? await q.for('update') : await q;
    if (!p) throw new NotFoundException('Produk tidak ditemukan');
    if (p.type !== 'bundle')
      throw fieldError('items', 'Produk ini bukan paket');
  }
}
