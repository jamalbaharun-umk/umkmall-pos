/* eslint-disable @typescript-eslint/no-unsafe-call -- supertest answers `any` bodies; the specs read them as JSON */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { beforeWindow } from '../src/promo-results/promo-results.controller';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { pdfText } from './support/pdf-text';
import { createCashier } from './support/staff';

// V3-09 (design 69): "Hasil promosi", before and during a promotion, from goal_outcome's and voucher_report's figures.
let phoneSeq = 0;
const uniquePhone = () => `0813888${String(++phoneSeq).padStart(5, '0')}`;

describe('promotion results (V3-09)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const http = () => request(app.getHttpServer());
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
  const result = (auth: string, q: Record<string, string>) =>
    get(auth, `/promo-results?${new URLSearchParams(q).toString()}`);

  async function shop() {
    const s = await createStore();
    const category = (
      await post(s.auth, '/catalog/categories', { name: 'Umum' }).expect(201)
    ).body.id as string;
    const p = await post(s.auth, '/catalog/products', {
      categoryId: category,
      name: 'Kopi',
      costPrice: 8_000,
      sellingPrice: 20_000,
    }).expect(201);
    const kopi = p.body.id as string;
    await post(s.auth, '/stock/opening', { productId: kopi, qty: 100 }).expect(
      201,
    );
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const member = async (name: string) =>
      (
        await post(s.auth, '/members', {
          name,
          code: `M${randomUUID().slice(0, 6)}`,
          phone: uniquePhone(),
        }).expect(201)
      ).body.id as string;
    const sell = async (qty: number, extra: object = {}) =>
      (
        await post(s.auth, '/sales', {
          paid: 1_000_000,
          lines: [{ productId: kopi, qty }],
          ...extra,
        }).expect(201)
      ).body as { id: string };
    const backdate = (saleId: string, days: number) => admin`
      update pos.sales set created_at = created_at - ${`${days} days`}::interval,
                           paid_at = paid_at - ${`${days} days`}::interval
       where id = ${saleId}`;
    const voucher = (code: string, startDate: string, expired: string) =>
      post(s.auth, '/vouchers', {
        name: `Promo ${code}`,
        code,
        type: 'percentage',
        nominal: 10,
        kuota: 100,
        startDate,
        expired,
      }).expect(201);
    return { ...s, member, sell, backdate, voucher };
  }

  it('cuts the window before at the same length, right before or on the same weekdays', () => {
    expect(beforeWindow('2026-11-25', '2026-11-28', 'previous')).toEqual({
      from: '2026-11-21',
      to: '2026-11-24',
      days: 4,
    });
    expect(beforeWindow('2026-11-25', '2026-11-28', 'week')).toEqual({
      from: '2026-11-18',
      to: '2026-11-21',
      days: 4,
    });
    // Ten days go back two whole weeks, so the windows never overlap.
    expect(beforeWindow('2026-11-21', '2026-11-30', 'week')).toEqual({
      from: '2026-11-07',
      to: '2026-11-16',
      days: 10,
    });
  });

  it('lists promotions, running first, and compares a running one with as many days before it', async () => {
    const s = await shop();
    await s.voucher('LAMA', day(-20), day(-10));
    const gajian = (await s.voucher('GAJIAN10', day(-2), day(5))).body as {
      id: string;
    };
    await s.voucher('NANTI', day(3), day(9));
    const list = (await get(s.auth, '/promo-results/promos').expect(200)).body;
    expect(list.today).toBe(today);
    expect(
      list.promos.map((p: { code: string; status: string }) => [
        p.code,
        p.status,
      ]),
    ).toEqual([
      ['GAJIAN10', 'running'],
      ['LAMA', 'ended'],
      ['NANTI', 'upcoming'],
    ]);

    const sari = await s.member('Bu Sari');
    const budi = await s.member('Pak Budi');
    // Before (days -5..-3): two orders, one by Bu Sari (new then).
    const b1 = await s.sell(1, { memberId: sari });
    await s.backdate(b1.id, 4);
    const b2 = await s.sell(1);
    await s.backdate(b2.id, 5);
    // During (days -2..0): Bu Sari returns, Pak Budi is new, one order without a name.
    await s.sell(2, { memberId: sari, voucherCode: 'GAJIAN10' });
    await s.sell(1, { memberId: budi });
    await s.sell(1);

    const r = (await result(s.auth, { from: day(-2), to: day(5) }).expect(200))
      .body;
    expect(r).toMatchObject({
      running: true,
      days: 3,
      comparable: true,
      requestedTo: day(5),
    });
    expect(r.during).toMatchObject({
      from: day(-2),
      to: today,
      orders: 3,
      revenue: 76_000,
      newCustomers: 1,
      returningCustomers: 1,
      ordersWithoutCustomer: 1,
    });
    expect(r.before).toMatchObject({
      from: day(-5),
      to: day(-3),
      orders: 2,
      revenue: 40_000,
      newCustomers: 1,
      returningCustomers: 0,
      ordersWithoutCustomer: 1,
    });
    expect(r.change).toEqual({
      revenue: 36_000,
      revenuePct: 90,
      ordersPct: 50,
      averageOrderPct: 26.7,
    });
    expect(r.discountGiven).toBe(4_000);
    expect(r.vouchers).toEqual([
      {
        code: 'GAJIAN10',
        name: 'Promo GAJIAN10',
        uses: 1,
        kuotaLeft: 99,
        deleted: false,
        discountGiven: 4_000,
      },
    ]);

    const week = (
      await result(s.auth, {
        from: day(-2),
        to: day(5),
        shift: 'week',
      }).expect(200)
    ).body;
    expect(week.before).toMatchObject({ from: day(-9), to: day(-7) });

    const pdf = await http()
      .get(`/promo-results/pdf?from=${day(-2)}&to=${day(5)}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);

    // V3f-04: a voucher deleted after it was used stays in the list, marked deleted.
    await http()
      .delete(`/vouchers/${gajian.id}`)
      .set('Authorization', s.auth)
      .expect((res) => expect(res.status).toBeLessThan(300));
    const gone = (
      await result(s.auth, { from: day(-2), to: day(5) }).expect(200)
    ).body;
    expect(gone.vouchers).toEqual([
      expect.objectContaining({ code: 'GAJIAN10', uses: 1, deleted: true }),
    ]);
  });

  it('says there is nothing to compare with, refuses a promotion not yet started, and stays in its store', async () => {
    const s = await shop();
    await s.sell(1);
    const first = (await result(s.auth, { from: today, to: today }).expect(200))
      .body;
    expect(first.comparable).toBe(false);
    expect(first.change.revenuePct).toBeNull();
    expect(first.during.orders).toBe(1);

    const later = await result(s.auth, { from: day(2), to: day(4) }).expect(
      422,
    );
    expect(later.body.errors.from).toMatch(/belum mulai/);
    await result(s.auth, { from: today, to: today, shift: 'x' }).expect(422);
    await result(s.auth, { from: today }).expect(422);

    // g69-01: a voucher valid for years opens up to today; only the span after that cut is capped.
    const long = (
      await result(s.auth, { from: day(-365), to: day(400) }).expect(200)
    ).body;
    expect(long.running).toBe(true);
    expect(long.during.to).toBe(today);
    const tooLong = await result(s.auth, {
      from: day(-366),
      to: day(400),
    }).expect(422);
    expect(tooLong.body.errors.to).toMatch(/366 hari/);
    const reversed = await result(s.auth, {
      from: day(-1),
      to: day(-3),
    }).expect(422);
    expect(reversed.body.errors.to).toMatch(/sebelum tanggal mulai/);

    const cashier = await createCashier(app, s);
    await result(cashier.auth, { from: today, to: today }).expect(403);
    await get(cashier.auth, '/promo-results/promos').expect(403);

    const other = await shop();
    await s.voucher('MILIKA', day(-1), day(1));
    const theirs = (
      await result(other.auth, { from: today, to: today }).expect(200)
    ).body;
    expect(theirs.during.orders).toBe(0);
    const list = (await get(other.auth, '/promo-results/promos').expect(200))
      .body;
    expect(list.promos).toEqual([]);
  });

  it('the PDF says what the screen says: no "naik" without a comparison, the running cut and the 366-day cut (g69-06, g69-21)', async () => {
    const s = await shop();
    await s.sell(1);
    const pdf = async (query: string) => {
      const res = await http()
        .get(`/promo-results/pdf?${query}`)
        .set('Authorization', s.auth)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      return pdfText(res.body as Buffer).text.replace(/\s+/g, ' ');
    };
    const first = await pdf(`from=${today}&to=${today}`);
    expect(first).toContain('Omzet selama promo');
    expect(first).toContain('Tidak ada penjualan');
    expect(first).not.toContain('Omzet naik');

    const long = (await s.voucher('SETAHUN', day(-500), day(30)).expect(201))
      .body as { id: string };
    const cut = await pdf(`from=${day(-365)}&to=${day(30)}&promo=${long.id}`);
    expect(cut).toContain('366 hari terakhir');
    expect(cut).toContain('Pembanding dipotong sama panjang');
    const own = await pdf(`from=${day(-3)}&to=${day(-1)}`);
    expect(own).not.toContain('366 hari terakhir');
  });
});
