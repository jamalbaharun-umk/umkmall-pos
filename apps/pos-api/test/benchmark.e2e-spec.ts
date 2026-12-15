import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import request from 'supertest';
import { BenchmarkService } from '../src/benchmark/benchmark.service';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Auth = { auth: string };

/** G3a "Bandingkan tokoku" (plan 2026-12-15-003): join, nightly ratios, the cell of 10 stores, leave. */
describe('benchmark (G3a)', () => {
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

  const post = (a: Auth, path: string, body: object = {}) =>
    http()
      .post(path)
      .set('Authorization', a.auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);
  const status = async (a: Auth) =>
    (await http().get('/benchmark').set('Authorization', a.auth).expect(200))
      .body as Record<string, unknown>;

  /** Each test gets its own province, so stores of other tests never fall in its cells. */
  const region = () => ({
    province: `Uji ${randomUUID().slice(0, 8)}`,
    city: 'Kota Semarang',
    district: 'Kec. Tembalang',
  });

  const profile = (tenantId: string, type = 'retail') =>
    admin`insert into pos.store_profiles (tenant_id, name, business_type, address)
          values (${tenantId}, 'Toko', ${type}, 'Jl. Mawar 1')
          on conflict (tenant_id) do update set business_type = excluded.business_type`;

  /** A store of the same kind that already compares, with its ratios, in `r` (district optional). */
  async function peer(
    r: ReturnType<typeof region>,
    margin: number,
    district = r.district,
  ) {
    const s = await createStore();
    await profile(s.tenantId);
    await admin`insert into pos.benchmark_members (tenant_id, province, city, district, joined_by)
      values (${s.tenantId}, ${r.province.toLowerCase()}, 'kota semarang',
              ${district.toLowerCase().replace(/^kec\. /, '')}, ${s.userId})`;
    await admin`insert into pos.benchmark_snapshots
      (tenant_id, business_type, computed_at, month_to, growth_pct, margin_pct, basket, stock_days, qris_pct, peak_hour)
      values (${s.tenantId}, 'retail', now(), '2026-11-01', 3, ${margin}, 20000, 17, 22, 6)`;
    return s;
  }

  /** The store under test: one product, sales 100 and 40 days ago and today (so it has 3 months of records). */
  async function seller() {
    const s = await createStore();
    await profile(s.tenantId);
    const cat = await post(s, '/catalog/categories', {
      name: 'Sembako',
    }).expect(201);
    const p = await post(s, '/catalog/products', {
      categoryId: cat.body.id,
      name: 'Gula 1 kg',
      costPrice: 15_000,
      sellingPrice: 18_000,
    }).expect(201);
    await post(s, '/stock/opening', {
      productId: p.body.id,
      qty: 100,
      unitCost: 15_000,
    }).expect(201);
    await post(s, '/shifts/open', { openingCash: 0 }).expect(201);
    for (const days of [100, 40]) {
      const sale = await post(s, '/sales', {
        lines: [{ productId: p.body.id, qty: 2 }],
        paid: 36_000,
      }).expect(201);
      await admin`update pos.sales set paid_at = now() - make_interval(days => ${days}),
                  created_at = now() - make_interval(days => ${days}) where id = ${sale.body.id}`;
    }
    return s;
  }

  it('asks for the business type first, then joins and waits for 3 months of sales', async () => {
    const s = await createStore();
    expect(await status(s)).toMatchObject({ state: 'off', region: null });
    await post(s, '/benchmark/join', region()).expect(409);
    await profile(s.tenantId);
    const r = region();
    await post(s, '/benchmark/join', r).expect(200);
    expect(await status(s)).toMatchObject({
      state: 'young',
      daysLeft: 90,
      region: {
        province: r.province.toLowerCase(),
        city: 'kota semarang',
        district: 'tembalang',
      },
    });
    const [log] = await admin`select count(*)::int as n from pos.audit_log
                               where tenant_id = ${s.tenantId} and event = 'benchmark_join'`;
    expect(log.n).toBe(1);
  });

  it('computes the ratios at night and places the store among at least 10', async () => {
    const s = await seller();
    const r = region();
    await post(s, '/benchmark/join', r).expect(200);
    const job = app.get(BenchmarkService);
    expect(await job.refreshDue()).toBeGreaterThanOrEqual(1);
    expect(await status(s)).toMatchObject({ state: 'thin' });
    // A second run within 20 hours leaves the store alone.
    await job.refreshDue();
    const [snap] =
      await admin`select * from pos.benchmark_snapshots where tenant_id = ${s.tenantId}`;
    expect(snap).toMatchObject({ business_type: 'retail', qris_pct: 0 });

    const peers = [];
    for (let i = 0; i < 9; i += 1) peers.push(await peer(r, 10 + i));
    // 9 other stores are not enough: one store joining or leaving would show.
    expect(await status(s)).toMatchObject({ state: 'thin' });
    peers.push(await peer(r, 19));
    const got = await status(s);
    expect(got).toMatchObject({
      state: 'ready',
      level: 'district',
      stores: 11,
    });
    const metrics = got.metrics as {
      key: string;
      peers: number;
      median: number | null;
    }[];
    expect(metrics.find((m) => m.key === 'marginPct')).toMatchObject({
      peers: 10,
    });
    // Ratios only: no rupiah median of other stores' baskets, and no other store's id anywhere.
    expect(metrics.find((m) => m.key === 'basket')!.median).toBeNull();
    const text = JSON.stringify(got);
    for (const p of peers) expect(text).not.toContain(p.tenantId);
    expect(got.peak).toMatchObject({ nearby: 6 });
  });

  it('widens to the city when the district has fewer than 10 stores', async () => {
    const s = await seller();
    const r = region();
    await post(s, '/benchmark/join', r).expect(200);
    await app.get(BenchmarkService).refresh(s.tenantId);
    for (let i = 0; i < 10; i += 1) await peer(r, 12, `Kec. Lain ${i}`);
    expect(await status(s)).toMatchObject({
      state: 'ready',
      level: 'city',
      stores: 11,
    });
    const peerCount = await http()
      .get('/benchmark/peers')
      .query(r)
      .set('Authorization', s.auth)
      .expect(200);
    expect(peerCount.body).toMatchObject({ level: 'city', count: 10 });
    const lonely = await http()
      .get('/benchmark/peers')
      .query(region())
      .set('Authorization', s.auth)
      .expect(200);
    expect(lonely.body).toMatchObject({ level: null, count: null });
  });

  it('compares with the new kind as soon as the owner changes the business type', async () => {
    const s = await seller();
    const r = region();
    await post(s, '/benchmark/join', r).expect(200);
    await app.get(BenchmarkService).refresh(s.tenantId);
    for (let i = 0; i < 10; i += 1) await peer(r, 12);
    expect(await status(s)).toMatchObject({ state: 'ready' });
    await profile(s.tenantId, 'fnb');
    expect(await status(s)).toMatchObject({
      state: 'thin',
      businessType: 'fnb',
    });
    const [snap] =
      await admin`select business_type from pos.benchmark_snapshots where tenant_id = ${s.tenantId}`;
    expect(snap.business_type).toBe('fnb');
  });

  it('deletes the store figures when the owner leaves', async () => {
    const s = await seller();
    await post(s, '/benchmark/join', region()).expect(200);
    await app.get(BenchmarkService).refresh(s.tenantId);
    await post(s, '/benchmark/leave').expect(200);
    expect(await status(s)).toMatchObject({ state: 'off' });
    const [left] = await admin`
      select (select count(*) from pos.benchmark_members where tenant_id = ${s.tenantId})::int as m,
             (select count(*) from pos.benchmark_snapshots where tenant_id = ${s.tenantId})::int as s,
             (select count(*) from pos.audit_log where tenant_id = ${s.tenantId} and event = 'benchmark_leave')::int as a`;
    expect(left).toEqual({ m: 0, s: 0, a: 1 });
  });

  it('lets only the owner join or leave; reading needs report access', async () => {
    const s = await createStore();
    await profile(s.tenantId);
    const reader = await createCashier(app, s, ['reports.view']);
    await http()
      .get('/benchmark')
      .set('Authorization', reader.auth)
      .expect(200);
    await post(reader, '/benchmark/join', region()).expect(403);
    await post(reader, '/benchmark/leave').expect(403);
    const seller = await createCashier(app, s, ['sales.create']);
    await http()
      .get('/benchmark')
      .set('Authorization', seller.auth)
      .expect(403);
  });

  it('refuses a bad region with 422', async () => {
    const s = await createStore();
    await profile(s.tenantId);
    await post(s, '/benchmark/join', { ...region(), district: 'x' }).expect(
      422,
    );
    await post(s, '/benchmark/join', {
      ...region(),
      tenantId: randomUUID(),
    }).expect(422);
    await post(s, '/benchmark/join', { province: 'Jawa Tengah' }).expect(422);
  });

  it("keeps one store's membership away from another store", async () => {
    const a = await seller();
    await post(a, '/benchmark/join', region()).expect(200);
    const b = await createStore();
    expect(await status(b)).toMatchObject({ state: 'off', region: null });
    await post(b, '/benchmark/leave').expect(200);
    expect(await status(a)).toMatchObject({ state: 'waiting' });
  });
});
