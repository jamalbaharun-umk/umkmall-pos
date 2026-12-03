import { Body, Controller, Injectable, Module, Put } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { validate } from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import { products } from '../db/schema';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { type StorefrontRefusal, storefrontRefusal } from './storefront';

/** Most products one bulk action changes (a page of the product list is at most 100). */
export const MAX_STOREFRONT_BATCH = 100;

export const StorefrontBatch = z
  .object({
    productIds: z
      .array(z.string().uuid('Produk tidak dikenal'))
      .min(1, 'Pilih paling sedikit satu produk')
      .max(
        MAX_STOREFRONT_BATCH,
        `Paling banyak ${MAX_STOREFRONT_BATCH} produk sekaligus`,
      ),
    show: z.boolean({ required_error: 'Pilih tampilkan atau sembunyikan' }),
  })
  .strict();

/**
 * V3-13 (design 70): "Tampilkan" or "Sembunyikan" for several products at once. Showing changes only the products that
 * can be shown and answers why the others could not ("3 siap tampil, 1 tidak aktif"); hiding changes all of them. Ids
 * of another store or a deleted product count as `missing` and are never touched.
 */
@Injectable()
export class StorefrontService {
  constructor(@InjectDb() private readonly db: Db) {}

  async batch(tenantId: string, input: z.output<typeof StorefrontBatch>) {
    const ids = [...new Set(input.productIds)];
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select({
          id: products.id,
          isActive: products.isActive,
          type: products.type,
          sellingPrice: products.sellingPrice,
          storefront: products.storefront,
        })
        .from(products)
        .where(
          and(
            eq(products.tenantId, tenantId),
            isNull(products.deletedAt),
            inArray(products.id, ids),
          ),
        )
        .for('update');
      const refused: Record<StorefrontRefusal, number> = {
        inactive: 0,
        ingredient: 0,
        no_price: 0,
      };
      const change: string[] = [];
      // Already in the asked state: counted apart, so "changed" is only what this request changed (g70-12).
      let already = 0;
      for (const r of rows) {
        const why = input.show ? storefrontRefusal(r) : null;
        if (why) refused[why] += 1;
        else if (r.storefront === input.show) already += 1;
        else change.push(r.id);
      }
      if (change.length)
        await tx
          .update(products)
          .set({ storefront: input.show, updatedAt: new Date() })
          .where(
            and(eq(products.tenantId, tenantId), inArray(products.id, change)),
          );
      return {
        show: input.show,
        changed: change.length,
        already,
        refused,
        missing: ids.length - rows.length,
      };
    });
  }
}

@Controller('storefront')
export class StorefrontController {
  constructor(private readonly service: StorefrontService) {}

  @Put('products')
  @RequirePermission('catalog.manage')
  batch(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.service.batch(s.tenantId, validate(StorefrontBatch, body));
  }
}

@Module({
  controllers: [StorefrontController],
  providers: [StorefrontService],
})
export class StorefrontModule {}
