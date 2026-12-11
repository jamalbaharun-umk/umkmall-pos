import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';
import { MAX_STATIONS } from '../src/kitchen/kitchen.service';

const OWNER_PIN = '135790';

type Ticket = {
  stationId: string;
  stationName: string;
  queueLabel: string | null;
  orderLabel: string | null;
  tableLabel: string | null;
  entries: {
    qty: number;
    name: string;
    details: string[];
    options: string[];
    note: string | null;
  }[];
  printedAt: string | null;
  cancelled: boolean;
  needsVoidTicket: boolean;
};

/**
 * UMK-2385 RM6 (design 77): kitchen stations by category and one ticket per station, without prices. Dapur takes
 * Makanan, Bar takes Minuman; Kerupuk (category Lainnya) is in no station.
 */
describe('kitchen tickets (UMK-2385 RM6)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const post = (auth: string, url: string, body: object = {}, key?: string) => {
    const r = http().post(url).set('Authorization', auth);
    if (key) r.set('Idempotency-Key', key);
    return r.send(body);
  };
  const put = (auth: string, url: string, body: object) =>
    http().put(url).set('Authorization', auth).send(body);
  const patch = (auth: string, url: string, body: object) =>
    http().patch(url).set('Authorization', auth).send(body);
  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);

  async function shop() {
    const s = await createStore();
    const category = async (name: string) =>
      (
        (await post(s.auth, '/catalog/categories', { name }).expect(201))
          .body as { id: string }
      ).id;
    const makanan = await category('Makanan');
    const minuman = await category('Minuman');
    const lainnya = await category('Lainnya');
    const product = async (
      categoryId: string,
      name: string,
      body: Record<string, unknown> = {},
    ) =>
      (
        (
          await post(s.auth, '/catalog/products', {
            categoryId,
            name,
            sellingPrice: 10_000,
            type: 'non_stock',
            ...body,
          }).expect(201)
        ).body as { id: string }
      ).id;
    const roti = await product(makanan, 'Roti bakar');
    const nasi = await product(makanan, 'Nasi putih');
    const ayam = await product(makanan, 'Ayam goreng');
    const kopi = await product(minuman, 'Es Kopi Susu');
    const esTeh = await product(minuman, 'Es teh');
    const tehHangat = await product(minuman, 'Teh hangat');
    const kerupuk = await product(lainnya, 'Kerupuk');
    const paket = await product(makanan, 'Paket Hemat A', {
      type: 'bundle',
      sellingPrice: 28_000,
    });
    await put(s.auth, `/catalog/products/${paket}/bundle-items`, {
      items: [{ productId: nasi }, { productId: ayam }],
    }).expect(200);
    const slot = await post(s.auth, '/catalog/option-groups', {
      name: 'Minuman',
      minSelect: 1,
      options: [
        { name: 'Es teh', productId: esTeh },
        { name: 'Teh hangat', productId: tehHangat },
      ],
    }).expect(201);
    await put(s.auth, `/catalog/products/${paket}/option-groups`, {
      groupIds: [slot.body.id],
    }).expect(200);
    const manis = await post(s.auth, '/catalog/option-groups', {
      name: 'Level manis',
      minSelect: 1,
      options: [{ name: 'Normal' }, { name: 'Kurang manis' }],
    }).expect(201);
    await put(s.auth, `/catalog/products/${kopi}/option-groups`, {
      groupIds: [manis.body.id],
    }).expect(200);

    const dapur = await post(s.auth, '/kitchen/stations', {
      name: 'Dapur',
      categoryIds: [makanan],
    }).expect(201);
    await post(s.auth, '/kitchen/stations', {
      name: 'Bar',
      categoryIds: [minuman],
    }).expect(201);
    expect(dapur.body.stations).toHaveLength(1);
    await put(s.auth, '/restaurant/settings', { enabled: true }).expect(200);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const opt = (
      g: { body: { options: { id: string; name: string }[] } },
      n: string,
    ) => g.body.options.find((o) => o.name === n)!.id;
    return {
      ...s,
      makanan,
      minuman,
      lainnya,
      roti,
      kopi,
      kerupuk,
      paket,
      esTehOpt: opt(slot, 'Es teh'),
      normalOpt: opt(manis, 'Normal'),
    };
  }

  it('splits a sale into one ticket per station, a paket by its items, without prices', async () => {
    const s = await shop();
    const stations = await get(s.auth, '/kitchen/stations').expect(200);
    expect(stations.body.unroutedCategories).toEqual([
      { id: s.lainnya, name: 'Lainnya' },
    ]);
    const sale = await post(
      s.auth,
      '/sales',
      {
        lines: [
          { productId: s.roti, qty: 2, note: 'tanpa mentega' },
          { productId: s.paket, qty: 1, options: [s.esTehOpt] },
          {
            productId: s.kopi,
            qty: 1,
            options: [s.normalOpt],
            note: 'tanpa es',
          },
          { productId: s.kerupuk, qty: 1 },
        ],
        paid: 70_000,
        orderType: 'takeaway',
        tableLabel: 'Bu Rina',
      },
      randomUUID(),
    ).expect(201);
    const r = await get(
      s.auth,
      `/sales/${sale.body.id}/kitchen-tickets`,
    ).expect(200);
    expect(r.body.enabled).toBe(true);
    const tickets = r.body.tickets as Ticket[];
    expect(tickets.map((t) => t.stationName)).toEqual(['Dapur', 'Bar']);
    const [dapur, bar] = tickets;
    expect(dapur).toMatchObject({
      queueLabel: 'A-001',
      orderLabel: 'Bungkus',
      tableLabel: 'Bu Rina',
      printedAt: null,
      cancelled: false,
    });
    expect(dapur.entries).toEqual([
      {
        qty: 1,
        name: 'Paket Hemat A',
        details: ['Nasi putih', 'Ayam goreng'],
        options: [],
        note: null,
      },
      {
        qty: 2,
        name: 'Roti bakar',
        details: [],
        options: [],
        note: 'tanpa mentega',
      },
    ]);
    expect(bar.entries).toEqual([
      {
        qty: 1,
        name: 'Es Kopi Susu',
        details: [],
        options: ['Normal'],
        note: 'tanpa es',
      },
      {
        qty: 1,
        name: 'Es teh (dari Paket Hemat A)',
        details: [],
        options: [],
        note: null,
      },
    ]);
    // No price, no customer anywhere on a ticket.
    expect(JSON.stringify(tickets)).not.toMatch(/price|total|member/i);

    // The device printed Dapur; Bar stays "Belum tercetak". Printing again only moves the time.
    const printed = await post(
      s.auth,
      `/sales/${sale.body.id}/kitchen-tickets/${dapur.stationId}/printed`,
    ).expect(200);
    const after = printed.body.tickets as Ticket[];
    expect(after[0].printedAt).not.toBeNull();
    expect(after[1].printedAt).toBeNull();
    await post(
      s.auth,
      `/sales/${sale.body.id}/kitchen-tickets/${dapur.stationId}/printed`,
    ).expect(200);
    await post(
      s.auth,
      `/sales/${sale.body.id}/kitchen-tickets/${dapur.stationId}/printed`,
      { kind: 'void' },
    ).expect(422);

    // A void asks a "BATAL" ticket from the station that printed, once.
    await http()
      .put('/void-pin')
      .set('Authorization', s.freshAuth)
      .send({ pin: OWNER_PIN })
      .expect(200);
    await post(
      s.auth,
      `/sales/${sale.body.id}/void`,
      {
        reasonCode: 'customer_cancelled',
        approverId: s.userId,
        pin: OWNER_PIN,
      },
      randomUUID(),
    ).expect(201);
    const voided = (
      await get(s.auth, `/sales/${sale.body.id}/kitchen-tickets`).expect(200)
    ).body.tickets as Ticket[];
    expect(voided.map((t) => [t.cancelled, t.needsVoidTicket])).toEqual([
      [true, true],
      [true, false],
    ]);
    const batal = await post(
      s.auth,
      `/sales/${sale.body.id}/kitchen-tickets/${dapur.stationId}/printed`,
      { kind: 'void' },
    ).expect(200);
    expect((batal.body.tickets as Ticket[])[0].needsVoidTicket).toBe(false);
  });

  it('keeps stations to the store and one station per category; only catalog.manage changes them', async () => {
    const s = await shop();
    const { stations } = (await get(s.auth, '/kitchen/stations').expect(200))
      .body as { stations: { id: string; name: string }[] };
    const bar = stations.find((x) => x.name === 'Bar')!;
    await post(s.auth, '/kitchen/stations', {
      name: 'Grill',
      categoryIds: [s.makanan],
    }).expect(409);
    await post(s.auth, '/kitchen/stations', { name: 'bar' }).expect(409);
    await post(s.auth, '/kitchen/stations', { name: '' }).expect(422);

    const c = await createCashier(app, s, ['sales.create']);
    await get(c.auth, '/kitchen/stations').expect(200);
    await post(c.auth, '/kitchen/stations', { name: 'Grill' }).expect(403);

    const b = await createStore();
    await patch(b.auth, `/kitchen/stations/${bar.id}`, {
      name: 'Punya B',
    }).expect(404);
    await http()
      .delete(`/kitchen/stations/${bar.id}`)
      .set('Authorization', b.auth)
      .expect(404);
    await post(b.auth, '/kitchen/stations', {
      name: 'Dapur',
      categoryIds: [s.makanan],
    }).expect(422);
    const theirs = await get(b.auth, '/kitchen/stations').expect(200);
    expect(theirs.body.stations).toEqual([]);

    // Store B cannot read store A's tickets.
    const sale = await post(
      s.auth,
      '/sales',
      { lines: [{ productId: s.roti, qty: 1 }], paid: 10_000 },
      randomUUID(),
    ).expect(201);
    await get(b.auth, `/sales/${sale.body.id}/kitchen-tickets`).expect(404);
    await post(
      b.auth,
      `/sales/${sale.body.id}/kitchen-tickets/${bar.id}/printed`,
    ).expect(404);

    // Moving Minuman to a renamed station; deleting it leaves Minuman unrouted.
    const moved = await patch(s.auth, `/kitchen/stations/${bar.id}`, {
      name: 'Bar kopi',
      categoryIds: [s.minuman],
    }).expect(200);
    expect(
      (moved.body.stations as { name: string }[]).map((x) => x.name),
    ).toEqual(['Dapur', 'Bar kopi']);
    const left = await http()
      .delete(`/kitchen/stations/${bar.id}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(
      (left.body.unroutedCategories as { name: string }[]).map((x) => x.name),
    ).toEqual(['Lainnya', 'Minuman']);

    // At most MAX_STATIONS stations per store.
    for (let i = 1; i < MAX_STATIONS; i++)
      await post(s.auth, '/kitchen/stations', { name: `Station ${i}` }).expect(
        201,
      );
    await post(s.auth, '/kitchen/stations', { name: 'Satu lagi' }).expect(422);
  });
});
