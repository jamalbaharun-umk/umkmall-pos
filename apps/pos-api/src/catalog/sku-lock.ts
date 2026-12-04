import { sql } from 'drizzle-orm';
import type { Db } from '../db/db.module';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * A generated SKU is numbered from how many products the store has. Two creates in one store (two admins, an import, a
 * variant group) counted the same number and one failed with "SKU sudah dipakai" (persona retest pr252-02). The count
 * and the insert run under this per-store lock, held until the transaction ends, so the next create counts the row
 * this one wrote. A typed SKU takes no lock.
 */
export async function lockSkuNumbering(tx: Tx, tenantId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('pos.product_sku'), hashtext(${tenantId}))`,
  );
}
