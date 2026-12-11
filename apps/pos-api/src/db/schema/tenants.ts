import { createdAt, id, pos } from './_base';
import { uuid } from 'drizzle-orm/pg-core';
import { accounts } from './accounts';

// One owner account = one store (UMK-1924; accounts are the POS's own since plan 2026-12-11-009). RESTRICT, not
// CASCADE: erasure is an explicit purge (U8) and a forgotten purge fails loudly.
export const tenants = pos
  .table('tenants', {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  })
  .enableRLS();
