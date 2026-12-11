import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ObjectStorage } from '../catalog/storage';
import { OBJECT_STORAGE } from '../catalog/storage';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { accounts, tenants } from '../db/schema';
import { ConnectionsService } from '../assistant/connectors/connections.service';
import { PaymentsClient } from '../payments-client/payments.client';

/** Answer when UMKMall's account is not (or no longer) marked for deletion: a reactivated account keeps its store. */
export const NOT_BEING_DELETED = 'Akun UMKMall tidak sedang dihapus';

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * Children before parents: a table is deleted only once no remaining table references it.
 * Throws on a cycle (no table schema has one; a new one must be designed for the purge).
 */
export function deleteOrder(
  tables: string[],
  edges: { child: string; parent: string }[],
): string[] {
  const remaining = new Set(tables);
  const order: string[] = [];
  while (remaining.size > 0) {
    const leaves = [...remaining].filter(
      (t) =>
        !edges.some(
          (e) => e.parent === t && e.child !== t && remaining.has(e.child),
        ),
    );
    if (leaves.length === 0)
      throw new Error('purge: foreign key cycle among tenant tables');
    for (const t of leaves.sort()) {
      order.push(t);
      remaining.delete(t);
    }
  }
  return order;
}

@Injectable()
export class PurgeService {
  private readonly logger = new Logger(PurgeService.name);

  constructor(
    @InjectDb() private readonly db: Db,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    private readonly payments: PaymentsClient,
    private readonly connections: ConnectionsService,
  ) {}

  /** Erases the store of UMKMall user `userId`. False when the user has no store. */
  async purge(userId: string): Promise<boolean> {
    const [tenant] = await this.db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.userId, userId));
    if (!tenant) return false;
    // Only an account UMKMall is deleting: refuse before anything (images included) is touched.
    await this.assertBeingDeleted(this.db, userId);

    // Images first: a storage failure throws (503 to UMKMall) with every row intact, so a retry finds the
    // tenant again. After the commit there would be no row left to find the files from.
    await this.deleteImages(tenant.id);
    // A6: the assistants' connections are deleted and their grants revoked at Composio (and Google, Meta, Canva)
    // before the rows go; a failure is a 503 with the remaining connections intact, like the images.
    await this.connections.revokeAll(tenant.id);

    await this.db.transaction(async (tx) => {
      // First, so UMKMall's function takes the row lock (FOR SHARE) and holds it to our commit: a
      // reactivation waits for the purge, or the purge sees it and rolls back.
      await this.assertBeingDeleted(tx, userId);
      // The audit log's guard trigger lets a DELETE through only for this tenant, inside this transaction.
      await tx.execute(
        sql`select set_config('pos.purging', ${tenant.id}, true)`,
      );
      const tables = (
        await tx.execute<{ name: string }>(sql`
          select c.relname as name from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid
          where n.nspname = 'pos' and c.relkind = 'r'
            and a.attname = 'tenant_id' and not a.attisdropped`)
      ).map((r) => r.name);
      const edges = await tx.execute<{ child: string; parent: string }>(sql`
        select cc.relname as child, pc.relname as parent from pg_constraint k
        join pg_class cc on cc.oid = k.conrelid
        join pg_class pc on pc.oid = k.confrelid
        where k.contype = 'f' and k.connamespace = 'pos'::regnamespace`);
      for (const table of deleteOrder(tables, [...edges])) {
        await tx.execute(
          sql`delete from ${sql.raw(`pos.${quote(table)}`)} where tenant_id = ${tenant.id}`,
        );
      }
      await tx.delete(tenants).where(eq(tenants.id, tenant.id));
      // The account goes with its store (plan 2026-12-11-009), so UMKMall can then delete its users row.
      await tx.delete(accounts).where(eq(accounts.id, userId));
      // UMK-1991: the store's rows in payment-api go LAST, once every pos delete has succeeded and just
      // before the commit, still under the "being deleted" lock. So a pos delete that fails never leaves a
      // living store without its payments. A failure here (unreachable, or 409 payments_in_flight) rolls
      // every pos delete back: UMKMall gets 503 and its retry finds the store again. The tenant id is our
      // own row's. This is the one payment-api call made inside a transaction: a purge is rare and must
      // not commit unless payment-api agreed.
      if (this.payments.enabled) await this.payments.purge(tenant.id);
    });
    // The job may have recorded a payment for this store between that call and the commit. Idempotent;
    // a failure here is only logged: the pos store is gone, and UMKMall's next purge call answers false.
    if (this.payments.enabled)
      await this.payments
        .purge(tenant.id)
        .catch((error: unknown) =>
          this.logger.warn(
            `purge: second payment-api purge failed for tenant ${tenant.id}: ${(error as Error).name}`,
          ),
        );
    this.logger.log(`purged tenant ${tenant.id}`);
    return true;
  }

  private async assertBeingDeleted(db: Pick<Db, 'execute'>, userId: string) {
    // public.users has deny-all RLS and pos_app no grant on it: only UMKMall's SECURITY DEFINER function
    // can answer (UMKMall migration 0198, #1839; local stub: ops/local-public-users.sql).
    const [row] = await db.execute<{ erasable: boolean }>(
      sql`select public.pos_account_erasable(${userId}::uuid) as erasable`,
    );
    if (!row?.erasable)
      throw new ConflictException({ message: NOT_BEING_DELETED });
  }

  private async deleteImages(tenantId: string) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.storage.deletePrefix(`tenants/${tenantId}/`);
      } catch (error) {
        this.logger.warn(
          `purge: image delete failed for tenant ${tenantId} (attempt ${attempt}): ${(error as Error).name}`,
        );
        if (attempt === 3) throw error;
        await sleep(200 * attempt);
      }
    }
  }
}
