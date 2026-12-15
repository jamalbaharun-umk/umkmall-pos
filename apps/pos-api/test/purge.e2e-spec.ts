import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { ADMIN_DATABASE_URL } from './support/env';
import { createCashier } from './support/staff';
import { COMPOSIO_ENV, FakeComposio } from './support/fake-composio';

type Store = Awaited<ReturnType<typeof createStore>>;

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b50000000049454e44ae426082',
  'hex',
);
const jakartaDay = (days = 0) =>
  new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

// Tables without tenant_id, on purpose. Anything else in `pos` must carry tenant_id, or the purge's runtime
// discovery (src/purge/purge.service.ts) would miss it and leave a store's rows behind after erasure.
// `accounts` sits above the store (plan 2026-12-11-009): no tenant_id, kept by the purge.
const GLOBAL_TABLES = ['accounts', 'tenants', '__drizzle_migrations'];

describe('store purge on UMKMall account erasure (U8)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });
  const http = () => request(app.getHttpServer());
  const KEY = process.env.POS_SERVICE_KEY!;

  // A6: the store's Composio connections are deleted (and their grants revoked) at Composio by the purge.
  const composio = new FakeComposio();
  const savedEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const k of COMPOSIO_ENV) savedEnv[k] = process.env[k];
    Object.assign(process.env, {
      COMPOSIO_API_KEY: 'composio-test-key',
      COMPOSIO_BASE_URL: await composio.start(),
      COMPOSIO_AUTH_CONFIGS: 'gmail:ac_gmail',
    });
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
    await composio.stop();
    for (const k of COMPOSIO_ENV)
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
  });

  const purge = (body: unknown, key: string | null = KEY) => {
    const req = http().post('/internal/tenants/purge');
    if (key !== null) req.set('x-pos-service-key', key);
    return req.send(body as object);
  };

  /**
   * What UMKMall's self-service deletion sets (null = active account). The purge may act only once the 30-day
   * grace window since `delete_date` has passed (UMKMall's archiver cutoff), so the default is 31 days ago.
   */
  const markForDeletion = (
    userId: string,
    flag: 'to_delete' | 'archived' | null = 'to_delete',
    daysAgo = 31,
  ) =>
    admin`update public.users set delete_status_flag = ${flag},
      delete_date = now() - make_interval(days => ${daysAgo}) where id = ${userId}`;

  async function tenantTables(): Promise<string[]> {
    const rows = await admin<{ name: string }[]>`
      select c.relname as name from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid
      where n.nspname = 'pos' and c.relkind = 'r' and a.attname = 'tenant_id' and not a.attisdropped
      order by 1`;
    return rows.map((r) => r.name);
  }

  async function rowCounts(tenantId: string): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const t of await tenantTables()) {
      const [{ n }] = await admin.unsafe<{ n: number }[]>(
        `select count(*)::int as n from pos."${t}" where tenant_id = $1`,
        [tenantId],
      );
      counts[t] = n;
    }
    return counts;
  }

  const imageDir = (tenantId: string) =>
    path.join(process.env.POS_STORAGE_DIR!, 'tenants', tenantId);

  /** One store with data in every tenant table, through the real API. */
  async function seededStore(): Promise<Store> {
    const s = await createStore();
    const post = (url: string, body: object, key?: string) => {
      const r = http().post(url).set('Authorization', s.auth);
      if (key) r.set('Idempotency-Key', key);
      return r.send(body);
    };
    const put = (url: string, body: object) =>
      http().put(url).set('Authorization', s.auth).send(body);

    // UMK-2022: a wrong pairing code (device_pairing_attempts), then a device paired by code (device_pairings).
    const pairing = await http().post('/auth/device/pairing').expect(201);
    const code = pairing.body.code as string;
    await post('/staff/devices/pair', {
      code: code === '000000' ? '000001' : '000000',
      name: 'Tablet',
    }).expect(422);
    await post('/staff/devices/pair', { code, name: 'Tablet' }).expect(201);

    const cat = await post('/catalog/categories', { name: 'Minuman' }).expect(
      201,
    );
    const p = await post('/catalog/products', {
      categoryId: cat.body.id,
      name: 'Kopi Susu',
      costPrice: 1000,
      sellingPrice: 6000,
      barcodes: [`899${Math.floor(Math.random() * 1e9)}`],
      // UMK-1985: product_units, product_price_tiers.
      units: [{ name: 'dus', unitQty: 12, price: 66_000 }],
      priceTiers: [{ minQty: 6, price: 5800 }],
    }).expect(201);
    const productId = p.body.id as string;
    await http()
      .post(`/catalog/products/${productId}/images`)
      .set('Authorization', s.auth)
      .attach('file', PNG, { filename: 'a.png', contentType: 'image/png' })
      .expect(201);
    await post('/stock/opening', { productId, qty: 50 }).expect(201);
    // UMK-2385: option_groups, options, product_option_groups (and sale_line_options from the sale below).
    const sugar = await post('/catalog/option-groups', {
      name: 'Gula',
      minSelect: 0,
      maxSelect: 1,
      options: [{ name: 'Less sugar' }, { name: 'Extra', price: 1000 }],
    }).expect(201);
    await http()
      .put(`/catalog/products/${productId}/option-groups`)
      .set('Authorization', s.auth)
      .send({ groupIds: [sugar.body.id] })
      .expect(200);
    // UMK-2385 RM4: a paket holding the product (bundle_items; sale_line_items from the sale below).
    const paket = await post('/catalog/products', {
      categoryId: cat.body.id,
      name: 'Paket Kopi',
      type: 'bundle',
      sellingPrice: 10_000,
    }).expect(201);
    await put(`/catalog/products/${paket.body.id}/bundle-items`, {
      items: [{ productId }],
    }).expect(200);
    // UMK-2125: an ingredient with a manual cost and a recipe using it: ingredient_costs, recipes, recipe_lines.
    const milk = await post('/catalog/products', {
      categoryId: cat.body.id,
      name: 'Susu segar',
      type: 'ingredient',
      unit: 'ML',
      sellingPrice: 1,
    }).expect(201);
    await put(`/ingredient-costs/${milk.body.id}`, {
      cost: 18_000,
      perQty: 1_000,
    }).expect(200);
    const kopiRecipe = await post('/recipes', {
      productId,
      yieldQty: 1,
      lines: [{ ingredientId: milk.body.id, quantity: 150, wastePercent: 5 }],
    }).expect(201);
    await put('/sales/settings', { taxBps: 1000 }).expect(200);
    // UMK-2134: a finished coach-mark guide (guide_progress).
    await put('/guides/progress/kasir', { status: 'done' }).expect(200);
    await put('/reports/settings', { timezone: 'UTC' }).expect(200);
    await put('/store/profile', {
      name: 'Toko',
      businessType: 'retail',
      address: 'Jl. 1',
    }).expect(200);
    await http()
      .post('/store/profile/logo')
      .set('Authorization', s.auth)
      .attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' })
      .expect(201);
    await http()
      .post('/store/profile/qris')
      .set('Authorization', s.auth)
      .attach('file', PNG, { filename: 'qris.png', contentType: 'image/png' })
      .expect(201);
    expect(
      readdirSync(path.join(imageDir(s.tenantId), 'store')).filter((f) =>
        f.startsWith('qris-'),
      ),
    ).toHaveLength(1); // the purge below must take it with the rest

    // Staff, role, device, PIN session, a failed PIN attempt.
    const cashier = await createCashier(app, s, ['sales.create']);
    await cashier.signIn('000000').expect(401);

    // Supplier + approved purchase order; stock opname approved.
    const sup = await post('/suppliers', {
      name: 'CV Sumber Rejeki',
      phone: '081234567890',
      address: 'Jl. Pasar 1',
    }).expect(201);
    const po = await post('/purchasing/orders', {
      supplierId: sup.body.id,
      paymentMethod: 'Tunai',
      lines: [{ productId, qty: 10, unitCost: 900 }],
    }).expect(201);
    await post(`/purchasing/orders/${po.body.id}/approve`, {}).expect(200);
    const so = await post('/stock-opnames', {
      note: 'Hitung',
      lines: [{ productId, countedQty: 58 }],
    }).expect(201);
    await post(`/stock-opnames/${so.body.id}/approve`, {}).expect(200);
    // A write-off of one damaged unit: stock_write_offs.
    await http()
      .post(`/stock/products/${productId}/write-offs`)
      .set('Authorization', s.auth)
      .set('Idempotency-Key', 'purge-write-off-1')
      .send({ qty: 1, reason: 'damaged' })
      .expect(201);

    // Shift, a cash sale with a voucher, a kasbon sale to a member and a payment on it.
    await post('/shifts/open', { openingCash: 100_000 }).expect(201);
    // UMK-2385: restaurant_settings (the sale below takes a queue number from it).
    await put('/restaurant/settings', { enabled: true }).expect(200);
    const v = await post('/vouchers', {
      name: 'Hemat',
      code: `V${Math.random().toString(36).slice(2, 8)}`,
      type: 'percentage',
      nominal: 10,
      kuota: 10,
      startDate: jakartaDay(-1),
      expired: jakartaDay(1),
    }).expect(201);
    // UMK-2385 RM6: kitchen_stations, kitchen_station_categories, kitchen_ticket_prints.
    await put('/restaurant/settings', { kitchenTickets: true }).expect(200);
    await post('/kitchen/stations', {
      name: 'Bar',
      categoryIds: [cat.body.id],
    }).expect(201);
    const stations = await http()
      .get('/kitchen/stations')
      .set('Authorization', s.auth)
      .expect(200);
    const restoSale = await post(
      '/sales',
      {
        lines: [
          { productId, qty: 1, options: [sugar.body.options[1].id] },
          { productId: paket.body.id, qty: 1 },
        ],
        voucherCode: v.body.code,
        paid: 30_000,
      },
      randomUUID(),
    ).expect(201);
    await post(
      `/sales/${restoSale.body.id}/kitchen-tickets/${stations.body.stations[0].id}/printed`,
      { kind: 'order' },
    ).expect(200);
    const kasbon = await post('/payment-methods', {
      name: 'Kasbon',
      kind: 'credit',
    }).expect(201);
    const member = await post('/members', {
      name: 'Bu Sari',
      code: `M${Math.random().toString(36).slice(2, 8)}`,
      phone: '081234567890',
    }).expect(201);
    // UMK-2163: a product with variants (product_variant_groups, its products and their opening stock).
    await post('/catalog/variant-groups', {
      id: randomUUID(),
      categoryId: cat.body.id,
      name: 'Kaos',
      sizes: ['S', 'M'],
      variants: [
        { size: 'S', sellingPrice: 50_000, stock: 2 },
        { size: 'M', sellingPrice: 50_000 },
      ],
    }).expect(201);
    // UMK-2155: a held cart is a tenant table too.
    await post('/holds', { lines: [{ productId, qty: 1 }] }).expect(201);
    const credit = await post(
      '/sales',
      {
        lines: [{ productId, qty: 1 }],
        memberId: member.body.id,
        paymentMethodId: kasbon.body.id,
        paid: 0,
      },
      randomUUID(),
    ).expect(201);
    await post(
      `/receivables/${credit.body.receivableId}/payments`,
      { amount: 1000 },
      randomUUID(),
    ).expect(201);
    // A cash instalment taken by a collector who cannot open a shift (UMK-1963): store_cash_entries.
    const collector = await createCashier(app, s, ['receivables.manage']);
    await http()
      .post(`/receivables/${credit.body.receivableId}/payments`)
      .set('Authorization', collector.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ amount: 500 })
      .expect(201);
    // That cash received into the open drawer (UMK-1924 U3): store_cash_deposits.
    await post(
      '/store-cash/deposits',
      { collectorId: collector.staffId, amount: 500 },
      randomUUID(),
    ).expect(201);
    // Cash put into the drawer by hand (UMK-1924 U3): manual_cash_entries.
    const manual = await post(
      '/shifts/current/cash-entries',
      { direction: 'in', amount: 1000, reason: 'tambah_modal' },
      randomUUID(),
    ).expect(201);
    // That entry cancelled as typed wrong (UMK-2173): cash_corrections.
    await post(
      `/shifts/cash-entries/${manual.body.id}/cancel`,
      { reasonCode: 'typo' },
      randomUUID(),
    ).expect(201);

    // An expense paid from the drawer (UMK-1984): expenses, and its shift ledger entry.
    const expense = await post(
      '/expenses',
      { amount: 2000, category: 'transport', source: 'drawer' },
      randomUUID(),
    ).expect(201);
    // Its edit history: expense_edits.
    await http()
      .patch(`/expenses/${expense.body.id}`)
      .set('Authorization', s.auth)
      .send({ note: 'ojek' })
      .expect(200);

    // The supplier paid from the drawer and one unit sent back (UMK-1970): purchase_payments, purchase_returns,
    // purchase_return_lines (and a shift ledger entry).
    await post(
      `/purchasing/orders/${po.body.id}/payments`,
      { amount: 1000, source: 'drawer' },
      randomUUID(),
    ).expect(201);
    await post(
      `/purchasing/orders/${po.body.id}/returns`,
      { reason: 'rusak', lines: [{ lineId: po.body.lines[0].id, qty: 1 }] },
      randomUUID(),
    ).expect(201);
    // A second return undone (purchase_return_reversals); then paid in full and one more unit sent back, money due
    // back that the supplier partly hands back into the store cash (purchase_refunds).
    const undone = await post(
      `/purchasing/orders/${po.body.id}/returns`,
      { reason: 'rusak', lines: [{ lineId: po.body.lines[0].id, qty: 1 }] },
      randomUUID(),
    ).expect(201);
    await post(
      `/purchasing/orders/${po.body.id}/returns/${undone.body.id}/reverse`,
      { reason: 'Salah catat' },
    ).expect(200);
    await post(
      `/purchasing/orders/${po.body.id}/payments`,
      { amount: 7100, source: 'outside' },
      randomUUID(),
    ).expect(201);
    await post(
      `/purchasing/orders/${po.body.id}/returns`,
      { reason: 'rusak', lines: [{ lineId: po.body.lines[0].id, qty: 1 }] },
      randomUUID(),
    ).expect(201);
    await post(
      `/purchasing/orders/${po.body.id}/refunds`,
      { amount: 500, destination: 'store_cash' },
      randomUUID(),
    ).expect(201);

    // A void PIN and a voided cash sale (UMK-1962): void_pins, sale_voids, sale_void_returns.
    await http()
      .put('/void-pin')
      .set('Authorization', s.freshAuth)
      .send({ pin: '482913' })
      .expect(200);
    const voided = await post(
      '/sales',
      { lines: [{ productId, qty: 1 }], paid: 10_000 },
      randomUUID(),
    ).expect(201);
    await post(
      `/sales/${voided.body.id}/void`,
      { reasonCode: 'customer_cancelled', approverId: s.userId, pin: '482913' },
      randomUUID(),
    ).expect(201);
    // UMK-1990: a PIN approval of a line discount above 30%, taken by a sale: discount_approvals.
    const approval = await post(
      '/sales/discount-approvals',
      {
        approverId: s.userId,
        pin: '482913',
        productId,
        maxBps: 5000,
        maxAmount: 3000,
      },
      randomUUID(),
    ).expect(201);
    await post(
      '/sales',
      {
        lines: [
          {
            productId,
            qty: 1,
            discountPercent: 40,
            discountApprovalId: approval.body.id,
          },
        ],
        paid: 10_000,
      },
      randomUUID(),
    ).expect(201);
    // UMK-1991: a refusal payment-api gave for that sale (written by the job only with payment-api on).
    await admin`insert into pos.payment_sync_issues (tenant_id, kind, ref_id, attempts, last_error)
      values (${s.tenantId}, 'sale', ${voided.body.id}, 1, 'payment_mismatch')`;
    // UMK-1980: a write UMKMall's agent confirmed (its idempotency record).
    await admin`insert into pos.agent_requests (tenant_id, idempotency_key, tool, request_hash, answer)
      values (${s.tenantId}, ${randomUUID()}, 'create_category', 'h', '{}'::jsonb)`;
    // New Teman AI usage record and the owner's agent revocation.
    await admin`insert into pos.agent_tool_calls (tenant_id, tool, outcome, actor_id, duration_ms)
      values (${s.tenantId}, 'list_categories', 'ok', ${s.userId}, 3)`;
    await admin`insert into pos.agent_access (tenant_id, revoked_before) values (${s.tenantId}, now())`;
    // UMK-2124: a handover to a helper (helper_sessions).
    const [handover] = await admin<{ id: string }[]>`
      insert into pos.helper_sessions (tenant_id, owner_id, expires_at)
      values (${s.tenantId}, ${s.userId}, now() + interval '12 hours') returning id`;
    // ...and a helper's sale under it (sales.helper_session_id references it: the purge orders the deletes).
    await admin`update pos.sales set actor_kind = 'helper', helper_session_id = ${handover.id}
                where id = (select id from pos.sales where tenant_id = ${s.tenantId} order by created_at limit 1)`;
    // Asisten POS (plan 2026-12-11-001): the quota account with its grant row, and a running call's hold.
    await http()
      .get('/assistant/quota')
      .set('Authorization', s.auth)
      .expect(200);
    await admin`insert into pos.ai_credit_holds (tenant_id, actor_kind, actor_id, credits, expires_at)
      values (${s.tenantId}, 'owner', ${s.userId}, 3, now() + interval '10 minutes')`;
    // A4 (plan 2026-12-11-006): a paid credit purchase (ai_credit_purchases).
    await admin`insert into pos.ai_credit_purchases
      (tenant_id, package_code, amount, credits, method, status, actor_kind, actor_id, idempotency_key,
       paid_at, credits_expire_at, credits_left)
      values (${s.tenantId}, 'k100', 10000, 100, 'singapay_qris', 'paid', 'owner', ${s.userId}, ${randomUUID()},
              now(), now() + interval '12 months', 100)`;
    // A3: the owner's "Mencatat" switch, and a draft the assistant prepared.
    await http()
      .put('/assistant/settings')
      .set('Authorization', s.auth)
      .send({ writeEnabled: true })
      .expect(200);
    await admin`insert into pos.assistant_drafts (tenant_id, actor_kind, actor_id, tool, input, view)
      values (${s.tenantId}, 'owner', ${s.userId}, 'add_customer', ${admin.json({ name: 'Bu Ani' })},
              ${admin.json({ title: 'Tambah pelanggan ini?', rows: [] })})`;
    // A5: an automatic message and the "seen" mark of the inbox.
    await admin`insert into pos.assistant_auto_messages (tenant_id, kind, day, status, facts)
      values (${s.tenantId}, 'summary', current_date, 'ready', ${admin.json({ sales: 0 })})`;
    await admin`insert into pos.assistant_auto_seen (tenant_id, actor_kind, actor_id, seen_at)
      values (${s.tenantId}, 'owner', ${s.userId}, now())`;
    // A6: a connection to an outside service and one approved outbound action.
    await admin`insert into pos.assistant_connections (tenant_id, connector, account_ref, status)
      values (${s.tenantId}, 'gmail', ${`ca_${s.tenantId}`}, 'connected')`;
    await admin`insert into pos.assistant_outbound_log (tenant_id, persona, connector, action, target, actor_kind, actor_id)
      values (${s.tenantId}, 'stok', 'gmail', 'Buat draf Gmail', 'a@example.com', 'owner', ${s.userId})`;
    // G2a (plan 2026-12-15-002): Usulan asisten settings, a dismissed card, a message opened, a scheduled price.
    await admin`insert into pos.proposal_settings (tenant_id, price_target_percent) values (${s.tenantId}, 12)`;
    await admin`insert into pos.proposal_dismissals (tenant_id, kind, key, until)
      values (${s.tenantId}, 'restock', 'list', now() + interval '14 days')`;
    await admin`insert into pos.proposal_outreach (tenant_id, kind, member_id, actor_id)
      values (${s.tenantId}, 'kasbon', ${member.body.id}, ${s.userId})`;
    await admin`insert into pos.price_changes (tenant_id, product_id, old_price, new_price, effective_at, created_by)
      values (${s.tenantId}, ${productId}, 10000, 11000, now() + interval '1 day', ${s.userId})`;
    // G3a (plan 2026-12-15-003): Bandingkan tokoku membership and the store's nightly ratios.
    await admin`insert into pos.benchmark_members (tenant_id, province, city, district, joined_by)
      values (${s.tenantId}, 'jawa tengah', 'kota semarang', 'tembalang', ${s.userId})`;
    await admin`insert into pos.benchmark_snapshots (tenant_id, business_type, computed_at, month_to, margin_pct)
      values (${s.tenantId}, 'retail', now(), '2026-11-01', 12)`;
    // G2b (plan 2026-12-15-006): the public page's settings and a buyer's order.
    await admin`insert into pos.catalog_settings (tenant_id, enabled, slug, wa_phone)
      values (${s.tenantId}, true, ${'purge-' + s.tenantId.slice(0, 8)}, '6281234567890')`;
    await admin`insert into pos.catalog_orders (tenant_id, code, buyer_name, delivery, lines, item_count, total, address_hash, expires_at)
      values (${s.tenantId}, 'ABCD', 'Bu Ani', false, '[]'::jsonb, 1, 12000, 'x', now() + interval '1 day')`;
    // Plan 2026-12-13-001: an AI app connected over MCP, its pending code and its refresh token.
    const [grant] = await admin<{ id: string }[]>`
      insert into pos.oauth_grants (tenant_id, actor_id, client_id, client_name, client_host, scopes)
      values (${s.tenantId}, ${s.userId}, 'https://claude.ai/oauth/client.json', 'Claude', 'claude.ai', ${['pos.read']})
      returning id`;
    await admin`insert into pos.oauth_codes (tenant_id, grant_id, code_hash, client_id, redirect_uri, code_challenge, resource, expires_at)
      values (${s.tenantId}, ${grant.id}, ${`code-${s.tenantId}`}, 'https://claude.ai/oauth/client.json', 'https://claude.ai/cb', 'x', 'https://mcp.example/mcp', now())`;
    await admin`insert into pos.oauth_refresh_tokens (tenant_id, grant_id, token_hash, expires_at)
      values (${s.tenantId}, ${grant.id}, ${`refresh-${s.tenantId}`}, now())`;
    // UMK-2132: a production run of the recipe above (production_runs, production_run_lines, a production batch).
    await post('/stock/opening', {
      productId: milk.body.id,
      qty: 1_000,
      unitCost: 18,
    }).expect(201);
    await post(
      '/production-runs',
      { recipeId: kopiRecipe.body.id, batches: 2, actualYield: 2 },
      randomUUID(),
    ).expect(201);
    return s;
  }

  it('guard: every pos table except the global ones carries tenant_id', async () => {
    const rows = await admin<{ name: string; has: boolean }[]>`
      select c.relname as name, exists (
        select 1 from pg_attribute a
        where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped) as has
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'pos' and c.relkind = 'r'`;
    expect(rows.length).toBeGreaterThan(GLOBAL_TABLES.length);
    expect(
      rows
        .filter((r) => !r.has && !GLOBAL_TABLES.includes(r.name))
        .map((r) => r.name),
    ).toEqual([]);
  });

  it('erases every row and image of one store, leaves another untouched, and frees the users row', async () => {
    const a = await seededStore();
    const b = await seededStore();

    const before = await rowCounts(a.tenantId);
    const empty = Object.entries(before)
      .filter(([, n]) => n === 0)
      .map(([t]) => t);
    expect(empty).toEqual([]); // the seed must reach every tenant table, or this test proves nothing
    expect(existsSync(imageDir(a.tenantId))).toBe(true);
    const bBefore = await rowCounts(b.tenantId);

    await markForDeletion(a.userId);
    composio.reset();
    await purge({ userId: a.userId }).expect(200, { purged: true });
    expect(
      composio
        .calls('DELETE', '/api/v3/connected_accounts/')
        .map((r) => r.path),
    ).toEqual([
      `/api/v3/connected_accounts/ca_${a.tenantId}?revoke_on_delete=true`,
    ]);

    const after = await rowCounts(a.tenantId);
    expect(Object.entries(after).filter(([, n]) => n > 0)).toEqual([]);
    const [{ n }] = await admin<{ n: number }[]>`
      select count(*)::int as n from pos.tenants where id = ${a.tenantId}`;
    expect(n).toBe(0);
    expect(existsSync(imageDir(a.tenantId))).toBe(false);

    expect(await rowCounts(b.tenantId)).toEqual(bBefore);
    expect(
      readdirSync(imageDir(b.tenantId), { recursive: true }).length,
    ).toBeGreaterThan(0);
    await http().get('/tenant/me').set('Authorization', b.auth).expect(200);

    // Idempotent: a retry finds nothing.
    await purge({ userId: a.userId }).expect(200, { purged: false });
    // The RESTRICT FK from pos.tenants no longer blocks UMKMall's own delete.
    await admin`delete from public.users where id = ${a.userId}`;
  }, 30_000); // seeds two full stores (PIN hashing included)

  it('answers 503 and keeps every row when the images cannot be deleted; a retry completes it', async () => {
    const s = await createStore();
    const cat = await http()
      .post('/catalog/categories')
      .set('Authorization', s.auth)
      .send({ name: 'Snack' })
      .expect(201);
    const p = await http()
      .post('/catalog/products')
      .set('Authorization', s.auth)
      .send({
        categoryId: cat.body.id,
        name: 'Keripik',
        costPrice: 1,
        sellingPrice: 2,
      })
      .expect(201);
    await http()
      .post(`/catalog/products/${p.body.id}/images`)
      .set('Authorization', s.auth)
      .attach('file', PNG, { filename: 'a.png', contentType: 'image/png' })
      .expect(201);
    const dir = imageDir(s.tenantId);
    const sub = path.join(dir, readdirSync(dir)[0]);
    await markForDeletion(s.userId);
    chmodSync(sub, 0o500); // its files cannot be unlinked
    try {
      await purge({ userId: s.userId }).expect(503);
    } finally {
      chmodSync(sub, 0o700);
    }
    expect((await rowCounts(s.tenantId)).products).toBe(1);
    await http().get('/tenant/me').set('Authorization', s.auth).expect(200);

    await purge({ userId: s.userId }).expect(200, { purged: true });
    expect(existsSync(dir)).toBe(false);
  });

  it('answers 503 and keeps every row while Composio cannot revoke a connection; a retry completes it', async () => {
    const s = await createStore();
    await admin`insert into pos.assistant_connections (tenant_id, connector, account_ref, status)
      values (${s.tenantId}, 'gmail', 'ca_purge_down', 'connected')`;
    await markForDeletion(s.userId);
    composio.reset();
    composio.failStatus = 500;
    await purge({ userId: s.userId }).expect(503);
    const [{ n }] = await admin<{ n: number }[]>`
      select count(*)::int as n from pos.assistant_connections where tenant_id = ${s.tenantId}`;
    expect(n).toBe(1);
    await http().get('/tenant/me').set('Authorization', s.auth).expect(200);

    composio.failStatus = null;
    await purge({ userId: s.userId }).expect(200, { purged: true });
  });

  it.each([
    ['flag null', null, 31],
    ['flag archived', 'archived', 31],
    ['to_delete inside the 30-day grace window', 'to_delete', 29],
  ] as const)(
    'refuses with 409 and touches nothing when the account is not erasable (%s)',
    async (_, flag, daysAgo) => {
      const s = await createStore();
      const cat = await http()
        .post('/catalog/categories')
        .set('Authorization', s.auth)
        .send({ name: 'Snack' })
        .expect(201);
      const p = await http()
        .post('/catalog/products')
        .set('Authorization', s.auth)
        .send({
          categoryId: cat.body.id,
          name: 'Keripik',
          costPrice: 1,
          sellingPrice: 2,
        })
        .expect(201);
      await http()
        .post(`/catalog/products/${p.body.id}/images`)
        .set('Authorization', s.auth)
        .attach('file', PNG, { filename: 'a.png', contentType: 'image/png' })
        .expect(201);
      await markForDeletion(s.userId, flag, daysAgo);

      const res = await purge({ userId: s.userId }).expect(409);
      expect(res.body).toEqual({
        message: 'Akun UMKMall tidak sedang dihapus',
      });
      expect((await rowCounts(s.tenantId)).products).toBe(1);
      expect(readdirSync(imageDir(s.tenantId)).length).toBeGreaterThan(0);
      await http().get('/tenant/me').set('Authorization', s.auth).expect(200);
    },
  );

  it('answers purged:false for a user who never had a store', async () => {
    await purge({ userId: randomUUID() }).expect(200, { purged: false });
  });

  it('refuses a wrong or missing service key with 401 and touches nothing', async () => {
    const s = await createStore();
    const wrong = await purge({ userId: s.userId }, 'x'.repeat(32)).expect(401);
    expect(wrong.body).toEqual({ message: 'Kunci layanan tidak valid' });
    await purge({ userId: s.userId }, null).expect(401);
    await purge({ userId: s.userId }, '').expect(401);
    await http().get('/tenant/me').set('Authorization', s.auth).expect(200);
  });

  it('answers 422 for a bad body', async () => {
    const res = await purge({ userId: 'not-a-uuid' }).expect(422);
    expect(res.body.errors).toHaveProperty('userId');
    await purge({}).expect(422);
  });
});
