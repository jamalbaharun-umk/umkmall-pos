import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';

const OWNER_PIN = '135790';

/**
 * UMK-2385 RM4 (design 77) and RM1b: a paket of fixed items plus a choice slot, and an option that uses a product.
 * Paket Hemat A Rp28.000 = Nasi putih (cost Rp2.000, no stock) + Ayam goreng (stock, Rp7.000), slot "Minuman": Es teh
 * (stock, Rp1.000), Teh hangat (no stock, Rp1.500), Es jeruk +Rp2.000 (no stock, Rp3.000).
 */
describe('pakets and option products (UMK-2385 RM4, RM1b)', () => {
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
  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);
  const sell = (auth: string, body: object) =>
    post(auth, '/sales', body, randomUUID());
  const onHand = async (auth: string, id: string) =>
    (await get(auth, `/stock/products/${id}`).expect(200)).body
      .onHand as number;

  async function shop() {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Makanan',
    }).expect(201);
    const product = async (
      name: string,
      body: Record<string, unknown> = {},
    ): Promise<string> => {
      const r = await post(s.auth, '/catalog/products', {
        categoryId: cat.body.id,
        name,
        sellingPrice: 10_000,
        costPrice: 0,
        type: 'non_stock',
        ...body,
      }).expect(201);
      return (r.body as { id: string }).id;
    };
    const nasi = await product('Nasi putih', { costPrice: 2000 });
    const ayam = await product('Ayam goreng', { type: 'product' });
    const esTeh = await product('Es teh', { type: 'product' });
    const tehHangat = await product('Teh hangat', { costPrice: 1500 });
    const esJeruk = await product('Es jeruk', { costPrice: 3000 });
    await post(s.auth, '/stock/opening', {
      productId: ayam,
      qty: 10,
      unitCost: 7000,
    }).expect(201);
    await post(s.auth, '/stock/opening', {
      productId: esTeh,
      qty: 10,
      unitCost: 1000,
    }).expect(201);
    const paket = await product('Paket Hemat A', {
      type: 'bundle',
      sellingPrice: 28_000,
    });
    const items = await put(s.auth, `/catalog/products/${paket}/bundle-items`, {
      items: [{ productId: nasi }, { productId: ayam, qty: 1 }],
    }).expect(200);
    expect(items.body.items).toMatchObject([
      { name: 'Nasi putih', qty: 1 },
      { name: 'Ayam goreng', qty: 1 },
    ]);
    const slot = await post(s.auth, '/catalog/option-groups', {
      name: 'Minuman',
      minSelect: 1,
      maxSelect: 1,
      options: [
        { name: 'Es teh', productId: esTeh },
        { name: 'Teh hangat', productId: tehHangat },
        { name: 'Es jeruk', productId: esJeruk, price: 2000 },
      ],
    }).expect(201);
    await put(s.auth, `/catalog/products/${paket}/option-groups`, {
      groupIds: [slot.body.id],
    }).expect(200);
    // Design 74: a menu item's choices apply only while Mode restoran and its menu options are on.
    await put(s.auth, '/restaurant/settings', { enabled: true }).expect(200);
    await post(s.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const opt = (name: string) =>
      (slot.body.options as { id: string; name: string }[]).find(
        (o) => o.name === name,
      )!.id;
    return {
      ...s,
      cat: cat.body.id as string,
      nasi,
      ayam,
      esTeh,
      paket,
      opt,
    };
  }

  it('sells a paket at its price, draws its items and its slot, and gives them back on a void', async () => {
    const s = await shop();
    const sale = await sell(s.auth, {
      lines: [{ productId: s.paket, qty: 2, options: [s.opt('Es teh')] }],
      paid: 56_000,
    }).expect(201);
    expect(sale.body.total).toBe(56_000);
    expect(sale.body.lines[0]).toMatchObject({
      name: 'Paket Hemat A',
      unitPrice: 28_000,
      items: [
        { name: 'Nasi putih', qty: 2 },
        { name: 'Ayam goreng', qty: 2 },
      ],
      options: [{ groupName: 'Minuman', name: 'Es teh', price: 0 }],
      // Nasi 2 × 2.000 + ayam 2 × 7.000 + es teh 2 × 1.000.
      costTotal: 20_000,
    });
    expect(await onHand(s.auth, s.ayam)).toBe(8);
    expect(await onHand(s.auth, s.esTeh)).toBe(8);
    const receipt = await get(s.auth, `/sales/${sale.body.id}/receipt`).expect(
      200,
    );
    expect(receipt.body.lines[0].items).toEqual([
      { name: 'Nasi putih', qty: 2 },
      { name: 'Ayam goreng', qty: 2 },
    ]);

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
    expect(await onHand(s.auth, s.ayam)).toBe(10);
    expect(await onHand(s.auth, s.esTeh)).toBe(10);
  });

  it('adds a slot choice price, needs the slot filled, and counts a product sold alone and in a paket together', async () => {
    const s = await shop();
    const jeruk = await sell(s.auth, {
      lines: [{ productId: s.paket, qty: 1, options: [s.opt('Es jeruk')] }],
      paid: 30_000,
    }).expect(201);
    expect(jeruk.body).toMatchObject({ total: 30_000 });
    expect(jeruk.body.lines[0].costTotal).toBe(2000 + 7000 + 3000);

    const empty = await sell(s.auth, {
      lines: [{ productId: s.paket, qty: 1 }],
      paid: 28_000,
    }).expect(422);
    expect(empty.body.errors['lines.0.options']).toBe('Pilih Minuman');

    // 9 ayam left: 5 pakets and 5 ayam alone need 10.
    const short = await sell(s.auth, {
      lines: [
        { productId: s.paket, qty: 5, options: [s.opt('Teh hangat')] },
        { productId: s.ayam, qty: 5 },
      ],
      paid: 190_000,
    }).expect(422);
    expect(short.body.message).toBe('Stok Ayam goreng tidak cukup (sisa 9)');
    expect(await onHand(s.auth, s.ayam)).toBe(9);
  });

  it('keeps paket rules: a bundle only, no paket inside a paket, two choices per slot, own store only', async () => {
    const s = await shop();
    await put(s.auth, `/catalog/products/${s.ayam}/bundle-items`, {
      items: [{ productId: s.nasi }],
    }).expect(422);
    await put(s.auth, `/catalog/products/${s.paket}/bundle-items`, {
      items: [{ productId: s.paket }],
    }).expect(422);
    await put(s.auth, `/catalog/products/${s.paket}/bundle-items`, {
      items: [{ productId: s.nasi }, { productId: s.nasi }],
    }).expect(422);
    const one = await post(s.auth, '/catalog/option-groups', {
      name: 'Sambal',
      minSelect: 1,
      maxSelect: 1,
      options: [{ name: 'Sambal ijo' }],
    }).expect(201);
    const thin = await put(
      s.auth,
      `/catalog/products/${s.paket}/option-groups`,
      { groupIds: [one.body.id] },
    ).expect(422);
    expect(thin.body.errors['groupIds.0']).toBe(
      'Isi minimal dua pilihan di tiap slot paket',
    );
    await post(s.auth, '/catalog/option-groups', {
      name: 'Isi',
      options: [{ name: 'Paket', productId: s.paket }],
    }).expect(422);

    const b = await shop();
    await get(b.auth, `/catalog/products/${s.paket}/bundle-items`).expect(404);
    await put(b.auth, `/catalog/products/${s.paket}/bundle-items`, {
      items: [],
    }).expect(404);
    await put(b.auth, `/catalog/products/${b.paket}/bundle-items`, {
      items: [{ productId: s.nasi }],
    }).expect(422);
    await post(b.auth, '/catalog/option-groups', {
      name: 'Asing',
      options: [{ name: 'Nasi', productId: s.nasi }],
    }).expect(422);
  });

  it('draws the ingredient an option uses (RM1b)', async () => {
    const s = await shop();
    // The catalog asks every product for a selling price; an ingredient is never sold.
    const susuId: string = (
      await post(s.auth, '/catalog/products', {
        categoryId: s.cat,
        name: 'Susu oat',
        type: 'ingredient',
        unit: 'ML',
        sellingPrice: 1,
      }).expect(201)
    ).body.id;
    await post(s.auth, '/stock/opening', {
      productId: susuId,
      qty: 1000,
      unitCost: 50,
    }).expect(201);
    const kopi = await post(s.auth, '/catalog/products', {
      categoryId: s.cat,
      name: 'Es kopi',
      sellingPrice: 18_000,
      costPrice: 6000,
      type: 'non_stock',
    }).expect(201);
    const extra = await post(s.auth, '/catalog/option-groups', {
      name: 'Susu',
      options: [
        { name: 'Susu oat', price: 5000, productId: susuId, productQty: 30 },
      ],
    }).expect(201);
    await put(s.auth, `/catalog/products/${kopi.body.id}/option-groups`, {
      groupIds: [extra.body.id],
    }).expect(200);
    const sale = await sell(s.auth, {
      lines: [
        {
          productId: kopi.body.id,
          qty: 2,
          options: [extra.body.options[0].id],
        },
      ],
      paid: 46_000,
    }).expect(201);
    expect(sale.body.total).toBe(46_000);
    // Es kopi 2 × 6.000 + susu oat 60 ml × 50.
    expect(sale.body.lines[0].costTotal).toBe(12_000 + 3000);
    expect(await onHand(s.auth, susuId)).toBe(940);
  });
});
