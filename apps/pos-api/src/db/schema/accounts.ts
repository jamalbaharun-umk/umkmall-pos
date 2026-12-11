import { sql } from 'drizzle-orm';
import { check, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, pos } from './_base';
import { umkmallUsers } from '../external';

/**
 * The POS's own account of a store owner (plan 2026-12-11-009). `id` is the owner's actor id and `tenants.user_id`.
 * A Clerk sign-in names `clerk_user_id`; a store made through UMKMall names `umkmall_user_id`, which is also its
 * `id`, so ids made before Clerk never change. No `tenant_id`: an account sits above the store, like `tenants`.
 */
export const accounts = pos
  .table(
    'accounts',
    {
      id: id(),
      clerkUserId: text('clerk_user_id').unique(),
      umkmallUserId: uuid('umkmall_user_id')
        .unique()
        .references(() => umkmallUsers.id, { onDelete: 'restrict' }),
      createdAt: createdAt(),
    },
    (t) => [
      check(
        'accounts_clerk_user_id_ck',
        sql`${t.clerkUserId} is null or ${t.clerkUserId} ~ '^[A-Za-z0-9_]{1,64}$'`,
      ),
    ],
  )
  .enableRLS();
