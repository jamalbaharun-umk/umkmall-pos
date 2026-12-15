import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { CatalogOnlineService } from '../src/catalog-online/catalog-online.service';
import {
  MAX_PENDING_ORDERS,
  ORDERS_PER_ADDRESS_HOUR,
  STORE_ORDERS_HOUR,
} from '../src/catalog-online/rules';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Auth = { auth: string };
type Store = Awaited<ReturnType<typeof createStore>>;

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b50000000049454e44ae426082',
  'hex',
);
type Page = {
  state: string;
  store: { delivery: boolean };
  products: { name: string; out: boolean }[];
};

/** G2b "Katalog online" (plan 2026-12-15-006, design 88): the public page, a WhatsApp order, the till's accept. */
describe('catalog online (G2b)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    // As behind one proxy: the buyer's address is the X-Forwarded-For entry.
    (app as NestExpressApplication).set('trust proxy', 1);
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  const post = (a: Auth, path: string, body: object = {}) =>
    http()
      .post(path)
      .set('Authorization', a.auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);
  const put = (a: Auth, path: string, body: object) =>
    http().put(path).set('Authorization', a.auth).send(body);
  const get = (a: Auth, path: string) =>
    http().get(path).set('Authorization', a.auth);

  /** A store with a profile, two products shown on the page (one in stock, one sold out) and one hidden. */
  async function shop(name = `Toko Sari ${randomUUID().slice(0, 6)}`) {
    const s = await createStore();
    await admin`insert into pos.store_profiles (tenant_id, name, business_type, address)
                values (${s.tenantId}, ${name}, 'retail', 'Jl. Mawar 1')`;
    const cat = await post(s, '/catalog/categories', {
      name: 'Sembako',
    }).expect(201);
    const product = async (n: string, storefront: boolean) =>
      (
        await post(s, '/catalog/products', {
          categoryId: cat.body.id,
          name: n,
          costPrice: 10_000,
          sellingPrice: 12_000,
          storefront,
        }).expect(201)
      ).body.id as string;
    const gula = await product('Gula 1 kg', true);
    const minyak = await product('Minyak 1 L', true);
    const rokok = await product('Rokok', false);
    for (const id of [gula, rokok])
      await post(s, '/stock/opening', {
        productId: id,
        qty: 50,
        unitCost: 10_000,
      }).expect(201);
    return { ...s, gula, minyak, rokok };
  }

  async function open(s: Store) {
    const r = await put(s, '/catalog-online/settings', {
      enabled: true,
      waPhone: '0812-3456-7890',
      delivery: true,
      showOutOfStock: true,
    }).expect(200);
    return r.body as { slug: string; waPhone: string; readyProducts: number };
  }

  const order = (slug: string, body: object, ip = '203.0.113.7') =>
    http()
      .post(`/public/catalog/${slug}/orders`)
      .set('X-Forwarded-For', ip)
      .send(body);

  it('is closed until the owner turns it on with a WhatsApp number, and shows only ready products', async () => {
    const s = await shop('Toko Sari Makmur Jaya');
    expect(
      (await get(s, '/catalog-online/settings').expect(200)).body,
    ).toMatchObject({
      enabled: false,
      slug: null,
      readyProducts: 2,
    });
    const refused = await put(s, '/catalog-online/settings', {
      enabled: true,
      waPhone: null,
      delivery: true,
      showOutOfStock: true,
    }).expect(422);
    expect(refused.body.errors.waPhone).toMatch(/WhatsApp/);

    const saved = await open(s);
    expect(saved.slug).toMatch(/^sari-makmur-jaya/);
    expect(saved.waPhone).toBe('6281234567890');

    const page = (await http().get(`/public/catalog/${saved.slug}`).expect(200))
      .body as Page;

    expect(page.state).toBe('open');
    expect(page.store).toMatchObject({
      name: 'Toko Sari Makmur Jaya',
      waPhone: '6281234567890',
    });
    expect(page.products.map((p) => [p.name, p.out])).toEqual([
      ['Gula 1 kg', false],
      ['Minyak 1 L', true],
    ]);
    // Never cost or stock counts.
    expect(JSON.stringify(page)).not.toMatch(/cost|onHand|on_hand|qty/i);

    // "Tampilkan tanda Habis" off hides sold-out products.
    await put(s, '/catalog-online/settings', {
      enabled: true,
      waPhone: '081234567890',
      delivery: false,
      showOutOfStock: false,
    }).expect(200);
    const hidden = (
      await http().get(`/public/catalog/${saved.slug}`).expect(200)
    ).body as Page;
    expect(hidden.products.map((p) => p.name)).toEqual(['Gula 1 kg']);
    expect(hidden.store.delivery).toBe(false);

    // Off again: the page says closed, an order is refused.
    await put(s, '/catalog-online/settings', {
      enabled: false,
      waPhone: '081234567890',
      delivery: true,
      showOutOfStock: true,
    }).expect(200);
    // A closed page names nothing of the store (review of PR 333).
    expect(
      (await http().get(`/public/catalog/${saved.slug}`).expect(200)).body,
    ).toEqual({ state: 'closed' });
    await order(saved.slug, {
      name: 'Bu Ani',
      delivery: false,
      lines: [{ productId: s.gula, qty: 1 }],
    }).expect(404);
    await http().get('/public/catalog/tidak-ada-toko').expect(404);
    await http().get('/public/catalog/..%2F').expect(404);
  });

  it('prices an order on the server, refuses hidden or sold-out products, and caps orders per address', async () => {
    const s = await shop();
    const { slug } = await open(s);
    const sold = await order(slug, {
      name: 'Bu Ani',
      delivery: true,
      note: 'Rumah pagar hijau',
      lines: [
        { productId: s.gula, qty: 2 },
        { productId: s.gula, qty: 1 },
      ],
    }).expect(201);
    expect(sold.body).toMatchObject({
      waPhone: '6281234567890',
      total: 36_000,
      lines: [{ name: 'Gula 1 kg', qty: 3, price: 12_000, total: 36_000 }],
    });
    expect(sold.body.code).toMatch(/^[A-Z2-9]{4}$/);

    const out = await order(slug, {
      name: 'Bu Ani',
      delivery: false,
      lines: [{ productId: s.minyak, qty: 1 }],
    }).expect(409);
    expect(out.body).toMatchObject({
      code: 'product_unavailable',
      productIds: [s.minyak],
    });
    await order(slug, {
      name: 'Bu Ani',
      delivery: false,
      lines: [{ productId: s.rokok, qty: 1 }],
    }).expect(409);
    // A price from the buyer is not accepted at all.
    await order(slug, {
      name: 'Bu Ani',
      delivery: false,
      lines: [{ productId: s.gula, qty: 1, price: 1 }],
    }).expect(422);
    await order(slug, {
      name: ' ',
      delivery: false,
      lines: [{ productId: s.gula, qty: 1 }],
    }).expect(422);

    for (let i = 1; i < ORDERS_PER_ADDRESS_HOUR; i += 1)
      await order(slug, {
        name: 'Pak Budi',
        delivery: false,
        lines: [{ productId: s.gula, qty: 1 }],
      }).expect(201);
    const capped = await order(slug, {
      name: 'Pak Budi',
      delivery: false,
      lines: [{ productId: s.gula, qty: 1 }],
    }).expect(409);
    expect(capped.body.code).toBe('too_many_orders');
    // Another address may still order.
    await order(
      slug,
      {
        name: 'Bu Cici',
        delivery: false,
        lines: [{ productId: s.gula, qty: 1 }],
      },
      '198.51.100.9',
    ).expect(201);
  });

  it('lets the till accept an order into a held cart once, and reject one with a reason', async () => {
    const s = await shop();
    const { slug } = await open(s);
    const a = (
      await order(slug, {
        name: 'Bu Ani',
        delivery: true,
        lines: [{ productId: s.gula, qty: 2 }],
      }).expect(201)
    ).body;
    const b = (
      await order(slug, {
        name: 'Pak Budi',
        delivery: false,
        lines: [{ productId: s.gula, qty: 1 }],
      }).expect(201)
    ).body;

    const cashier = await createCashier(app, s, ['sales.create']);
    expect(
      (await get(cashier, '/catalog-orders/count').expect(200)).body,
    ).toEqual({ pending: 2 });
    const list = (await get(cashier, '/catalog-orders').expect(200)).body as {
      total: number;
      rows: { id: string; code: string }[];
    };
    expect(list.total).toBe(2);
    expect(list.rows.map((r) => r.code)).toEqual([a.code, b.code]);
    expect(list.rows[0]).toMatchObject({
      buyerName: 'Bu Ani',
      delivery: true,
      waitedMinutes: null,
      lines: [{ name: 'Gula 1 kg', qty: 2, price: 12_000, priceNow: 12_000 }],
    });
    const [first, second] = list.rows as { id: string }[];

    // Waiting past 30 minutes shows how long (design 88, K8).
    await admin`update pos.catalog_orders set created_at = now() - interval '45 minutes' where id = ${first.id}`;
    expect(
      (await get(cashier, '/catalog-orders').expect(200)).body.rows[0]
        .waitedMinutes,
    ).toBe(45);

    const accepted = await post(
      cashier,
      `/catalog-orders/${first.id}/accept`,
    ).expect(200);
    const again = await post(
      cashier,
      `/catalog-orders/${first.id}/accept`,
    ).expect(200);
    expect(again.body.holdId).toBe(accepted.body.holdId);
    const holds = (await get(cashier, '/holds').expect(200)).body;
    const held = JSON.stringify(holds);
    expect(held).toContain(accepted.body.holdId);
    const [hold] = await admin<
      { note: string }[]
    >`select cart->>'note' as note from pos.cart_holds where id = ${accepted.body.holdId}`;
    expect(hold.note).toBe(`Pesanan katalog ${a.code}: Bu Ani, diantar`);

    await post(cashier, `/catalog-orders/${second.id}/reject`, {
      reason: 'other',
    }).expect(422);
    await post(cashier, `/catalog-orders/${second.id}/reject`, {
      reason: 'no_chat',
    }).expect(200);
    await post(cashier, `/catalog-orders/${second.id}/accept`).expect(409);
    expect(
      (await get(cashier, '/catalog-orders/count').expect(200)).body,
    ).toEqual({ pending: 0 });

    const audit = await admin<{ event: string }[]>`
      select event from pos.audit_log where tenant_id = ${s.tenantId} and event like 'catalog_%' order by occurred_at`;
    expect(audit.map((r) => r.event)).toEqual([
      'catalog_settings_change',
      'catalog_order_accept',
      'catalog_order_reject',
    ]);

    // An order past its 24 hours is gone.
    const c = (
      await order(slug, {
        name: 'Bu Cici',
        delivery: false,
        lines: [{ productId: s.gula, qty: 1 }],
      }).expect(201)
    ).body;
    await admin`update pos.catalog_orders set expires_at = now() - interval '1 minute' where tenant_id = ${s.tenantId} and code = ${c.code}`;
    expect((await get(cashier, '/catalog-orders').expect(200)).body.total).toBe(
      0,
    );
    expect(
      (
        await admin`select 1 from pos.catalog_orders where tenant_id = ${s.tenantId} and code = ${c.code}`
      ).length,
    ).toBe(0);
  });

  it('leaves a product deleted since the order out of the held cart, and refuses an order with none left', async () => {
    const s = await shop();
    const { slug } = await open(s);
    await post(s, '/stock/opening', {
      productId: s.minyak,
      qty: 5,
      unitCost: 10_000,
    }).expect(201);
    const both = (
      await order(slug, {
        name: 'Bu Ani',
        delivery: false,
        lines: [
          { productId: s.gula, qty: 1 },
          { productId: s.minyak, qty: 2 },
        ],
      }).expect(201)
    ).body as { code: string };
    const only = (
      await order(slug, {
        name: 'Pak Budi',
        delivery: false,
        lines: [{ productId: s.minyak, qty: 1 }],
      }).expect(201)
    ).body as { code: string };
    await admin`update pos.products set deleted_at = now() where id = ${s.minyak}`;
    const list = (await get(s, '/catalog-orders').expect(200)).body as {
      rows: {
        id: string;
        code: string;
        lines: { priceNow: number | null }[];
      }[];
    };
    const a = list.rows.find((r) => r.code === both.code)!;
    const b = list.rows.find((r) => r.code === only.code)!;
    expect(a.lines.map((l) => l.priceNow)).toEqual([12_000, null]);
    const held = await post(s, `/catalog-orders/${a.id}/accept`).expect(200);
    const [hold] = await admin<{ lines: { productId: string }[] }[]>`
      select cart->'lines' as lines from pos.cart_holds where id = ${held.body.holdId}`;
    expect(hold.lines.map((l) => l.productId)).toEqual([s.gula]);
    const gone = await post(s, `/catalog-orders/${b.id}/accept`).expect(409);
    expect(gone.body.code).toBe('order_products_gone');
  });

  /** Orders written straight to the table: `count` pending ones from other addresses, `ago` minutes old. */
  async function seedOrders(s: Store, count: number, ago = 1) {
    await admin`
      insert into pos.catalog_orders
        (tenant_id, code, buyer_name, delivery, note, lines, item_count, total, address_hash, created_at, expires_at)
      select ${s.tenantId}, 'S' || lpad(i::text, 3, '0'), 'Seed', false, '', '[]'::jsonb, 1, 1000,
             md5(i::text), now() - make_interval(mins => ${ago}), now() + interval '23 hours'
        from generate_series(1, ${count}) i`;
  }

  it('counts the caps under one lock, so buyers at once cannot pass them together', async () => {
    const s = await shop();
    const { slug } = await open(s);
    const answers = await Promise.all(
      Array.from({ length: ORDERS_PER_ADDRESS_HOUR + 5 }, () =>
        order(slug, {
          name: 'Pak Budi',
          delivery: false,
          lines: [{ productId: s.gula, qty: 1 }],
        }),
      ),
    );
    expect(answers.filter((r) => r.status === 201)).toHaveLength(
      ORDERS_PER_ADDRESS_HOUR,
    );
    expect(
      answers
        .filter((r) => r.status !== 201)
        .every((r) => r.status === 409 && r.body.code === 'too_many_orders'),
    ).toBe(true);
  });

  it('caps a store an hour and pending at once, and the till can reject every pending order', async () => {
    const line = {
      name: 'Bu Ani',
      delivery: false,
      lines: [{ productId: '', qty: 1 }],
    };
    // An hour's worth from many addresses: the next buyer is told the store is busy.
    const busy = await shop();
    const a = await open(busy);
    await seedOrders(busy, STORE_ORDERS_HOUR);
    const hour = await order(a.slug, {
      ...line,
      lines: [{ productId: busy.gula, qty: 1 }],
    }).expect(409);
    expect(hour.body.code).toBe('store_busy');

    // Full of pending orders from more than an hour ago: busy too, until the till rejects them all.
    const full = await shop();
    const b = await open(full);
    await seedOrders(full, MAX_PENDING_ORDERS, 90);
    const pending = await order(b.slug, {
      ...line,
      lines: [{ productId: full.gula, qty: 1 }],
    }).expect(409);
    expect(pending.body.code).toBe('store_busy');

    await post(full, '/catalog-orders/reject-all', {
      reason: 'other',
    }).expect(422);
    const cashier = await createCashier(app, full, ['sales.create']);
    const reader = await createCashier(app, full, ['reports.view']);
    await post(reader, '/catalog-orders/reject-all', {
      reason: 'no_chat',
    }).expect(403);
    // Another store's orders are untouched.
    const before = await admin<{ n: number }[]>`
      select count(*)::int as n from pos.catalog_orders where tenant_id = ${busy.tenantId} and status = 'pending'`;
    const all = await post(cashier, '/catalog-orders/reject-all', {
      reason: 'no_chat',
    }).expect(200);
    expect(all.body).toEqual({ rejected: MAX_PENDING_ORDERS });
    const after = await admin<{ n: number }[]>`
      select count(*)::int as n from pos.catalog_orders where tenant_id = ${busy.tenantId} and status = 'pending'`;
    expect(after[0].n).toBe(before[0].n);
    const [audit] = await admin<{ details: { count: number } }[]>`
      select details from pos.audit_log where tenant_id = ${full.tenantId} and event = 'catalog_order_reject'`;
    expect(audit.details.count).toBe(MAX_PENDING_ORDERS);
    expect(
      (await get(cashier, '/catalog-orders/count').expect(200)).body.pending,
    ).toBe(0);
    await order(b.slug, {
      ...line,
      lines: [{ productId: full.gula, qty: 1 }],
    }).expect(201);
    // Nothing left: a second press rejects none and writes no audit row.
    await post(cashier, '/catalog-orders/reject-all', {
      reason: 'no_chat',
    }).expect(200);
  });

  it("deletes every store's expired orders in the job, and serves photos with a closed policy", async () => {
    const s = await shop();
    const t = await shop();
    const { slug } = await open(s);
    for (const x of [s, t])
      await admin`
        insert into pos.catalog_orders
          (tenant_id, code, buyer_name, delivery, note, lines, item_count, total, address_hash, created_at, expires_at)
        values (${x.tenantId}, 'OLD1', 'Lama', false, '', '[]'::jsonb, 1, 1000, 'x',
                now() - interval '25 hours', now() - interval '1 hour')`;
    await seedOrders(s, 1);
    expect(await app.get(CatalogOnlineService).sweep()).toBeGreaterThanOrEqual(
      2,
    );
    const left = await admin<{ code: string }[]>`
      select code from pos.catalog_orders where tenant_id in (${s.tenantId}, ${t.tenantId})`;
    expect(left.map((r) => r.code)).toEqual(['S001']);

    await http()
      .post(`/catalog/products/${s.gula}/images`)
      .set('Authorization', s.auth)
      .attach('file', PNG, { filename: 'g.png', contentType: 'image/png' })
      .expect(201);
    const img = await http()
      .get(`/public/catalog/${slug}/products/${s.gula}/image`)
      .expect(200);
    expect(img.headers['content-security-policy']).toBe(
      "default-src 'none'; sandbox",
    );
    expect(img.headers['x-content-type-options']).toBe('nosniff');
  });

  it('keeps the settings owner-only, the orders behind sales.create, and every id inside its store', async () => {
    const s = await shop();
    const { slug } = await open(s);
    const o = (
      await order(slug, {
        name: 'Bu Ani',
        delivery: false,
        lines: [{ productId: s.gula, qty: 1 }],
      }).expect(201)
    ).body;
    const [{ id }] = await admin<
      { id: string }[]
    >`select id from pos.catalog_orders where tenant_id = ${s.tenantId} and code = ${o.code}`;

    const cashier = await createCashier(app, s, ['sales.create']);
    await get(cashier, '/catalog-online/settings').expect(403);
    await put(cashier, '/catalog-online/settings', {
      enabled: false,
      waPhone: null,
      delivery: true,
      showOutOfStock: true,
    }).expect(403);
    const reader = await createCashier(app, s, ['reports.view']);
    await get(reader, '/catalog-orders').expect(403);
    await post(reader, `/catalog-orders/${id}/accept`).expect(403);

    const other = await shop();
    expect((await get(other, '/catalog-orders').expect(200)).body.total).toBe(
      0,
    );
    await post(other, `/catalog-orders/${id}/accept`).expect(404);
    await post(other, `/catalog-orders/${id}/reject`, {
      reason: 'no_chat',
    }).expect(404);
    // Another store's page cannot sell this store's product.
    const theirs = await open(other);
    await order(theirs.slug, {
      name: 'Bu Ani',
      delivery: false,
      lines: [{ productId: s.gula, qty: 1 }],
    }).expect(409);
    await http()
      .get(`/public/catalog/${theirs.slug}/products/${s.gula}/image`)
      .expect(404);
  });
});
