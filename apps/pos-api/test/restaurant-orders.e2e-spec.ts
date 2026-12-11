import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

const jakartaToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(
    new Date(),
  );

/**
 * UMK-2385 RM3, RM5 and the Mode restoran switches (designs 74, 76): order type per sale, one ojol price per product,
 * ojol orders paid through the app ("Aplikasi ojol", never drawer cash), the daily queue number A-001 and the table
 * label. Es Kopi Susu Rp18.000, ojol Rp22.000.
 */
describe('restaurant order types and queue numbers (UMK-2385)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  const post = (auth: string, url: string, body: object = {}) =>
    http().post(url).set('Authorization', auth).send(body);
  const put = (auth: string, url: string, body: object) =>
    http().put(url).set('Authorization', auth).send(body);
  const patch = (auth: string, url: string, body: object) =>
    http().patch(url).set('Authorization', auth).send(body);
  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);
  const sell = (auth: string, body: object) =>
    http()
      .post('/sales')
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  /** A store with an open shift and Es Kopi Susu (ojol price set); restaurant mode on unless `on` is false. */
  async function shop(on = true) {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Minuman',
    }).expect(201);
    const kopi = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Es Kopi Susu',
      sellingPrice: 18_000,
      ojolPrice: 22_000,
      costPrice: 8000,
      type: 'non_stock',
    }).expect(201);
    expect(kopi.body.ojolPrice).toBe(22_000);
    const roti = await post(s.auth, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Roti bakar',
      sellingPrice: 15_000,
      costPrice: 5000,
      type: 'non_stock',
    }).expect(201);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    if (on)
      await put(s.auth, '/restaurant/settings', { enabled: true }).expect(200);
    return { ...s, kopi: kopi.body.id as string, roti: roti.body.id as string };
  }

  describe('Mode restoran settings', () => {
    it('starts off; only the owner changes it; the till reads it', async () => {
      const s = await createStore();
      const off = await get(s.auth, '/restaurant/settings').expect(200);
      expect(off.body).toMatchObject({
        enabled: false,
        defaultOrderType: 'dine_in',
        offeredOrderTypes: [],
      });
      const c = await createCashier(app, s, ['sales.create', 'catalog.manage']);
      await get(c.auth, '/restaurant/settings').expect(200);
      await put(c.auth, '/restaurant/settings', { enabled: true }).expect(403);

      const on = await put(s.auth, '/restaurant/settings', {
        enabled: true,
      }).expect(200);
      expect(on.body.offeredOrderTypes).toEqual([
        'dine_in',
        'takeaway',
        'ojol',
      ]);
      // Turning the starting type off moves the start to the first type still on.
      const noDineIn = await put(s.auth, '/restaurant/settings', {
        dineIn: false,
      }).expect(200);
      expect(noDineIn.body).toMatchObject({
        defaultOrderType: 'takeaway',
        offeredOrderTypes: ['takeaway', 'ojol'],
      });
      await put(s.auth, '/restaurant/settings', {
        takeaway: false,
        ojol: false,
      }).expect(422);
      await put(s.auth, '/restaurant/settings', {
        defaultOrderType: 'dine_in',
      }).expect(422);
      await put(s.auth, '/restaurant/settings', {}).expect(422);
      await put(s.auth, '/restaurant/settings', { tables: true }).expect(422);

      // Order types off hides them at the till; the other switches stay as they were.
      const hidden = await put(s.auth, '/restaurant/settings', {
        orderTypes: false,
      }).expect(200);
      expect(hidden.body).toMatchObject({
        enabled: true,
        dineIn: false,
        offeredOrderTypes: [],
      });

      // Another store's settings are its own.
      const b = await createStore();
      const theirs = await get(b.auth, '/restaurant/settings').expect(200);
      expect(theirs.body.enabled).toBe(false);
    });
  });

  describe('order type and queue number', () => {
    it('takes the starting type, numbers the day from A-001 and prints the table', async () => {
      const s = await shop();
      const first = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
        tableLabel: '  Meja 5 ',
      }).expect(201);
      expect(first.body).toMatchObject({
        orderType: 'dine_in',
        tableLabel: 'Meja 5',
        queueLabel: 'A-001',
        total: 18_000,
      });
      const second = await sell(s.auth, {
        lines: [{ productId: s.roti, qty: 2 }],
        paid: 30_000,
        orderType: 'takeaway',
      }).expect(201);
      expect(second.body).toMatchObject({
        orderType: 'takeaway',
        tableLabel: null,
        queueLabel: 'A-002',
      });
      const receipt = await get(
        s.auth,
        `/sales/${first.body.id}/receipt`,
      ).expect(200);
      expect(receipt.body).toMatchObject({
        orderType: 'dine_in',
        tableLabel: 'Meja 5',
        queueLabel: 'A-001',
        ojolApp: null,
      });

      // Another store counts its own day.
      const b = await shop();
      const theirs = await sell(b.auth, {
        lines: [{ productId: b.kopi, qty: 1 }],
        paid: 18_000,
      }).expect(201);
      expect(theirs.body.queueLabel).toBe('A-001');

      // A new store day starts again at A-001.
      await admin`update pos.restaurant_settings set queue_day = ${jakartaToday()}::date - 1
        where tenant_id = ${s.tenantId}`;
      const next = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
      }).expect(201);
      expect(next.body.queueLabel).toBe('A-001');
      const [row] = await admin<{ queue_day: string }[]>`
        select queue_day::text from pos.sales where id = ${next.body.id}`;
      expect(row.queue_day).toBe(jakartaToday());
    });

    it('gives no type and no number while the mode or the switch is off', async () => {
      const s = await shop(false);
      const sale = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
      }).expect(201);
      expect(sale.body).toMatchObject({ orderType: null, queueLabel: null });
      // A type the till sent is kept (a sale rung up offline before the owner turned the mode off).
      const sent = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
        orderType: 'takeaway',
      }).expect(201);
      expect(sent.body).toMatchObject({
        orderType: 'takeaway',
        queueLabel: null,
      });

      await put(s.auth, '/restaurant/settings', {
        enabled: true,
        queueNumbers: false,
      }).expect(200);
      const noQueue = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
      }).expect(201);
      expect(noQueue.body).toMatchObject({
        orderType: 'dine_in',
        queueLabel: null,
      });
    });

    it('refuses an ojol app on another type and a table label past 20 characters', async () => {
      const s = await shop();
      const r = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
        orderType: 'takeaway',
        ojolApp: 'gofood',
      }).expect(422);
      expect(r.body.errors.ojolApp).toBe(
        'Aplikasi ojol hanya untuk pesanan ojol',
      );
      await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
        tableLabel: 'x'.repeat(21),
      }).expect(422);
      await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
        orderType: 'delivery',
      }).expect(422);
    });
  });

  describe('ojol orders', () => {
    it('prices with the ojol price and is paid through the app, outside the drawer', async () => {
      const s = await shop();
      const quote = await post(s.auth, '/sales/quote', {
        lines: [
          { productId: s.kopi, qty: 1 },
          { productId: s.roti, qty: 1 },
        ],
        orderType: 'ojol',
      }).expect(200);
      // Roti has no ojol price: its normal price. No cash rounding.
      expect(quote.body).toMatchObject({
        subtotal: 37_000,
        total: 37_000,
        rounding: 0,
        paymentMethod: null,
      });

      const missingApp = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 22_000,
        orderType: 'ojol',
      }).expect(422);
      expect(missingApp.body.errors.ojolApp).toBe('Pilih aplikasi ojol');

      const methods = await get(s.auth, '/payment-methods').expect(200);
      const cash = (methods.body.data as { id: string; kind: string }[]).find(
        (m) => m.kind === 'cash',
      )!;
      const picked = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 22_000,
        orderType: 'ojol',
        ojolApp: 'gofood',
        paymentMethodId: cash.id,
      }).expect(422);
      expect(picked.body.errors.paymentMethodId).toBeDefined();

      const ojol = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 0,
        orderType: 'ojol',
        ojolApp: 'gofood',
        ojolRef: 'F-123',
      }).expect(201);
      expect(ojol.body).toMatchObject({
        orderType: 'ojol',
        ojolApp: 'gofood',
        ojolRef: 'F-123',
        paymentMethod: 'Aplikasi ojol',
        total: 22_000,
        paid: 22_000,
        change: 0,
        rounding: 0,
        queueLabel: 'A-001',
      });
      await sell(s.auth, {
        lines: [{ productId: s.roti, qty: 1 }],
        paid: 15_000,
      }).expect(201);

      // "Dibayar lewat aplikasi ojol" has its own line at closing; the drawer holds the cash sale only.
      const shift = await get(s.auth, '/shifts/current').expect(200);
      expect(shift.body.shift).toMatchObject({
        platformSales: 22_000,
        cashSales: 15_000,
        expectedCash: 15_000,
      });

      // The method is the store's own: never listed, never picked for another sale, never pays a kasbon.
      const after = await get(s.auth, '/payment-methods').expect(200);
      expect(
        (after.body.data as { name: string }[]).map((m) => m.name),
      ).not.toContain('Aplikasi ojol');
      const [platform] = await admin<{ id: string }[]>`
        select id from pos.payment_methods where tenant_id = ${s.tenantId} and is_platform`;
      const misuse = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 18_000,
        paymentMethodId: platform.id,
      }).expect(422);
      expect(misuse.body.errors.paymentMethodId).toBe(
        'Metode ini hanya untuk pesanan ojol',
      );
      await get(s.auth, `/payment-methods/${platform.id}`).expect(404);

      // A second ojol order uses the same method.
      await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 0,
        orderType: 'ojol',
        ojolApp: 'grabfood',
      }).expect(201);
      const [{ n }] = await admin<{ n: number }[]>`
        select count(*)::int as n from pos.payment_methods where tenant_id = ${s.tenantId} and is_platform`;
      expect(n).toBe(1);

      // The report splits ojol by app; revenue is without tax.
      const day = jakartaToday();
      const report = await get(
        s.auth,
        `/restaurant/order-types/report?from=${day}&to=${day}`,
      ).expect(200);
      const by = Object.fromEntries(
        (
          report.body.rows as { kind: string; sales: number; revenue: number }[]
        ).map((r) => [r.kind, r]),
      );
      expect(by.gofood).toMatchObject({ sales: 1, revenue: 22_000 });
      expect(by.grabfood).toMatchObject({ sales: 1, revenue: 22_000 });
      expect(by.dine_in).toMatchObject({ sales: 1, revenue: 15_000 });
      expect(by.shopeefood).toMatchObject({ sales: 0, revenue: 0 });
      expect(report.body.totals).toMatchObject({ sales: 3, revenue: 59_000 });

      // A cashier without reports.view does not read it.
      const c = await createCashier(app, s, ['sales.create']);
      await get(
        c.auth,
        `/restaurant/order-types/report?from=${day}&to=${day}`,
      ).expect(403);
    });

    it('voids an ojol order without drawer cash and drops it from the report', async () => {
      const s = await shop();
      const ojol = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 0,
        orderType: 'ojol',
        ojolApp: 'gofood',
      }).expect(201);
      await http()
        .put('/void-pin')
        .set('Authorization', s.freshAuth)
        .send({ pin: '135790' })
        .expect(200);
      const voided = await http()
        .post(`/sales/${ojol.body.id}/void`)
        .set('Authorization', s.auth)
        .set('Idempotency-Key', randomUUID())
        .send({
          reasonCode: 'customer_cancelled',
          approverId: s.userId,
          pin: '135790',
        })
        .expect(201);
      expect(voided.body.cashReturned).toBe(0);
      const shift = await get(s.auth, '/shifts/current').expect(200);
      expect(shift.body.shift).toMatchObject({ cashSales: 0, expectedCash: 0 });
      const day = jakartaToday();
      const report = await get(
        s.auth,
        `/restaurant/order-types/report?from=${day}&to=${day}`,
      ).expect(200);
      expect(report.body.totals).toMatchObject({ sales: 0, revenue: 0 });
    });

    it('keeps an ojol order a till sent with the mode off, at the ojol price', async () => {
      const s = await shop(false);
      const sale = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 0,
        orderType: 'ojol',
        ojolApp: 'shopeefood',
      }).expect(201);
      expect(sale.body).toMatchObject({
        orderType: 'ojol',
        ojolApp: 'shopeefood',
        paymentMethod: 'Aplikasi ojol',
        total: 22_000,
        queueLabel: null,
      });
    });

    it('asks the owner to rename a method that already carries the name', async () => {
      const s = await shop();
      await post(s.auth, '/payment-methods', {
        name: 'Aplikasi ojol',
        kind: 'wallet',
      }).expect(201);
      const r = await sell(s.auth, {
        lines: [{ productId: s.kopi, qty: 1 }],
        paid: 0,
        orderType: 'ojol',
        ojolApp: 'shopeefood',
      }).expect(409);
      expect(r.body.message).toContain('Aplikasi ojol');
    });

    it('keeps the ojol price per product: positive, cleared by null', async () => {
      const s = await shop();
      await patch(s.auth, `/catalog/products/${s.roti}`, {
        ojolPrice: 0,
      }).expect(422);
      const set = await patch(s.auth, `/catalog/products/${s.roti}`, {
        ojolPrice: 17_000,
      }).expect(200);
      expect(set.body.ojolPrice).toBe(17_000);
      const cleared = await patch(s.auth, `/catalog/products/${s.kopi}`, {
        ojolPrice: null,
      }).expect(200);
      expect(cleared.body.ojolPrice).toBeNull();
      const quote = await post(s.auth, '/sales/quote', {
        lines: [
          { productId: s.kopi, qty: 1 },
          { productId: s.roti, qty: 1 },
        ],
        orderType: 'ojol',
      }).expect(200);
      expect(quote.body.subtotal).toBe(18_000 + 17_000);
    });
  });
});
