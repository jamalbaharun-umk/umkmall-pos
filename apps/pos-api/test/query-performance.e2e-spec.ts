import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import type { Db } from '../src/db/db.module';
import { DB } from '../src/db/db.module';
import { createApp } from './support/fixtures';
import { ADMIN_DATABASE_URL } from './support/env';

// perf/README.md: what the load test of a seeded 10 000-product, 150 000-sale store depends on. A green suite on a
// tiny database cannot show a slow plan, so these guard the settings and indexes the measured plans need.
describe('query performance guards', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it("runs the app's queries with JIT off", async () => {
    const db = app.get<Db>(DB);
    const [row] = [
      ...(await db.execute<{ jit: string }>(
        sql`select current_setting('jit') as jit`,
      )),
    ];
    expect(row.jit).toBe('off');
  });

  it('has the indexes the reports, the shift list and the kasbon screens are planned on', async () => {
    const rows = await admin<{ indexname: string; indexdef: string }[]>`
      select indexname, indexdef from pg_indexes where schemaname = 'pos'
        and indexname in ('sale_lines_tenant_sale_idx', 'sale_lines_tenant_product_idx',
                          'sales_tenant_shift_idx', 'sales_tenant_member_idx')
      order by indexname`;
    expect(
      rows.map((r) => [r.indexname, r.indexdef.replace(/^.* USING /, '')]),
    ).toEqual([
      ['sale_lines_tenant_product_idx', 'btree (tenant_id, product_id)'],
      ['sale_lines_tenant_sale_idx', 'btree (tenant_id, sale_id)'],
      [
        'sales_tenant_member_idx',
        'btree (tenant_id, member_id) WHERE (member_id IS NOT NULL)',
      ],
      ['sales_tenant_shift_idx', 'btree (tenant_id, shift_id)'],
    ]);
  });
});
