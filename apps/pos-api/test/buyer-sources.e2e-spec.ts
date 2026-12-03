/* eslint-disable @typescript-eslint/no-unsafe-call -- supertest answers `any` bodies; the specs read them as JSON */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { BuyerSourcesService } from '../src/buyer-sources/buyer-sources.controller';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

// V3-08 (design 68): "Catat asal pembeli" on the pay screen and the report "Omzet per asal pembeli".
describe('buyer sources (V3-08)', () => {
  let app: INestApplication;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1 });
  const http = () => request(app.getHttpServer());
  const OWNER_PIN = '246810';
  let today = '';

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

  const post = (auth: string, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  async function shop() {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Umum',
    }).expect(201);
    const product = (
      await post(s.auth, '/catalog/products', {
        categoryId: cat.body.id,
        name: 'Kopi',
        costPrice: 4_000,
        sellingPrice: 10_000,
        type: 'non_stock',
      }).expect(201)
    ).body.id as string;
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const sell = async (qty: number, extra: object = {}) =>
      (
        await post(s.auth, '/sales', {
          lines: [{ productId: product, qty }],
          paid: 1_000_000,
          ...extra,
        }).expect(201)
      ).body as { id: string };
    const setting = (auth: string, enabled: boolean) =>
      http()
        .put('/buyer-sources/setting')
        .set('Authorization', auth)
        .send({ enabled });
    return { ...s, product, sell, setting };
  }

  const sourceOf = async (id: string) =>
    (
      await admin<
        { buyer_source: string | null }[]
      >`select buyer_source from pos.sales where id = ${id}`
    )[0].buyer_source;
  const report = (auth: string, from = today, to = today) =>
    http()
      .get(`/buyer-sources/report?from=${from}&to=${to}`)
      .set('Authorization', auth);

  it('keeps the till answer only while the store asks for it, and reports completed sales by source', async () => {
    const s = await shop();
    const settings = await http()
      .get('/sales/settings')
      .set('Authorization', s.auth)
      .expect(200);
    expect(settings.body.buyerSourceEnabled).toBe(false);
    const plain = await s.sell(1);
    expect(await sourceOf(plain.id)).toBeNull();

    expect((await s.setting(s.auth, true).expect(200)).body).toEqual({
      enabled: true,
    });
    expect(
      (await http().get('/sales/settings').set('Authorization', s.auth)).body
        .buyerSourceEnabled,
    ).toBe(true);
    await post(s.auth, '/sales', {
      lines: [{ productId: s.product, qty: 1 }],
      paid: 10_000,
      buyerSource: 'facebook',
    }).expect(422);

    const ig = await s.sell(2, { buyerSource: 'instagram' });
    await s.sell(1, { buyerSource: 'instagram' });
    await s.sell(3, { buyerSource: 'whatsapp' });
    const voided = await s.sell(5, { buyerSource: 'tiktok' });
    expect(await sourceOf(ig.id)).toBe('instagram');
    await http()
      .put('/void-pin')
      .set('Authorization', s.freshAuth)
      .send({ pin: OWNER_PIN })
      .expect(200);
    await post(s.auth, `/sales/${voided.id}/void`, {
      reasonCode: 'wrong_item_or_qty',
      approverId: s.userId,
      pin: OWNER_PIN,
    }).expect(201);

    const r = (await report(s.auth).expect(200)).body;
    expect(r.totals).toEqual({ sales: 4, revenue: 70_000, withSource: 3 });
    // g68-05: the PDF chart draws the chosen sources only; "Tidak diisi" stays in the table.
    const chart = BuyerSourcesService.visual(r);
    expect(chart.categories).not.toContain('Tidak diisi');
    expect(chart.categories).toContain('Instagram');
    expect(r.rows.slice(0, 2)).toEqual([
      { source: 'instagram', label: 'Instagram', sales: 2, revenue: 30_000 },
      { source: 'whatsapp', label: 'WhatsApp', sales: 1, revenue: 30_000 },
    ]);
    expect(
      r.rows.find((x: { source: string }) => x.source === 'tiktok'),
    ).toMatchObject({
      sales: 0,
      revenue: 0,
    });
    expect(r.rows.at(-1)).toEqual({
      source: 'unset',
      label: 'Tidak diisi',
      sales: 1,
      revenue: 10_000,
    });
    expect(r.rows).toHaveLength(7);

    const pdf = await http()
      .get(`/buyer-sources/report/pdf?from=${today}&to=${today}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
    await report(s.auth, today, '2020-01-01').expect(422);

    // Off again: the till stops asking, but a sale rung up while it asked (queued offline) keeps its answer (g68-03).
    await s.setting(s.auth, false).expect(200);
    const queued = await s.sell(1, { buyerSource: 'whatsapp' });
    expect(await sourceOf(queued.id)).toBe('whatsapp');
    const after = await s.sell(1);
    expect(await sourceOf(after.id)).toBeNull();
  });

  it("needs the settings and report permissions, and never shows another store's sales", async () => {
    const s = await shop();
    await s.setting(s.auth, true).expect(200);
    await s.sell(1, { buyerSource: 'marketplace' });
    const cashier = await createCashier(app, s);
    await s.setting(cashier.auth, true).expect(403);
    await report(cashier.auth).expect(403);
    const other = await shop();
    const r = (await report(other.auth).expect(200)).body;
    expect(r.totals.sales).toBe(0);
  });
});
