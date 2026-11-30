import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { stockBatches } from '../db/schema';
import type { Tx } from '../stock/stock.service';

/**
 * Ids of the given products that have ever had a stock batch. UMK-2162: an ingredient without one is "stok belum
 * diisi": it is not drawn on a sale, and a recipe cannot turn "Potong bahan saat terjual" on while it has one.
 */
export async function everStocked(
  db: Db | Tx,
  tenantId: string,
  ids: string[],
): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db
    .selectDistinct({ productId: stockBatches.productId })
    .from(stockBatches)
    .where(
      and(
        eq(stockBatches.tenantId, tenantId),
        inArray(stockBatches.productId, ids),
      ),
    );
  return new Set(rows.map((r) => r.productId));
}
