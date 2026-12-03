/* eslint-disable @typescript-eslint/no-unsafe-call -- supertest answers `any` bodies; the specs read them as JSON */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

// UMKMall V3 wave A (plan 2026-12-03-001): goal outcome, alerts, promo candidates, business profile.
let phoneSeq = 0;
const uniquePhone = () => `0813777${String(++phoneSeq).padStart(5, '0')}`;
type Alert = {
  kind: string;
  severity: string;
  count: number;
  items: Record<string, unknown>[];
};

describe('insights for UMKMall V3 (wave A)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const http = () => request(app.getHttpServer());
  const OWNER_PIN = '246810';
  let today = '';
  const day = (offset: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  beforeAll(async () => {
    app = await createApp();
    const [r] =
      await admin`select (now() at time zone 'Asia/Jakarta')::date::text as today`;
    today = r.today as string;
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  const get = (auth: string, path: string) =>
    http().get(path).set('Authorization', auth);
  const post = (auth: string, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  async function shop() {
    const s = await createStore();
    const category = async (name: string) =>
      (await post(s.auth, '/catalog/categories', { name }).expect(201)).body
        .id as string;
    const umum = await category('Umum');
    const product = async (
      name: string,
      price: number,
      cost: number,
      qty = 100,
      extra: object = {},
    ) => {
      const p = await post(s.auth, '/catalog/products', {
        categoryId: umum,
        name,
        costPrice: cost,
        sellingPrice: price,
        ...extra,
      }).expect(201);
      if (qty > 0)
        await post(s.auth, '/stock/opening', {
          productId: p.body.id,
          qty,
        }).expect(201);
      return p.body.id as string;
    };
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    await http()
      .put('/void-pin')
      .set('Authorization', s.freshAuth)
      .send({ pin: OWNER_PIN })
      .expect(200);
    const member = async (name: string) =>
      (
        await post(s.auth, '/members', {
          name,
          code: `M${randomUUID().slice(0, 6)}`,
          phone: uniquePhone(),
        }).expect(201)
      ).body.id as string;
    const sell = async (body: object) =>
      (await post(s.auth, '/sales', { paid: 1_000_000, ...body }).expect(201))
        .body as {
        id: string;
        receivableId?: string;
      };
    const backdate = (saleId: string, days: number) => admin`
      update pos.sales set created_at = created_at - ${`${days} days`}::interval,
                           paid_at = paid_at - ${`${days} days`}::interval
       where id = ${saleId}`;
    const voidSale = (saleId: string) =>
      post(s.auth, `/sales/${saleId}/void`, {
        reasonCode: 'wrong_item_or_qty',
        approverId: s.userId,
        pin: OWNER_PIN,
      }).expect(201);
    return { ...s, category, umum, product, member, sell, backdate, voidSale };
  }

  const outcome = (auth: string, q: Record<string, string>) =>
    get(auth, `/insights/goal-outcome?${new URLSearchParams(q).toString()}`);
  const weekWindows = () => ({
    beforeFrom: day(-13),
    beforeTo: day(-7),
    afterFrom: day(-6),
    afterTo: day(0),
  });

  describe('goal outcome (V3-01)', () => {
    it('compares completed sales before and after, leaves voids out, and counts new and returning customers', async () => {
      const s = await shop();
      const kopi = await s.product('Kopi', 10_000, 6_000);
      const roti = await s.product('Roti', 20_000, 12_000);
      const sari = await s.member('Bu Sari');
      const budi = await s.member('Pak Budi');
      const old = await s.sell({
        lines: [{ productId: kopi, qty: 2 }],
        memberId: sari,
      });
      await s.backdate(old.id, 10);
      await s.sell({ lines: [{ productId: kopi, qty: 1 }], memberId: sari });
      await s.sell({ lines: [{ productId: roti, qty: 1 }], memberId: budi });
      await s.sell({ lines: [{ productId: kopi, qty: 3 }] });
      const voided = await s.sell({ lines: [{ productId: kopi, qty: 5 }] });
      await s.voidSale(voided.id);

      const r = (await outcome(s.auth, weekWindows()).expect(200)).body;
      expect(r.before).toMatchObject({
        days: 7,
        orders: 1,
        revenue: 20_000,
        itemsSold: 2,
        customers: 1,
        newCustomers: 1,
      });
      expect(r.after).toMatchObject({
        days: 7,
        orders: 3,
        revenue: 60_000,
        averageOrder: 20_000,
        itemsSold: 5,
        customers: 2,
        newCustomers: 1,
        returningCustomers: 1,
        ordersWithoutCustomer: 1,
        perDay: { orders: 0.4, revenue: 8571, itemsSold: 0.7 },
      });
      // 3/7 against 1/7 per day, computed before rounding.
      expect(r.change.ordersPerDay).toBe(200);
      expect(r.change.revenuePerDay).toBe(200);
      expect(r.unknowns.join(' ')).toMatch(/di luar POS/);
      expect(r.unknowns.join(' ')).toMatch(/belum selesai/);
      expect(r.unknowns.join(' ')).toMatch(/1 dari 3 pesanan/);
    });

    it('narrows to products, a category or a campaign voucher', async () => {
      const s = await shop();
      const minuman = await s.category('Minuman');
      const kopi = await s.product('Kopi', 10_000, 6_000);
      const teh = await s.product('Teh', 8_000, 3_000, 100, {
        categoryId: minuman,
      });
      await post(s.auth, '/vouchers', {
        name: 'Promo IG',
        code: 'igdes',
        type: 'flat',
        nominal: 1_000,
        kuota: 10,
        startDate: day(-30),
        expired: day(30),
      }).expect(201);
      await s.sell({
        lines: [
          { productId: kopi, qty: 1 },
          { productId: teh, qty: 2 },
        ],
      });
      await s.sell({
        lines: [{ productId: kopi, qty: 1 }],
        voucherCode: 'IGDES',
      });
      const before = await s.sell({ lines: [{ productId: teh, qty: 1 }] });
      await s.backdate(before.id, 9);

      const byProduct = (
        await outcome(s.auth, { ...weekWindows(), productIds: teh }).expect(200)
      ).body;
      expect(byProduct.after).toMatchObject({
        orders: 1,
        revenue: 16_000,
        itemsSold: 2,
      });
      expect(byProduct.before).toMatchObject({
        orders: 1,
        revenue: 8_000,
        itemsSold: 1,
      });
      expect(byProduct.change.revenuePerDay).toBe(100);

      const byCategory = (
        await outcome(s.auth, { ...weekWindows(), categoryId: minuman }).expect(
          200,
        )
      ).body;
      expect(byCategory.after).toMatchObject({ orders: 1, revenue: 16_000 });

      const byVoucher = (
        await outcome(s.auth, {
          ...weekWindows(),
          voucherCode: 'igdes',
        }).expect(200)
      ).body;
      expect(byVoucher.after).toMatchObject({ orders: 1, revenue: 9_000 });
      expect(byVoucher.before.orders).toBe(0);
      expect(byVoucher.change.ordersPerDay).toBeNull();
    });

    it('refuses bad windows and scopes with 422', async () => {
      const s = await shop();
      const w = weekWindows();
      await outcome(s.auth, { ...w, beforeTo: w.afterFrom }).expect(422);
      await outcome(s.auth, { ...w, afterTo: '2026-02-30' }).expect(422);
      await outcome(s.auth, { ...w, beforeFrom: '' }).expect(422);
      await outcome(s.auth, { ...w, productIds: 'not-a-uuid' }).expect(422);
      await outcome(s.auth, {
        ...w,
        productIds: randomUUID(),
        categoryId: randomUUID(),
      }).expect(422);
    });

    it("never counts another store's sales, even with its product ids", async () => {
      const a = await shop();
      const b = await shop();
      const kopi = await a.product('Kopi', 10_000, 6_000);
      await a.sell({ lines: [{ productId: kopi, qty: 1 }] });
      const mine = (await outcome(b.auth, weekWindows()).expect(200)).body;
      expect(mine.after.orders).toBe(0);
      const theirs = (
        await outcome(b.auth, { ...weekWindows(), productIds: kopi }).expect(
          200,
        )
      ).body;
      expect(theirs.after).toMatchObject({ orders: 0, revenue: 0 });
    });
  });

  describe('alerts (V3-02)', () => {
    it('lists each kind only when it holds, with no customer name', async () => {
      const s = await shop();
      const empty = (await get(s.auth, '/insights/alerts').expect(200)).body;
      expect(empty).toMatchObject({ date: today, total: 0, alerts: [] });

      const gula = await s.product('Gula', 500, 300, 200);
      await s.product('Garam', 2_000, 1_000, 2);
      await s.product('Minyak', 20_000, 15_000, 0);
      const kasbon = (
        await post(s.auth, '/payment-methods', {
          name: 'Kasbon',
          kind: 'credit',
        }).expect(201)
      ).body.id as string;
      const k = await s.sell({
        lines: [{ productId: gula, qty: 4 }],
        paymentMethodId: kasbon,
        memberId: await s.member('Bu Rahasia'),
        paid: 0,
      });
      await admin`update pos.receivables set due_date = ${day(-3)}::date where id = ${k.receivableId!}`;
      await admin`update pos.shifts set opened_at = opened_at - interval '2 days' where tenant_id = ${s.tenantId}`;
      await http()
        .put('/summaries/daily-target')
        .set('Authorization', s.auth)
        .send({ target: 1_000_000 })
        .expect(200);

      const r = (await get(s.auth, '/insights/alerts').expect(200)).body as {
        total: number;
        alerts: Alert[];
      };
      const kinds = Object.fromEntries(r.alerts.map((a) => [a.kind, a]));
      expect(Object.keys(kinds).sort()).toEqual(
        [
          'daily_target',
          'kasbon_overdue',
          'shift_left_open',
          'stock_low',
          'stock_out',
        ].sort(),
      );
      expect(kinds.stock_out).toMatchObject({ severity: 'high', count: 1 });
      expect(kinds.stock_out.items[0]).toMatchObject({
        name: 'Minyak',
        onHand: 0,
      });
      expect(kinds.stock_low.items[0]).toMatchObject({
        name: 'Garam',
        onHand: 2,
      });
      expect(kinds.kasbon_overdue.items[0]).toMatchObject({
        rest: 2_000,
        daysLate: 3,
        dueDate: day(-3),
      });
      expect(kinds.shift_left_open.count).toBe(1);
      expect(kinds.daily_target).toMatchObject({ severity: 'info', count: 1 });
      expect(kinds.daily_target.items[0]).toMatchObject({
        target: 1_000_000,
        today: 2_000,
        percent: 0,
      });
      expect(r.total).toBe(4);
      expect(JSON.stringify(r)).not.toMatch(/Rahasia|0813777/);
    });

    it("needs reports.view and answers only the caller's store", async () => {
      const a = await shop();
      const b = await shop();
      await a.product('Habis', 1_000, 500, 0);
      const cashier = await createCashier(app, a, ['sales.create']);
      await get(cashier.auth, '/insights/alerts').expect(403);
      const theirs = (await get(b.auth, '/insights/alerts').expect(200)).body;
      expect(theirs.alerts).toEqual([]);
    });
  });

  describe('promo candidates (V3-03)', () => {
    it('ranks by margin, sales and stock; leaves out losses, empty stock, ingredients and other stores', async () => {
      const s = await shop();
      const kopi = await s.product('Kopi Susu', 15_000, 5_000);
      await s.product('Teh', 5_000, 4_000);
      await s.product('Rugi', 5_000, 6_000);
      await s.product('Kosong', 10_000, 2_000, 0);
      await s.product('Tepung', 10_000, 2_000, 50, { type: 'ingredient' });
      await s.sell({ lines: [{ productId: kopi, qty: 3 }] });

      const r = (
        await get(s.auth, '/insights/promo-candidates?limit=5').expect(200)
      ).body;
      const names = r.rows.map((x: { name: string }) => x.name);
      expect(names).toEqual(['Kopi Susu', 'Teh']);
      expect(r.rows[0]).toMatchObject({
        marginPercent: 66.7,
        soldLast30Days: 3,
        trend: 'up',
        hasPhoto: false,
      });
      expect(r.rows[0].reasons.join(' ')).toMatch(/Belum ada foto/);
      await get(s.auth, '/insights/promo-candidates?limit=99').expect(422);

      const other = await shop();
      const theirs = (
        await get(other.auth, '/insights/promo-candidates').expect(200)
      ).body;
      expect(theirs.rows).toEqual([]);
    });
  });

  describe('business profile (V3-04)', () => {
    it('answers best sellers, price range, busy hours, a revenue band and the first sale', async () => {
      const s = await shop();
      const kopi = await s.product('Kopi', 10_000, 6_000);
      await s.product('Roti', 30_000, 12_000);
      await s.sell({ lines: [{ productId: kopi, qty: 2 }] });
      const r = (await get(s.auth, '/insights/business-profile').expect(200))
        .body;
      expect(r.bestSellers90Days).toEqual([
        expect.objectContaining({ name: 'Kopi', qty: 2, sales: 20_000 }),
      ]);
      expect(r.priceRange).toEqual({
        lowest: 10_000,
        median: 10_000,
        highest: 30_000,
        products: 2,
      });
      expect(r.busiestHours30Days).toHaveLength(1);
      expect(r.revenueLast30Days).toEqual({
        band: 'under_10m',
        label: 'di bawah Rp10 juta',
      });
      expect(r.salesDaysLast30Days).toBe(1);
      expect(r.firstSaleDate).toBe(today);

      const empty = (
        await get((await shop()).auth, '/insights/business-profile').expect(200)
      ).body;
      expect(empty).toMatchObject({
        bestSellers90Days: [],
        priceRange: null,
        firstSaleDate: null,
      });
    });
  });

  describe('vouchers (V3-07)', () => {
    const vouchersOf = (auth: string, q: Record<string, string>) =>
      get(auth, `/insights/vouchers?${new URLSearchParams(q).toString()}`);

    it('counts uses, discount and revenue of completed sales; a void gives its use back; other stores see nothing', async () => {
      const s = await shop();
      const kopi = await s.product('Kopi', 20_000, 8_000);
      const voucher = (code: string, extra: object = {}) =>
        post(s.auth, '/vouchers', {
          name: code,
          code,
          type: 'percentage',
          nominal: 10,
          kuota: 100,
          startDate: day(-30),
          expired: day(30),
          ...extra,
        }).expect(201);
      await voucher('GAJIAN10');
      await voucher('HEMAT5', { type: 'flat', nominal: 5_000 });
      await voucher('SEPI');
      await s.sell({
        lines: [{ productId: kopi, qty: 2 }],
        voucherCode: 'GAJIAN10',
      });
      await s.sell({
        lines: [{ productId: kopi, qty: 1 }],
        voucherCode: 'GAJIAN10',
      });
      const voided = await s.sell({
        lines: [{ productId: kopi, qty: 1 }],
        voucherCode: 'HEMAT5',
      });
      await s.voidSale(voided.id);
      const old = await s.sell({
        lines: [{ productId: kopi, qty: 1 }],
        voucherCode: 'HEMAT5',
      });
      await s.backdate(old.id, 20);

      const r = (
        await vouchersOf(s.auth, { from: day(-6), to: day(0) }).expect(200)
      ).body;
      expect(r.totals).toEqual({
        uses: 2,
        discountGiven: 6_000,
        revenue: 54_000,
      });
      expect(r.vouchers.map((v: { code: string }) => v.code)).toEqual([
        'GAJIAN10',
        'HEMAT5',
        'SEPI',
      ]);
      expect(r.vouchers[0]).toMatchObject({
        uses: 2,
        discountGiven: 6_000,
        revenue: 54_000,
        averageOrder: 27_000,
        kuotaLeft: 98,
      });
      // The void gave its use back: 100 - the backdated sale.
      expect(r.vouchers[1]).toMatchObject({ uses: 0, kuotaLeft: 99 });
      expect(r.unknowns.length).toBeGreaterThan(0);

      const one = (
        await vouchersOf(s.auth, {
          from: day(-30),
          to: day(0),
          code: 'hemat5',
        }).expect(200)
      ).body;
      expect(one.vouchers).toHaveLength(1);
      expect(one.vouchers[0]).toMatchObject({
        code: 'HEMAT5',
        uses: 1,
        discountGiven: 5_000,
      });

      await vouchersOf(s.auth, { from: day(0), to: day(-1) }).expect(422);
      const other = await createStore();
      const b = (
        await vouchersOf(other.auth, { from: day(-30), to: day(0) }).expect(200)
      ).body;
      expect(b.vouchers).toEqual([]);
      expect(b.totals.uses).toBe(0);
    });
  });
});
