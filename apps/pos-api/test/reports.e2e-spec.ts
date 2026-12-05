import './support/comma-csv';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;

describe('reports and dashboard (U5)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  const get = (store: { auth: string }, path: string) =>
    http().get(path).set('Authorization', store.auth);

  async function product(
    store: Store,
    name: string,
    sellingPrice: number,
    costPrice: number,
  ) {
    const cat = await http()
      .post('/catalog/categories')
      .set('Authorization', store.auth)
      .send({ name: `Kat ${randomUUID().slice(0, 8)}` })
      .expect(201);
    const p = await http()
      .post('/catalog/products')
      .set('Authorization', store.auth)
      .send({ categoryId: cat.body.id, name, costPrice, sellingPrice })
      .expect(201);
    await http()
      .post('/stock/opening')
      .set('Authorization', store.auth)
      .send({ productId: p.body.id, qty: 100 })
      .expect(201);
    return p.body.id as string;
  }

  const openShift = (store: Store) =>
    http()
      .post('/shifts/open')
      .set('Authorization', store.auth)
      .send({ openingCash: 100_000 })
      .expect(201);

  const sell = async (store: Store, body: object) =>
    (
      await http()
        .post('/sales')
        .set('Authorization', store.auth)
        .set('Idempotency-Key', randomUUID())
        .send(body)
        .expect(201)
    ).body as { id: string; total: number };

  /**
   * Known sales: (1) 3 × Es Teh Rp5.000/cost 3.000; (2) 2 × Kopi Rp8.000/cost 4.000 with discount Rp1.000;
   * (3) tax 10%: 1 × Es Teh + 1 × Kopi. Revenue 44.300, tax 1.300, cost 24.000 → gross profit 19.000.
   */
  async function knownSalesStore() {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    const kopi = await product(store, 'Kopi Susu', 8000, 4000);
    await openShift(store);
    await sell(store, { lines: [{ productId: teh, qty: 3 }], paid: 15_000 });
    await sell(store, {
      lines: [{ productId: kopi, qty: 2 }],
      discount: 1000,
      paid: 15_000,
    });
    await http()
      .put('/sales/settings')
      .set('Authorization', store.auth)
      .send({ taxBps: 1000 })
      .expect(200);
    await sell(store, {
      lines: [
        { productId: teh, qty: 1 },
        { productId: kopi, qty: 1 },
      ],
      paid: 14_300,
    });
    return { store, teh, kopi };
  }

  const KNOWN = {
    salesCount: 3,
    grossSales: 44_000,
    discount: 1000,
    voucher: 0,
    tax: 1300,
    revenue: 44_300,
    cost: 24_000,
    grossProfit: 19_000,
    // Cash rounding (UMK-1993): every known total is on a Rp100 boundary.
    rounding: 0,
    voidCount: 0,
  };

  const today = (tz = 'Asia/Jakarta') =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

  it('pages the report tables on the server with figures from every row (design 71 rule 5)', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    await openShift(store);
    for (let i = 0; i < 3; i++)
      await sell(store, { lines: [{ productId: teh, qty: 1 }], paid: 5000 });
    const today = new Date().toLocaleDateString('sv-SE', {
      timeZone: 'Asia/Jakarta',
    });
    const range = `from=${today}&to=${today}`;
    const whole = (await get(store, `/reports/sales?${range}`).expect(200))
      .body as { rows: unknown[]; totals: unknown; rowCount?: number };
    const first = (
      await get(store, `/reports/sales?${range}&page=1&perPage=2`).expect(200)
    ).body;
    expect(first.rows).toEqual(whole.rows.slice(0, 2));
    expect(first).toMatchObject({
      rowCount: whole.rows.length,
      page: 1,
      perPage: 2,
      totals: whole.totals,
    });
    expect(first.cashierNames).toHaveLength(1);
    const second = (
      await get(store, `/reports/sales?${range}&page=2&perPage=2`).expect(200)
    ).body;
    expect(second.rows).toEqual(whole.rows.slice(2, 4));
    // Without page the answer stays whole (UMKMall's agent, PDF, CSV).
    expect(whole.rowCount).toBeUndefined();
    await get(store, `/reports/sales?${range}&page=1&perPage=101`).expect(422);
    await get(store, `/reports/products?${range}&page=0`).expect(422);
    const products = (
      await get(store, `/reports/products?${range}&page=1&perPage=1`).expect(
        200,
      )
    ).body;
    expect(products).toMatchObject({ rowCount: 1, page: 1 });
    // "Laporan kasir": the per-cashier panel counts every shift; the pick narrows only the table.
    const shifts = (
      await get(store, `/reports/shifts?${range}&page=1`).expect(200)
    ).body;
    expect(shifts.rowCount).toBe(1);
    expect(shifts.cashierSummary).toHaveLength(1);
    expect(shifts.cashierSummary[0].shifts).toBe(1);
    const picked = (
      await get(
        store,
        `/reports/shifts?${range}&page=1&shiftCashier=${encodeURIComponent(shifts.cashierSummary[0].id)}`,
      ).expect(200)
    ).body;
    expect(picked.rowCount).toBe(1);
    const nobody = (
      await get(
        store,
        `/reports/shifts?${range}&page=1&shiftCashier=name:Tidak%20ada`,
      ).expect(200)
    ).body;
    expect(nobody).toMatchObject({ rowCount: 0, rows: [] });
    expect(nobody.cashierSummary).toHaveLength(1);
    expect(
      (await get(store, `/reports/purchasing?${range}&page=1`).expect(200)).body
        .rowCount,
    ).toBe(0);
    // Another store's report has none of these rows.
    const other = await createStore();
    expect(
      (await get(other, `/reports/sales?${range}&page=1`).expect(200)).body
        .rowCount,
    ).toBe(0);
  });

  it('a page read in SQL is exactly the slice of the whole report, figures and panels included (design 71 rule 5)', async () => {
    const store = await createStore();
    const PIN = '482913';
    await http()
      .put('/void-pin')
      .set('Authorization', store.freshAuth)
      .send({ pin: PIN })
      .expect(200);
    const ids = [
      await product(store, 'Es Teh', 5000, 3000),
      await product(store, 'Kopi Susu', 8000, 4000),
      await product(store, 'Roti', 6000, 2500),
      await product(store, 'Gula', 15000, 12000),
    ];
    const line = (i: number, qty: number) => ({ productId: ids[i], qty });
    // Owner: a closed shift short by Rp1.000 with four sales and a void, then a second open shift.
    await openShift(store);
    const voided = await sell(store, {
      lines: [line(0, 2), line(1, 1)],
      paid: 20_000,
    });
    await sell(store, { lines: [line(2, 3)], paid: 18_000 });
    await sell(store, { lines: [line(3, 1), line(0, 1)], paid: 20_000 });
    await sell(store, { lines: [line(1, 2)], discount: 1000, paid: 15_000 });
    await http()
      .post(`/sales/${voided.id}/void`)
      .set('Authorization', store.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        reasonCode: 'customer_cancelled',
        approverId: store.userId,
        pin: PIN,
      })
      .expect(201);
    const expected = (await get(store, '/shifts/current').expect(200)).body
      .shift.expectedCash as number;
    await http()
      .post('/shifts/current/close')
      .set('Authorization', store.auth)
      .send({
        countedCash: expected - 1000,
        differenceReason: 'miscount',
      })
      .expect(200);
    await openShift(store);
    await sell(store, { lines: [line(2, 1)], paid: 6000 });
    // A cashier's shift with two sales.
    const cashier = await createCashier(app, store, ['sales.create']);
    await http()
      .post('/shifts/open')
      .set('Authorization', cashier.auth)
      .send({ openingCash: 0 })
      .expect(201);
    for (const body of [
      { lines: [line(0, 1)], paid: 5000 },
      { lines: [line(3, 2), line(1, 1)], paid: 40_000 },
    ])
      await http()
        .post('/sales')
        .set('Authorization', cashier.auth)
        .set('Idempotency-Key', randomUUID())
        .send(body)
        .expect(201);
    // An approved purchase of three lines.
    const sup = await http()
      .post('/suppliers')
      .set('Authorization', store.auth)
      .send({ name: 'CV Segar' })
      .expect(201);
    const po = await http()
      .post('/purchasing/orders')
      .set('Authorization', store.auth)
      .send({
        supplierId: sup.body.id,
        lines: [0, 1, 2].map((i) => ({
          productId: ids[i],
          qty: 10 + i,
          unitCost: 1000 * (i + 1),
        })),
      })
      .expect(201);
    await http()
      .post(`/purchasing/orders/${po.body.id}/approve`)
      .set('Authorization', store.auth)
      .expect(200);

    const range = `from=${today()}&to=${today()}`;
    type Report = { rows: Record<string, unknown>[] } & Record<string, unknown>;
    // The answer PR 262 built in memory from the whole report: the reference a page must equal.
    const summaryId = (r: Record<string, unknown>) =>
      typeof r.cashierId === 'string' && r.cashierId
        ? r.cashierId
        : `name:${typeof r.cashier === 'string' && r.cashier ? r.cashier : 'Staf'}`;
    const slice = (
      whole: Report,
      page: number,
      perPage: number,
      shiftCashier?: string,
    ) => {
      const { rows: all, ...rest } = whole;
      const rows = shiftCashier
        ? all.filter((r) => summaryId(r) === shiftCashier)
        : all;
      const names = all.some((r) => 'cashier' in r)
        ? [...new Set(all.map((r) => r.cashier as string))]
        : undefined;
      return {
        ...rest,
        rows: rows.slice((page - 1) * perPage, page * perPage),
        rowCount: rows.length,
        page,
        perPage,
        ...(names ? { cashierNames: names } : {}),
      };
    };
    const check = async (path: string, shiftCashier?: string) => {
      const whole = (await get(store, path).expect(200)).body as Report;
      expect(whole.rows.length).toBeGreaterThan(2);
      const pick = shiftCashier
        ? `&shiftCashier=${encodeURIComponent(shiftCashier)}`
        : '';
      for (const perPage of [2, 100])
        for (
          let page = 1;
          page <= Math.ceil(whole.rows.length / perPage) + 1;
          page++
        ) {
          const got = (
            await get(
              store,
              `${path}&page=${page}&perPage=${perPage}${pick}`,
            ).expect(200)
          ).body as Report;
          const want = slice(whole, page, perPage, shiftCashier);
          const { cashierSummary, ...rest } = got;
          expect(rest).toEqual(want);
          if (path.startsWith('/reports/shifts')) {
            expect(cashierSummary).toHaveLength(2);
            expect(cashierSummary).toEqual(
              expect.arrayContaining([
                expect.objectContaining({
                  shifts: 2,
                  counted: 1,
                  difference: -1000,
                  short: -1000,
                }),
                expect.objectContaining({
                  shifts: 1,
                  counted: 0,
                  difference: 0,
                }),
              ]),
            );
          } else expect(cashierSummary).toBeUndefined();
        }
      return whole;
    };
    const sales = await check(`/reports/sales?${range}`);
    expect(sales.rows.some((r) => r.kind === 'void')).toBe(true);
    await check(`/reports/sales?${range}&cashier=${cashier.staffId}`);
    await check(`/reports/products?${range}`);
    const shifts = await check(`/reports/shifts?${range}`);
    for (const id of new Set(shifts.rows.map(summaryId)))
      await check(`/reports/shifts?${range}`, id);
    await check(`/reports/shifts?${range}`, 'name:Tidak ada');
    await check(`/reports/purchasing?${range}`);
  });

  it('pages the product report in a stable order when products tie on sales and name', async () => {
    const store = await createStore();
    // Twelve products alike, so an order left to the planner is unlikely to be the order of their ids by chance.
    const ids: string[] = [];
    for (let i = 0; i < 12; i++)
      ids.push(await product(store, 'Teh', 5000, 3000));
    await openShift(store);
    await sell(store, {
      lines: ids.map((productId) => ({ productId, qty: 1 })),
      paid: 60_000,
    });
    const range = `from=${today()}&to=${today()}`;
    const pages: string[] = [];
    for (let page = 1; page <= 3; page++) {
      const rows = (
        await get(
          store,
          `/reports/products?${range}&page=${page}&perPage=5`,
        ).expect(200)
      ).body.rows as { productId: string }[];
      pages.push(...rows.map((r) => r.productId));
    }
    expect(pages).toEqual([...ids].sort());
    const whole = (await get(store, `/reports/products?${range}`).expect(200))
      .body.rows as { productId: string }[];
    expect(whole.map((r) => r.productId)).toEqual(pages);
  });

  it('slice check: after a 3 × Rp5.000 sale with cost Rp3.000, revenue Rp15.000 and profit Rp6.000', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    await openShift(store);
    await sell(store, { lines: [{ productId: teh, qty: 3 }], paid: 20_000 });
    const res = await get(store, '/reports/dashboard?period=today').expect(200);
    expect(res.body.current).toMatchObject({
      revenue: 15_000,
      grossProfit: 6000,
      salesCount: 1,
      cost: 9000,
    });
  });

  it('dashboard metrics are exact and keep their names (revenue ≠ profit)', async () => {
    const { store } = await knownSalesStore();
    for (const period of ['today', 'week', 'month', 'year']) {
      const res = await get(
        store,
        `/reports/dashboard?period=${period}`,
      ).expect(200);
      expect(res.body).toMatchObject({
        period,
        timezone: 'Asia/Jakarta',
        to: today(),
      });
      expect(res.body.current).toEqual(KNOWN);
      expect(res.body.previous).toEqual({
        ...KNOWN,
        salesCount: 0,
        grossSales: 0,
        discount: 0,
        voucher: 0,
        tax: 0,
        revenue: 0,
        cost: 0,
        grossProfit: 0,
      });
    }
    expect(KNOWN.revenue).not.toBe(KNOWN.grossProfit);
  });

  it('a sale exactly one period back counts as previous, not current', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    await openShift(store);
    await sell(store, { lines: [{ productId: teh, qty: 1 }], paid: 5000 });
    const old = await sell(store, {
      lines: [{ productId: teh, qty: 2 }],
      paid: 10_000,
    });
    await admin`update pos.sales set created_at = created_at - interval '1 week', paid_at = paid_at - interval '1 week' where id = ${old.id}`;
    const res = await get(store, '/reports/dashboard?period=week').expect(200);
    expect(res.body.current).toMatchObject({
      salesCount: 1,
      revenue: 5000,
      grossProfit: 2000,
    });
    expect(res.body.previous).toMatchObject({
      salesCount: 1,
      revenue: 10_000,
      grossProfit: 4000,
    });
  });

  it('uses the store timezone for day boundaries', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    await openShift(store);
    const s = await sell(store, {
      lines: [{ productId: teh, qty: 1 }],
      paid: 5000,
    });
    // 00:30 WIB on 11 Nov = 17:30 UTC on 10 Nov.
    await admin`update pos.sales set created_at = '2026-11-10T17:30:00Z', paid_at = '2026-11-10T17:30:00Z' where id = ${s.id}`;
    const day = (d: string) =>
      get(store, `/reports/sales?from=${d}&to=${d}`).expect(200);

    expect((await day('2026-11-11')).body.totals.salesCount).toBe(1);
    expect((await day('2026-11-10')).body.totals.salesCount).toBe(0);
    expect((await day('2026-11-11')).body.rows[0].time).toBe(
      '2026-11-11 00:30',
    );

    await http()
      .put('/reports/settings')
      .set('Authorization', store.auth)
      .send({ timezone: 'UTC' })
      .expect(200);
    expect((await get(store, '/reports/settings').expect(200)).body).toEqual({
      timezone: 'UTC',
    });
    expect((await day('2026-11-10')).body.totals.salesCount).toBe(1);
    expect((await day('2026-11-11')).body.totals.salesCount).toBe(0);
  });

  it('sales, product and shift reports on the known sales', async () => {
    const { store } = await knownSalesStore();
    await http()
      .post('/shifts/current/close')
      .set('Authorization', store.auth)
      .send({ countedCash: 144_000 })
      .expect(200);
    const q = `from=${today()}&to=${today()}`;

    const sales = (await get(store, `/reports/sales?${q}`).expect(200)).body;
    // No kasbon here: everything is Lunas (UMK-1964).
    expect(sales.totals).toEqual({
      qty: 7,
      ...KNOWN,
      settledSales: KNOWN.revenue,
      creditSales: 0,
      receivablePaid: 0,
    });
    expect(sales.truncated).toBe(false);
    expect(sales.rows).toHaveLength(4);
    expect(sales.rows[0]).toMatchObject({
      number: 1,
      cashier: 'Pemilik',
      name: 'Es Teh',
      qty: 3,
      unitPrice: 5000,
      lineTotal: 15_000,
      cost: 9000,
      grossProfit: 6000,
    });

    const products = (await get(store, `/reports/products?${q}`).expect(200))
      .body;
    expect(products.rows).toEqual([
      expect.objectContaining({
        name: 'Kopi Susu',
        qty: 3,
        sales: 24_000,
        cost: 12_000,
        grossProfit: 12_000,
      }),
      expect.objectContaining({
        name: 'Es Teh',
        qty: 4,
        sales: 20_000,
        cost: 12_000,
        grossProfit: 8000,
      }),
    ]);
    expect(products.totals).toEqual({
      qty: 7,
      ...KNOWN,
      netSales: 44_000,
      orderDiscount: 1000,
    });

    const shifts = (await get(store, `/reports/shifts?${q}`).expect(200)).body;
    expect(shifts.rows).toHaveLength(1);
    expect(shifts.rows[0]).toMatchObject({
      cashier: 'Pemilik',
      // The per-cashier summary (design 58) groups shifts by who ran them: here the owner's user id.
      cashierId: store.userId,
      openingCash: 100_000,
      expectedCash: 144_300,
      countedCash: 144_000,
      difference: -300,
      ...KNOWN,
    });
    expect(shifts.totals).toEqual({ shifts: 1, ...KNOWN });
  });

  it('a voucher shows in every summary: gross − discount − voucher + tax = revenue (D11)', async () => {
    const { store, kopi } = await knownSalesStore();
    const day = (d: number) =>
      new Date(Date.now() + 7 * 3_600_000 + d * 86_400_000)
        .toISOString()
        .slice(0, 10);
    const v = await http()
      .post('/vouchers')
      .set('Authorization', store.auth)
      .send({
        name: 'Hemat',
        code: `V${randomUUID().slice(0, 6)}`,
        type: 'flat',
        nominal: 950,
        kuota: 5,
        startDate: day(-1),
        expired: day(1),
      })
      .expect(201);
    // 1 × Kopi Rp8.000 − voucher 950 = 7.050, tax 10% = 705, total 7.755. A cash sale: the amount due is
    // rounded up to 7.800 (UMK-1993); the 45 is its own figure, outside revenue and gross profit.
    await sell(store, {
      lines: [{ productId: kopi, qty: 1 }],
      voucherCode: v.body.code,
      paid: 7800,
    });
    const expected = {
      salesCount: 4,
      grossSales: 52_000,
      discount: 1000,
      voucher: 950,
      tax: 2005,
      revenue: 52_055,
      cost: 28_000,
      grossProfit: 22_050,
      rounding: 45,
      voidCount: 0,
    };
    const reconciles = (t: typeof expected) =>
      expect(t.grossSales - t.discount - t.voucher + t.tax).toBe(t.revenue);
    const q = `from=${today()}&to=${today()}`;

    const dash = await get(store, '/reports/dashboard?period=today').expect(
      200,
    );
    expect(dash.body.current).toEqual(expected);
    for (const kind of ['sales', 'products', 'shifts']) {
      const r = await get(store, `/reports/${kind}?${q}`).expect(200);
      expect(r.body.totals).toMatchObject(expected);
      reconciles(r.body.totals);
    }
    const salesCsv = (
      await get(store, `/reports/sales/csv?${q}`).expect(200)
    ).text.split('\r\n');
    expect(salesCsv).toContain('Voucher,,,,,,,950,,,');
    const productsCsv = (
      await get(store, `/reports/products/csv?${q}`).expect(200)
    ).text.split('\r\n');
    expect(productsCsv).toContain('Voucher,,,950,,');
  });

  it('product report: the Total row is the sum of the net rows when lines carry discounts, and still reconciles', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    const kopi = await product(store, 'Kopi Susu', 8000, 4000);
    await openShift(store);
    // Teh 4 x 5.000 = 20.000 less 10% (2.000) = 18.000; Kopi 1 x 8.000 less an order discount of 500.
    await sell(store, {
      lines: [
        { productId: teh, qty: 4, discountPercent: 10 },
        { productId: kopi, qty: 1 },
      ],
      discount: 500,
      paid: 30_000,
    });
    const q = `from=${today()}&to=${today()}`;
    const r = (await get(store, `/reports/products?${q}`).expect(200)).body;
    const net = (r.rows as { sales: number }[]).reduce(
      (a, x) => a + x.sales,
      0,
    );
    expect(net).toBe(18_000 + 8000);
    // grossSales and discount keep the meaning the sales report gives them (the agent tools read them).
    expect(r.totals.grossSales).toBe(28_000);
    expect(r.totals.discount).toBe(2500);
    expect(r.totals.netSales).toBe(net);
    expect(r.totals.orderDiscount).toBe(500);
    expect(
      r.totals.netSales -
        r.totals.orderDiscount -
        r.totals.voucher +
        r.totals.tax,
    ).toBe(r.totals.revenue);
    const csv = (
      await get(store, `/reports/products/csv?${q}`).expect(200)
    ).text.split('\r\n');
    expect(csv).toContain(`Total,,5,${net},16000,`);
    expect(csv).toContain('Diskon pesanan,,,500,,');
    // The sales report keeps the gross figure and the whole discount.
    const sales = (await get(store, `/reports/sales?${q}`).expect(200)).body;
    expect(sales.totals.grossSales).toBe(28_000);
    expect(sales.totals.discount).toBe(2500);
  });

  it('shift and sales reports name the cashier who sold', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    const cashier = await createCashier(app, store, ['sales.create']);
    await http()
      .post('/shifts/open')
      .set('Authorization', cashier.auth)
      .send({ openingCash: 0 })
      .expect(201);
    await http()
      .post('/sales')
      .set('Authorization', cashier.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ productId: teh, qty: 1 }], paid: 5000 })
      .expect(201);
    const res = await get(
      store,
      `/reports/shifts?from=${today()}&to=${today()}`,
    ).expect(200);
    expect(res.body.rows).toEqual([
      expect.objectContaining({
        salesCount: 1,
        revenue: 5000,
        closedAt: null,
        difference: null,
      }),
    ]);
    const staffName = (
      await get(store, `/staff/${cashier.staffId}`).expect(200)
    ).body.name as string;
    expect(res.body.rows[0].cashier).toBe(staffName);
    const sales = (
      await get(store, `/reports/sales?from=${today()}&to=${today()}`).expect(
        200,
      )
    ).body as { rows: { cashier: string }[] };
    expect(sales.rows.map((r) => r.cashier)).toEqual([staffName]);
    const csv = await get(
      store,
      `/reports/sales/csv?from=${today()}&to=${today()}`,
    ).expect(200);
    const lines = csv.text.split('\r\n');
    expect(lines[0]).toBe(
      'No. struk,Waktu,Kasir,SKU,Produk,Qty,Harga,Jumlah,Diskon,Harga beli barang,Untung dari jualan',
    );
    expect(lines[1].split(',')[2]).toBe(staffName);
    expect(lines).toContain('Uang masuk dari jualan,,,,,,,5000,,,');
  });

  it('UMKMall agent sales under the owner id are their own picker entry (V3L-01)', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    await openShift(store);
    await sell(store, { lines: [{ productId: teh, qty: 2 }], paid: 10_000 });
    const byAgent = await sell(store, {
      lines: [{ productId: teh, qty: 1 }],
      paid: 5000,
    });
    // An agent sale goes into the owner's shift under the owner's actor id, only its kind differs.
    await admin`update pos.sales set actor_kind = 'agent' where id = ${byAgent.id}`;
    const q = `from=${today()}&to=${today()}`;
    const all = (await get(store, `/reports/sales?${q}`).expect(200)).body as {
      totals: Record<string, number>;
      cashiers: { id: string; name: string }[];
    };
    expect(all.totals.revenue).toBe(15_000);
    expect(all.cashiers).toEqual([
      { id: `agent:${store.userId}`, name: 'Agent UMKMall' },
      { id: store.userId, name: 'Pemilik' },
    ]);
    const pick = async (id: string) =>
      (await get(store, `/reports/sales?${q}&cashier=${id}`).expect(200))
        .body as { totals: Record<string, number>; rows: unknown[] };
    const owner = await pick(store.userId);
    expect(owner.totals).toMatchObject({ revenue: 10_000, salesCount: 1 });
    const agent = await pick(`agent:${store.userId}`);
    expect(agent.totals).toMatchObject({ revenue: 5000, salesCount: 1 });
    expect(agent.rows).toHaveLength(1);
    await get(store, `/reports/sales?${q}&cashier=agent:bukan`).expect(422);
  });

  it('sales report can be narrowed to one cashier, totals included', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    const cashier = await createCashier(app, store, ['sales.create']);
    await openShift(store);
    await http()
      .post('/shifts/open')
      .set('Authorization', cashier.auth)
      .send({ openingCash: 0 })
      .expect(201);
    await sell(store, { lines: [{ productId: teh, qty: 2 }], paid: 10_000 });
    await http()
      .post('/sales')
      .set('Authorization', cashier.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ productId: teh, qty: 1 }], paid: 5000 })
      .expect(201);
    const q = `from=${today()}&to=${today()}`;
    const all = (await get(store, `/reports/sales?${q}`).expect(200)).body;
    expect(all.totals.revenue).toBe(15_000);
    expect(all.cashiers).toHaveLength(2);
    const mine = (
      await get(store, `/reports/sales?${q}&cashier=${cashier.staffId}`).expect(
        200,
      )
    ).body;
    expect(mine.totals.revenue).toBe(5000);
    expect(mine.totals.salesCount).toBe(1);
    expect(mine.rows).toHaveLength(1);
    // The picker keeps listing everyone while filtered.
    expect(mine.cashiers).toHaveLength(2);
    const csv = await get(
      store,
      `/reports/sales/csv?${q}&cashier=${cashier.staffId}`,
    ).expect(200);
    expect(csv.text).toContain('Uang masuk dari jualan,,,,,,,5000,,,');
    await get(store, `/reports/sales?${q}&cashier=bukan-uuid`).expect(422);

    // V3j-01: the owner voids the cashier's sale. The reversal counts against the sale's cashier, never the owner.
    const PIN = '482913';
    await http()
      .put('/void-pin')
      .set('Authorization', store.freshAuth)
      .send({ pin: PIN })
      .expect(200);
    const theirs = (
      await http()
        .post('/sales')
        .set('Authorization', cashier.auth)
        .set('Idempotency-Key', randomUUID())
        .send({ lines: [{ productId: teh, qty: 1 }], paid: 5000 })
        .expect(201)
    ).body as { id: string };
    await http()
      .post(`/sales/${theirs.id}/void`)
      .set('Authorization', store.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        reasonCode: 'customer_cancelled',
        approverId: store.userId,
        pin: PIN,
      })
      .expect(201);
    const cashierAfter = (
      await get(store, `/reports/sales?${q}&cashier=${cashier.staffId}`).expect(
        200,
      )
    ).body as {
      totals: Record<string, number>;
      rows: { kind: string }[];
    };
    expect(cashierAfter.totals).toMatchObject({
      revenue: 5000,
      salesCount: 1,
      voidCount: 1,
    });
    expect(cashierAfter.rows.filter((r) => r.kind === 'void')).toHaveLength(1);
    const owner = (
      await get(store, `/reports/sales?${q}&cashier=${store.userId}`).expect(
        200,
      )
    ).body as {
      totals: Record<string, number>;
      rows: { kind: string }[];
    };
    expect(owner.totals).toMatchObject({ revenue: 10_000, voidCount: 0 });
    expect(owner.rows.filter((r) => r.kind === 'void')).toHaveLength(0);
  });

  it('purchasing report lists approved purchases only', async () => {
    const store = await createStore();
    const teh = await product(store, 'Es Teh', 5000, 3000);
    const sup = await http()
      .post('/suppliers')
      .set('Authorization', store.auth)
      .send({ name: 'CV Segar' })
      .expect(201);
    const order = (lines: object[]) =>
      http()
        .post('/purchasing/orders')
        .set('Authorization', store.auth)
        .send({ supplierId: sup.body.id, lines })
        .expect(201);
    const a = await order([{ productId: teh, qty: 20, unitCost: 2800 }]);
    await order([{ productId: teh, qty: 5, unitCost: 2800 }]); // draft: excluded
    await http()
      .post(`/purchasing/orders/${a.body.id}/approve`)
      .set('Authorization', store.auth)
      .expect(200);
    const res = await get(
      store,
      `/reports/purchasing?from=${today()}&to=${today()}`,
    ).expect(200);
    expect(res.body.rows).toEqual([
      expect.objectContaining({
        supplier: 'CV Segar',
        name: 'Es Teh',
        qty: 20,
        unitCost: 2800,
        lineTotal: 56_000,
        date: today(),
      }),
    ]);
    expect(res.body.totals).toEqual({ orders: 1, qty: 20, total: 56_000 });

    const csv = await get(
      store,
      `/reports/purchasing/csv?from=${today()}&to=${today()}`,
    ).expect(200);
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.text.split('\r\n')).toEqual([
      'Tanggal,Pemasok,SKU,Produk,Qty,Harga beli,Jumlah',
      expect.stringMatching(
        new RegExp(`^${today()},CV Segar,[^,]+,Es Teh,20,2800,56000$`),
      ),
      'Total,,,,20,,56000',
      '',
    ]);
  });

  it('CSV export: header, rows, totals; formula cells neutralised', async () => {
    const store = await createStore();
    const p = await product(store, '=HYPERLINK("x")', 5000, 3000);
    await openShift(store);
    await sell(store, { lines: [{ productId: p, qty: 2 }], paid: 10_000 });
    const q = `from=${today()}&to=${today()}`;
    const csv = await get(store, `/reports/products/csv?${q}`).expect(200);
    expect(csv.headers['content-disposition']).toContain('laporan-produk.csv');
    const lines = csv.text.split('\r\n');
    expect(lines[0]).toBe(
      'SKU,Produk,Qty,Penjualan,Harga beli barang,Untung dari jualan',
    );
    expect(lines[1]).toMatch(
      /^[^,]+,"'=HYPERLINK\(""x""\)",2,10000,6000,4000$/,
    );
    // The total row leaves gross profit empty: per-line profit is before discount and tax, the 'Untung dari jualan' line is not.
    expect(lines).toContain('Total,,2,10000,6000,');
    expect(lines).toContain('Uang masuk dari jualan,,,10000,,');
    expect(lines).toContain('Untung dari jualan,,,4000,,');
    for (const kind of ['sales', 'shifts']) {
      const r = await get(store, `/reports/${kind}/csv?${q}`).expect(200);
      expect(r.text.split('\r\n').length).toBeGreaterThan(2);
    }
  });

  /** pos-api's toast line: the field's own message, or a generic one when several fields are wrong. */
  const message = (errors: Record<string, string>) =>
    Object.keys(errors).length === 1
      ? Object.values(errors)[0]
      : 'Periksa kembali isian Anda';

  const RANGE_ENDPOINTS = [
    'sales',
    'products',
    'shifts',
    'purchasing',
    'sales/csv',
    'products/csv',
    'shifts/csv',
    'purchasing/csv',
  ];
  const RANGE_REFUSALS: [string, Record<string, string>][] = [
    [
      '',
      { from: 'Tanggal mulai wajib diisi', to: 'Tanggal akhir wajib diisi' },
    ],
    ['from=2026-11-01', { to: 'Tanggal akhir wajib diisi' }],
    ['from=&to=2026-11-02', { from: 'Tanggal mulai wajib diisi' }],
    [
      'from=2026-11-1&to=2026-11-02',
      { from: 'Tanggal mulai harus berformat TTTT-BB-HH' },
    ],
    [
      'from=2026-11-01&to=abc',
      { to: 'Tanggal akhir harus berformat TTTT-BB-HH' },
    ],
    [
      'from=2026-02-30&to=2026-03-01',
      { from: 'Tanggal mulai tidak ada di kalender' },
    ],
    [
      'from=2026-01-01&from=2026-01-02&to=2026-03-01',
      { from: 'Tanggal mulai harus berformat TTTT-BB-HH' },
    ],
    [
      'from=2026-11-10&to=2026-11-01',
      { to: 'Tanggal akhir tidak boleh sebelum tanggal mulai' },
    ],
    [
      'from=2025-11-16&to=2026-11-17',
      { to: 'Rentang tanggal paling lama 366 hari' },
    ],
  ];

  it.each(RANGE_ENDPOINTS)(
    'GET /reports/%s refuses each bad range with 422 and the field message',
    async (endpoint) => {
      const store = await createStore();
      for (const [query, errors] of RANGE_REFUSALS) {
        const res = await get(store, `/reports/${endpoint}?${query}`).expect(
          422,
        );
        expect(res.body).toEqual({ message: message(errors), errors });
      }
      // 366 days inclusive is the limit.
      await get(
        store,
        `/reports/${endpoint}?from=2025-11-17&to=2026-11-17`,
      ).expect(200);
    },
  );

  it('GET /reports/dashboard refuses an unknown period with the field message', async () => {
    const store = await createStore();
    for (const q of ['period=decade', 'period=', 'period=today&period=week']) {
      const res = await get(store, `/reports/dashboard?${q}`).expect(422);
      expect(res.body).toEqual({
        message: 'Periode harus hari ini, minggu ini, bulan ini atau tahun ini',
        errors: {
          period:
            'Periode harus hari ini, minggu ini, bulan ini atau tahun ini',
        },
      });
    }
    await get(store, '/reports/dashboard').expect(200); // period defaults to today
  });

  it('PUT /reports/settings refuses a bad timezone with the field message and keeps the old one', async () => {
    const store = await createStore();
    const cases: [unknown, Record<string, string>][] = [
      [{}, { timezone: 'Zona waktu wajib diisi' }],
      [{ timezone: '' }, { timezone: 'Zona waktu wajib diisi' }],
      [{ timezone: 42 }, { timezone: 'Zona waktu tidak dikenal' }],
      [{ timezone: 'Mars/Olympus' }, { timezone: 'Zona waktu tidak dikenal' }],
      [
        { timezone: 'Asia/Jakarta; drop table x' },
        { timezone: 'Zona waktu tidak dikenal' },
      ],
      [{ timezone: 'UTC', extra: 1 }, { extra: 'Isian tidak dikenal' }],
    ];
    for (const [body, errors] of cases) {
      const res = await http()
        .put('/reports/settings')
        .set('Authorization', store.auth)
        .send(body as object)
        .expect(422);
      expect(res.body).toEqual({ message: message(errors), errors });
    }
    expect((await get(store, '/reports/settings').expect(200)).body).toEqual({
      timezone: 'Asia/Jakarta',
    });
  });

  it('cross-tenant: store B never sees store A’s numbers or settings', async () => {
    const { store: a } = await knownSalesStore();
    await http()
      .put('/reports/settings')
      .set('Authorization', a.auth)
      .send({ timezone: 'Asia/Makassar' })
      .expect(200);
    const b = await createStore();
    const q = `from=${today()}&to=${today()}`;
    expect((await get(b, '/reports/settings').expect(200)).body).toEqual({
      timezone: 'Asia/Jakarta',
    });
    const dash = (await get(b, '/reports/dashboard?period=year').expect(200))
      .body;
    expect(dash.current).toMatchObject({
      salesCount: 0,
      revenue: 0,
      grossProfit: 0,
    });
    for (const kind of ['sales', 'products', 'shifts', 'purchasing']) {
      const r = (await get(b, `/reports/${kind}?${q}`).expect(200)).body;
      expect(r.rows).toEqual([]);
    }
    expect(
      (await get(b, `/reports/sales?${q}`).expect(200)).body.totals.revenue,
    ).toBe(0);
    // A still sees its own.
    expect(
      (
        await get(
          a,
          `/reports/sales?from=${today('Asia/Makassar')}&to=${today('Asia/Makassar')}`,
        ).expect(200)
      ).body.totals.revenue,
    ).toBe(44_300);
  });

  it('needs reports.view (and catalog.manage to change the timezone)', async () => {
    const store = await createStore();
    const plain = await createCashier(app, store, ['sales.create']);
    const viewer = await createCashier(app, store, ['reports.view']);
    const q = `from=${today()}&to=${today()}`;
    const paths = [
      '/reports/settings',
      '/reports/dashboard',
      ...['sales', 'products', 'shifts', 'purchasing'].flatMap((k) => [
        `/reports/${k}?${q}`,
        `/reports/${k}/csv?${q}`,
      ]),
    ];
    for (const path of paths) {
      await get(plain, path).expect(403);
      await get(viewer, path).expect(200);
    }
    await http()
      .put('/reports/settings')
      .set('Authorization', viewer.auth)
      .send({ timezone: 'UTC' })
      .expect(403);
    await http()
      .put('/reports/settings')
      .set('Authorization', plain.auth)
      .send({ timezone: 'UTC' })
      .expect(403);
  });
});
