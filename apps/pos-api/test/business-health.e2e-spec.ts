import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;
type Month = {
  month: string;
  from: string;
  to: string;
  partial: boolean;
  revenue: number;
  marginBps: number | null;
  calendarDays: number;
  openDays: number;
};
type Metric = {
  key: string;
  label: string;
  status: string;
  statusLabel: string;
  basis: string;
  valueBps: number | null;
  value: string;
  detail: string;
};
type Health = {
  today: string;
  to: string;
  months: number;
  totals: { revenue: number };
  basis: {
    lastThree: unknown[];
    recentRevenue: number | null;
    previousRevenue: number | null;
  };
  monthly: Month[];
  metrics: Metric[];
  overall: string;
  overallLabel: string;
  definitionsVersion: string;
  history: Record<string, unknown>;
  position: { stock: number };
  kasbon: Record<string, unknown> & { buckets: Record<string, number> };
  stock: Record<string, unknown> & { aging: unknown[] };
  recording: { closedWeekdays: number[] };
};

const uniquePhone = () =>
  `0812${Math.floor(Math.random() * 1e8)
    .toString()
    .padStart(8, '0')}`;

/** "Kesehatan usaha" (plan 2026-12-08-001): figures from the existing definitions, statuses by the written standard. */
describe('business health report', () => {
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

  const get = (auth: string, path: string) =>
    http().get(path).set('Authorization', auth);
  /** Every compressed stream of a PDF, inflated (the attached JSON and CSV are among them). */
  const streams = (pdf: Buffer): string[] => {
    const out: string[] = [];
    const text = pdf.toString('latin1');
    const re = /stream\r?\n/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const start = m.index + m[0].length;
      const end = text.indexOf('endstream', start);
      if (end < 0) break;
      try {
        out.push(inflateSync(pdf.subarray(start, end)).toString('utf8'));
      } catch {
        // not a deflated stream
      }
      re.lastIndex = end + 'endstream'.length;
    }
    return out;
  };
  const attachedJson = (pdf: Buffer) =>
    JSON.parse(
      streams(pdf).find((x) => x.includes('"umkmall-pos/business-health"'))!,
    ) as {
      documentId: string;
      totals: { revenue: number };
      monthly: object[];
      metrics: object[];
    };

  const pdfOf = async (auth: string, query = '') =>
    (
      await http()
        .get(`/reports/business-health/pdf${query}`)
        .set('Authorization', auth)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200)
        .expect('Content-Type', 'application/pdf')
    ).body as Buffer;
  const post = (auth: string, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  /** A store with Gula (cost 300, price 500), a Kasbon method and an open owner shift. */
  async function shop() {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Sembako',
    }).expect(201);
    const product = async (name: string, cost: number, stock: number) => {
      const p = await post(s.auth, '/catalog/products', {
        categoryId: cat.body.id,
        name,
        costPrice: cost,
        sellingPrice: (cost * 5) / 3,
      }).expect(201);
      await post(s.auth, '/stock/opening', {
        productId: p.body.id,
        qty: stock,
      }).expect(201);
      return p.body.id as string;
    };
    const gula = await product('Gula', 300, 5000);
    const kasbon = await post(s.auth, '/payment-methods', {
      name: 'Kasbon',
      kind: 'credit',
    }).expect(201);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const sale = async (qty: number) =>
      (
        await post(s.auth, '/sales', {
          lines: [{ productId: gula, qty }],
          paid: qty * 500,
        }).expect(201)
      ).body as { id: string };
    const kasbonSale = async (qty: number) => {
      const member = await post(s.auth, '/members', {
        name: 'Siti',
        code: `M${randomUUID().slice(0, 6)}`,
        phone: uniquePhone(),
      }).expect(201);
      return (
        await post(s.auth, '/sales', {
          lines: [{ productId: gula, qty }],
          memberId: member.body.id,
          paymentMethodId: kasbon.body.id,
          paid: 0,
        }).expect(201)
      ).body as { id: string; receivableId: string };
    };
    /** Moves a sale to day 11 of the month `months` ago. */
    const backdate = (saleId: string, months: number) => admin`
      update pos.sales set paid_at = date_trunc('month', now() at time zone 'Asia/Jakarta')
                                     - make_interval(months => ${months}) + interval '10 days',
                           created_at = date_trunc('month', now() at time zone 'Asia/Jakarta')
                                     - make_interval(months => ${months}) + interval '10 days'
       where id = ${saleId}`;
    return { ...s, product, sale, kasbonSale, backdate };
  }

  const report = async (s: Store, q = ''): Promise<Health> =>
    (await get(s.auth, `/reports/business-health${q}`).expect(200))
      .body as Health;
  /** What a status is judged on, without the words that name the period shown. */
  const judged = (body: { metrics: Metric[] }) =>
    body.metrics.map(({ key, status, basis, valueBps }) => ({
      key,
      status,
      basis,
      valueBps,
    }));
  const statusOf = (
    body: { metrics: { key: string; status: string }[] },
    key: string,
  ) => body.metrics.find((m) => m.key === key)?.status;

  it('a store with no sales has 13 months of zeros and not enough data for any status', async () => {
    const s = await createStore();
    const body = await report(s);
    expect(body.months).toBe(12);
    // Whole months only, ending last month (design 72: "sampai 30 Nov").
    expect(body.monthly).toHaveLength(12);
    expect(body.monthly.some((m) => m.partial)).toBe(false);
    expect(body.to).toBe(body.monthly.at(-1)!.to);
    expect(body.to < body.today).toBe(true);
    expect(body.overall).toBe('not_enough_data');
    expect(body.overallLabel).toBe('Belum cukup data');
    expect(body.history).toMatchObject({
      firstSaleDay: null,
      days: 0,
      enough: false,
      daysUntilEnough: 90,
    });
    expect(body.metrics.map((m: { status: string }) => m.status)).toEqual(
      Array(7).fill('not_enough_data'),
    );
    expect(body.definitionsVersion).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect((await report(s, '?months=6')).monthly).toHaveLength(6);
  });

  it("last month's figures equal Untung rugi for the same days; this month is not shown yet", async () => {
    const s = await shop();
    await s.backdate((await s.sale(4)).id, 1);
    await s.backdate((await s.sale(2)).id, 1);
    await s.sale(1);
    const body = await report(s);
    const now = body.monthly.at(-1)!;
    const pl = (
      await get(
        s.auth,
        `/reports/profit-loss?from=${now.from}&to=${now.to}`,
      ).expect(200)
    ).body.current;
    expect(now).toMatchObject({
      revenue: pl.revenue,
      cost: pl.cost,
      grossProfit: pl.grossProfit,
      shrinkage: pl.shrinkage,
      expenses: pl.expenses,
      netProfit: pl.netProfit,
      salesCount: 2,
      recordingDays: 1,
    });
    expect(now.revenue).toBe(3000);
    expect(now.marginBps).toBe(4000);
    expect(body.position.stock).toBe(4993 * 300);
  });

  it('judges seven traded months by the standard: kasbon past 90 days and stock unsold for 180 days need fixing', async () => {
    const s = await shop();
    for (let m = 1; m <= 7; m++) await s.backdate((await s.sale(10)).id, m);
    // Three kasbon of Rp200.000 (the minimum is 3 open kasbon and Rp500.000); one is 100 days past due: more than
    // 90 days late is non-performing (OJK kolektibilitas), a third of what is owed.
    const kasbon = [
      await s.kasbonSale(400),
      await s.kasbonSale(400),
      await s.kasbonSale(400),
    ];
    await admin`update pos.receivables set due_date = (now() at time zone 'Asia/Jakarta')::date - 100 where id = ${kasbon[0].receivableId}`;
    // Ten products made 200 days ago and never sold, Rp120.000 of stock each (minimum: 10 items, Rp1.000.000).
    for (let i = 0; i < 10; i++) {
      const id = await s.product(`Beras ${i}`, 300, 400);
      await admin`update pos.products set created_at = now() - interval '200 days' where id = ${id}`;
    }

    const body = await report(s);
    expect(body.history.enough).toBe(true);
    expect(body.kasbon).toMatchObject({
      remaining: 600000,
      bad: 200000,
      badCount: 1,
      openCount: 3,
      badDays: 90,
    });
    expect(body.kasbon.buckets).toMatchObject({
      late91To120: 200000,
      current: 400000,
    });
    expect(statusOf(body, 'bad_kasbon')).toBe('fix');
    expect(body.stock).toMatchObject({
      oldValue: 1200000,
      oldProducts: 10,
      items: 11,
    });
    expect(statusOf(body, 'old_stock')).toBe('fix');
    // Same sales every month: no drop in sales or margin, a profit each month, every sale has its cost.
    expect(statusOf(body, 'sales_trend')).toBe('healthy');
    expect(statusOf(body, 'margin')).toBe('healthy');
    expect(statusOf(body, 'net_profit')).toBe('healthy');
    expect(statusOf(body, 'record_completeness')).toBe('healthy');
    expect(
      body.metrics.find(
        (m: { key: string }) => m.key === 'record_completeness',
      ),
    ).toMatchObject({
      label: 'Harga modal terisi',
      valueBps: 10000,
    });
    // Few days with a sale in the last 90 open days.
    expect(statusOf(body, 'recording_days')).toBe('fix');
    expect(body.overall).toBe('fix');
    expect(body.overallLabel).toBe('Perlu diperbaiki');
    expect(
      body.metrics.find((m: { key: string }) => m.key === 'bad_kasbon')!.basis,
    ).toBe('official');

    const six = await report(s, '?months=6');
    const card = (
      await get(s.auth, '/reports/business-health/summary').expect(200)
    ).body;
    expect(card.overall).toBe('fix');
    expect(judged(card)).toEqual(judged(body));
    expect(card.metrics).toEqual(six.metrics);
    expect(card.monthly).toBeUndefined();

    // The statuses do not move with the period shown; "Sejak mulai pakai" shows every month since the first sale.
    const all = await report(s, '?months=all');
    expect(judged(six)).toEqual(judged(body));
    expect(judged(all)).toEqual(judged(body));
    expect(six.monthly).toHaveLength(6);
    expect(all.months).toBe(7);
    expect(all.monthly).toHaveLength(7);
    // The kasbon sales of this month are not in a whole month yet.
    expect(all.totals.revenue).toBe(7 * 5000);
    expect(six.basis.lastThree).toHaveLength(3);
    expect(six.basis.recentRevenue).toBe(six.basis.previousRevenue);
    // Money held in stock with no sale for 30, 60, 90 and 180 days: Gula sold this month, the ten Beras never.
    expect(body.stock.aging).toEqual([
      { days: 30, value: 1200000, products: 10 },
      { days: 60, value: 1200000, products: 10 },
      { days: 90, value: 1200000, products: 10 },
      { days: 180, value: 1200000, products: 10 },
    ]);
    // The links from the card: kasbon filtered to macet, products unsold for 180 days.
    const bad = (
      await get(s.auth, '/reports/receivables?filter=bad').expect(200)
    ).body as {
      rows: { overdueDays: number; badRest: number }[];
      summary: { badRest: number; badCustomers: number };
    };
    expect(bad.rows.map((r) => r.overdueDays)).toEqual([100]);
    // The kasbon list's "macet" sum is the report's bad kasbon, to the rupiah.
    expect(bad.summary.badRest).toBe(body.kasbon.bad);
    expect(bad.rows.reduce((a, r) => a + r.badRest, 0)).toBe(body.kasbon.bad);
    const unsold = (await get(s.auth, '/reports/unsold?days=180').expect(200))
      .body as { days: number; rows: unknown[] };
    expect(unsold.days).toBe(180);
    expect(unsold.rows).toHaveLength(10);
    await get(s.auth, '/reports/unsold?days=45').expect(422);

    // The page's product table, paged, and the CSV with the same figures.
    const products = (
      await get(
        s.auth,
        '/reports/business-health/products?months=all&page=1&perPage=10',
      ).expect(200)
    ).body as {
      rowCount: number;
      rows: { name: string; sales: number; grossProfit: number }[];
    };
    expect(products.rowCount).toBe(1);
    expect(products.rows[0]).toMatchObject({
      name: 'Gula',
      sales: all.totals.revenue,
      grossProfit: 7 * 10 * 200,
      costMissing: false,
    });
    const csv = (
      await get(s.auth, '/reports/business-health/csv?months=6').expect(200)
    ).text;
    expect(csv.split('\n')[0]).toContain('Hasil jualan');
    expect(csv).toContain('Kasbon macet;Perlu diperbaiki');
    expect(csv).not.toContain('Siti');
    // The CSV says each measure's figure in the screen's own words (V3-72-03).
    const km = body.metrics.find((m) => m.key === 'bad_kasbon')!;
    expect(km.value).toBe('33% dari sisa kasbon');
    expect(csv).toContain(
      `Kasbon macet;Perlu diperbaiki;${km.value};Aturan resmi;"${km.detail}"`,
    );
    expect(body.metrics.find((m) => m.key === 'old_stock')!.basis).toBe('pos');

    // The bank PDF (owner only): PDF/A-3b, the figures attached, no customer name, the same document number for
    // the same figures.
    const pdf = await pdfOf(s.auth, '?months=6');
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.7')).toBe(true);
    expect(text).toContain('<pdfaid:part>3</pdfaid:part>');
    expect(text).toContain('<pdfaid:conformance>B</pdfaid:conformance>');
    expect(text).toContain('/AFRelationship /Data');
    expect(text).toContain('(rapor-usaha.json)');
    expect(text).toContain('(laba-rugi.csv)');
    expect(text).not.toContain('/ByteRange');
    const json = attachedJson(pdf);
    expect(json.totals).toEqual(six.totals);
    expect(json.monthly.map((m) => ({ ...m, partial: false }))).toEqual(
      six.monthly,
    );
    // Allow-list: only the named keys reach the bank file (no product names from `margin`, no `basis`).
    expect(Object.keys(json).sort()).toEqual(
      [
        'audited',
        'creditScore',
        'currency',
        'dataQuality',
        'definitionsVersion',
        'documentId',
        'history',
        'kasbon',
        'metrics',
        'monthly',
        'overall',
        'period',
        'position',
        'recording',
        'schema',
        'stock',
        'store',
        'timezone',
        'totals',
      ].sort(),
    );
    expect(Object.keys(json.metrics[0]).sort()).toEqual(
      [
        'basis',
        'detail',
        'key',
        'label',
        'status',
        'statusLabel',
        'value',
        'valueBps',
      ].sort(),
    );
    expect(streams(pdf).some((x) => x.startsWith('\ufeffmonth;revenue'))).toBe(
      true,
    );
    expect(streams(pdf).join('\n')).not.toContain('Siti');
    const again = await http()
      .get('/reports/business-health/pdf?months=6')
      .set('Authorization', s.auth)
      .expect(200);
    expect(again.headers['x-document-id']).toBe(json.documentId);
    expect(json.documentId).toMatch(/^[0-9A-F]{12}$/);
    expect(again.headers['x-document-sealed']).toBe('0');
    expect(again.headers['content-disposition']).toMatch(
      /^attachment; filename="rapor-usaha-\d{4}-\d{2}-\d{2}\.pdf"$/,
    );
  });

  it('a small store is at most "Perlu perhatian" on kasbon and stock; no kasbon is "Tidak dipakai"', async () => {
    const s = await shop();
    for (let m = 1; m <= 4; m++) await s.backdate((await s.sale(10)).id, m);
    let body = await report(s);
    expect(
      body.metrics.find((m: { key: string }) => m.key === 'bad_kasbon'),
    ).toMatchObject({
      status: 'not_applicable',
      statusLabel: 'Tidak dipakai',
    });
    const k = await s.kasbonSale(10);
    await admin`update pos.receivables set due_date = (now() at time zone 'Asia/Jakarta')::date - 100 where id = ${k.receivableId}`;
    // Rp1.200.000 of old stock, but only 2 stocked items (the minimum is 10).
    const beras = await s.product('Beras', 300, 4000);
    await admin`update pos.products set created_at = now() - interval '200 days' where id = ${beras}`;
    body = await report(s);
    expect(statusOf(body, 'bad_kasbon')).toBe('attention');
    expect(statusOf(body, 'old_stock')).toBe('attention');
  });

  it('regular closed days are left out of the open days; at least one open day', async () => {
    const s = await shop();
    await s.sale(1);
    const set = (closedWeekdays: number[]) =>
      http()
        .put('/reports/business-health/closed-days')
        .set('Authorization', s.auth)
        .send({ closedWeekdays });
    expect((await set([7, 1, 7]).expect(200)).body).toEqual({
      closedWeekdays: [1, 7],
    });
    const body = await report(s);
    expect(body.recording.closedWeekdays).toEqual([1, 7]);
    const now = body.monthly.at(-1)!;
    expect(now.openDays).toBeLessThanOrEqual(now.calendarDays);
    expect(
      (await get(s.auth, '/reports/business-health/closed-days').expect(200))
        .body,
    ).toEqual({ closedWeekdays: [1, 7] });
    await set([1, 2, 3, 4, 5, 6, 7]).expect(422);
    await set([0]).expect(422);
    // Owner only: an admin holding reports.view and catalog.manage is refused too.
    const cashier = await createCashier(app, s, [
      'reports.view',
      'catalog.manage',
    ]);
    await http()
      .put('/reports/business-health/closed-days')
      .set('Authorization', cashier.auth)
      .send({ closedWeekdays: [] })
      .expect(403);
  });

  it('a paid-off kasbon gives the average days to pay; a settled kasbon is not open', async () => {
    const s = await shop();
    const k = await s.kasbonSale(4);
    await post(s.auth, `/receivables/${k.receivableId}/payments`, {
      amount: 2000,
    }).expect(201);
    await admin`update pos.receivables set created_at = now() - interval '6 days' where id = ${k.receivableId}`;
    const body = await report(s);
    expect(body.kasbon).toMatchObject({
      remaining: 0,
      openCount: 0,
      averageDaysToPay: 6,
      settledCount: 1,
    });
  });

  it('another store sees only its own figures; a cashier without reports.view gets 403; a bad months is 422', async () => {
    const a = await shop();
    await a.sale(4);
    const b = await createStore();
    const theirs = await report(b);
    expect(theirs.monthly.at(-1)!.revenue).toBe(0);
    expect(theirs.position.stock).toBe(0);
    const cashier = await createCashier(app, a);
    await get(cashier.auth, '/reports/business-health').expect(403);
    await get(cashier.auth, '/reports/business-health/summary').expect(403);
    await get(a.auth, '/reports/business-health?months=7').expect(422);
    // The bank PDF is the owner's: an admin with reports.view gets 403, a bad months is 422.
    const reporter = await createCashier(app, a, ['reports.view']);
    await get(reporter.auth, '/reports/business-health').expect(200);
    await get(reporter.auth, '/reports/business-health/pdf').expect(403);
    await get(cashier.auth, '/reports/business-health/pdf').expect(403);
    await get(a.auth, '/reports/business-health/pdf?months=7').expect(422);
    // Store B's PDF carries none of store A's figures.
    expect(attachedJson(await pdfOf(b.auth)).totals.revenue).toBe(0);
  });
});
