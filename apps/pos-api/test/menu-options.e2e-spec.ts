import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { ADMIN_DATABASE_URL } from './support/env';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;
type Opt = { id: string; name: string; price: number; isActive: boolean };
type Group = { id: string; name: string; options: Opt[] };

/**
 * UMK-2385 RM1 and RM2: menu options shared by products ("Level pedas" pick 1, "Topping" pick 0 to 2) and a note per
 * sale line. Mie Ayam Rp15.000; Level 3 +Rp0, Level 5 +Rp1.000; Bakso +Rp4.000, Pangsit +Rp3.000.
 */
describe('menu options and line notes (UMK-2385)', () => {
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
  const del = (auth: string, url: string) =>
    http().delete(url).set('Authorization', auth);
  const get = (auth: string, url: string) =>
    http().get(url).set('Authorization', auth);
  const sell = (auth: string, body: object) =>
    http()
      .post('/sales')
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  const LEVEL = {
    name: 'Level pedas',
    minSelect: 1,
    maxSelect: 1,
    options: [
      { name: 'Level 0', price: 0 },
      { name: 'Level 3', price: 0 },
      { name: 'Level 5', price: 1000 },
    ],
  };
  const TOPPING = {
    name: 'Topping',
    minSelect: 0,
    maxSelect: 2,
    options: [
      { name: 'Bakso', price: 4000 },
      { name: 'Pangsit', price: 3000 },
      { name: 'Ceker', price: 3000 },
    ],
  };

  async function product(
    s: Store,
    categoryId: string,
    name: string,
    price: number,
  ) {
    const p = await post(s.auth, '/catalog/products', {
      categoryId,
      name,
      sellingPrice: price,
      costPrice: 8000,
      type: 'non_stock',
    }).expect(201);
    return p.body.id as string;
  }

  async function shop() {
    const s = await createStore();
    const cat = await post(s.auth, '/catalog/categories', {
      name: 'Makanan',
    }).expect(201);
    const mie = await product(s, cat.body.id, 'Mie Ayam', 15_000);
    const bakso = await product(s, cat.body.id, 'Bakso Urat', 18_000);
    const teh = await product(s, cat.body.id, 'Es Teh', 5000);
    const level = (
      await post(s.auth, '/catalog/option-groups', LEVEL).expect(201)
    ).body as Group;
    const topping = (
      await post(s.auth, '/catalog/option-groups', TOPPING).expect(201)
    ).body as Group;
    await put(s.auth, `/catalog/products/${mie}/option-groups`, {
      groupIds: [level.id, topping.id],
    }).expect(200);
    await put(s.auth, `/catalog/products/${bakso}/option-groups`, {
      groupIds: [level.id],
    }).expect(200);
    // Design 74: a menu item's choices apply only while Mode restoran and its menu options are on.
    await put(s.auth, '/restaurant/settings', { enabled: true }).expect(200);
    await post(s.auth, '/shifts/open', { openingCash: 100_000 }).expect(201);
    const opt = (g: Group, name: string) =>
      g.options.find((o) => o.name === name)!.id;
    return {
      ...s,
      categoryId: cat.body.id as string,
      mie,
      bakso,
      teh,
      level,
      topping,
      opt,
    };
  }

  describe('option groups', () => {
    it('creates, lists with product counts, edits the option list and deletes', async () => {
      const s = await shop();
      const list = await get(s.auth, '/catalog/option-groups').expect(200);
      expect(
        (list.body.groups as { name: string; productCount: number }[]).map(
          (g) => [g.name, g.productCount],
        ),
      ).toEqual([
        ['Level pedas', 2],
        ['Topping', 1],
      ]);
      // The till's map: each product's groups in the product's own order (UMK-2385 design 75).
      expect(list.body.products).toEqual({
        [s.mie]: [s.level.id, s.topping.id],
        [s.bakso]: [s.level.id],
      });
      const product = await get(
        s.auth,
        `/catalog/products/${s.mie}/option-groups`,
      ).expect(200);
      expect((product.body.groups as Group[]).map((g) => g.name)).toEqual([
        'Level pedas',
        'Topping',
      ]);

      // Rename Bakso, drop Ceker, add Telur, reorder; swapping names keeps ids.
      const [bakso, pangsit] = s.topping.options;
      const edited = await patch(
        s.auth,
        `/catalog/option-groups/${s.topping.id}`,
        {
          name: 'Topping',
          minSelect: 0,
          maxSelect: 2,
          options: [
            { id: pangsit.id, name: 'Bakso', price: 3000 },
            { id: bakso.id, name: 'Pangsit', price: 4000 },
            { name: 'Telur', price: 3500 },
          ],
        },
      ).expect(200);
      expect(
        (edited.body.options as Opt[]).map((o) => [o.name, o.price]),
      ).toEqual([
        ['Bakso', 3000],
        ['Pangsit', 4000],
        ['Telur', 3500],
      ]);
      expect(edited.body.options[0].id).toBe(pangsit.id);

      await del(s.auth, `/catalog/option-groups/${s.topping.id}`).expect(200);
      const after = await get(
        s.auth,
        `/catalog/products/${s.mie}/option-groups`,
      ).expect(200);
      expect((after.body.groups as Group[]).map((g) => g.name)).toEqual([
        'Level pedas',
      ]);
    });

    it('refuses a duplicate group name, min above max, max above the options, duplicate option names', async () => {
      const s = await shop();
      await post(s.auth, '/catalog/option-groups', {
        ...LEVEL,
        name: 'level PEDAS',
      }).expect(409);
      const r1 = await post(s.auth, '/catalog/option-groups', {
        ...LEVEL,
        name: 'A',
        minSelect: 2,
        maxSelect: 1,
      }).expect(422);
      expect(r1.body.errors.minSelect).toBeDefined();
      const r2 = await post(s.auth, '/catalog/option-groups', {
        ...LEVEL,
        name: 'B',
        maxSelect: 5,
      }).expect(422);
      expect(r2.body.errors.maxSelect).toBeDefined();
      await post(s.auth, '/catalog/option-groups', {
        name: 'C',
        options: [{ name: 'Susu' }, { name: 'susu' }],
      }).expect(422);
      await post(s.auth, '/catalog/option-groups', {
        name: 'D',
        options: [],
      }).expect(422);
    });

    it('needs catalog.manage to change groups; a cashier reads them', async () => {
      const s = await shop();
      const c = await createCashier(app, s, ['sales.create']);
      await get(c.auth, '/catalog/option-groups').expect(200);
      await post(c.auth, '/catalog/option-groups', {
        ...LEVEL,
        name: 'X',
      }).expect(403);
      await put(c.auth, `/catalog/products/${s.teh}/option-groups`, {
        groupIds: [],
      }).expect(403);
    });

    it('cross-tenant: store B gets 404 on store A groups and products, and cannot attach them', async () => {
      const a = await shop();
      const b = await shop();
      await get(b.auth, `/catalog/option-groups/${a.level.id}`).expect(404);
      await patch(b.auth, `/catalog/option-groups/${a.level.id}`, LEVEL).expect(
        404,
      );
      await del(b.auth, `/catalog/option-groups/${a.level.id}`).expect(404);
      await get(b.auth, `/catalog/products/${a.mie}/option-groups`).expect(404);
      await put(b.auth, `/catalog/products/${a.mie}/option-groups`, {
        groupIds: [],
      }).expect(404);
      const r = await put(b.auth, `/catalog/products/${b.teh}/option-groups`, {
        groupIds: [a.level.id],
      }).expect(422);
      expect(r.body.errors['groupIds.0']).toBeDefined();
      // An option id of store A in store B's group edit.
      await patch(b.auth, `/catalog/option-groups/${b.level.id}`, {
        ...LEVEL,
        options: [{ id: a.level.options[0].id, name: 'Level 0' }],
      }).expect(422);
      await get(a.auth, `/catalog/option-groups/${a.level.id}`).expect(200);
    });

    it('a malformed id answers 404', async () => {
      const s = await shop();
      await get(s.auth, '/catalog/option-groups/nope').expect(404);
    });
  });

  describe('selling with options and notes', () => {
    it('prices the line as unit price plus options, keeps the snapshot and the note on the receipt after edits', async () => {
      const s = await shop();
      const body = {
        lines: [
          {
            productId: s.mie,
            qty: 2,
            options: [s.opt(s.level, 'Level 5'), s.opt(s.topping, 'Bakso')],
            note: 'tanpa bawang',
          },
          { productId: s.mie, qty: 1, options: [s.opt(s.level, 'Level 0')] },
          { productId: s.teh, qty: 3 },
        ],
        paid: 100_000,
      };
      const quote = await post(s.auth, '/sales/quote', {
        lines: body.lines,
      }).expect(200);
      const sale = await sell(s.auth, body).expect(201);
      // (15.000 + 1.000 + 4.000) × 2 + 15.000 + 5.000 × 3 = 70.000
      expect(sale.body.total).toBe(70_000);
      expect(
        (quote.body.lines as { unitPrice: number }[]).map((l) => l.unitPrice),
      ).toEqual([20_000, 15_000, 5000]);
      expect(quote.body.lines[0].optionsPrice).toBe(5000);
      expect(quote.body.lines[0].note).toBe('tanpa bawang');

      // The owner renames Level 5 and deletes the topping group: the receipt keeps what was sold.
      await patch(s.auth, `/catalog/option-groups/${s.level.id}`, {
        ...LEVEL,
        options: s.level.options.map((o) => ({
          id: o.id,
          name: `${o.name} baru`,
          price: o.price,
        })),
      }).expect(200);
      await del(s.auth, `/catalog/option-groups/${s.topping.id}`).expect(200);

      const receipt = await get(
        s.auth,
        `/sales/${sale.body.id}/receipt`,
      ).expect(200);
      const lines = receipt.body.lines as {
        name: string;
        unitPrice: number;
        note: string | null;
        options: { groupName: string; name: string; price: number }[];
      }[];
      const levelFive = lines.find((l) => l.unitPrice === 20_000)!;
      expect(levelFive.note).toBe('tanpa bawang');
      expect(levelFive.options).toEqual([
        { groupName: 'Level pedas', name: 'Level 5', price: 1000 },
        { groupName: 'Topping', name: 'Bakso', price: 4000 },
      ]);
      const plain = lines.find((l) => l.unitPrice === 15_000)!;
      expect(plain.options).toEqual([
        { groupName: 'Level pedas', name: 'Level 0', price: 0 },
      ]);
      expect(plain.note).toBeNull();
      expect(lines.find((l) => l.name === 'Es Teh')!.options).toEqual([]);
    });

    it('does not ask for choices while Pilihan menu is off (design 74), still takes ones sent, and keeps them for later', async () => {
      const s = await shop();
      await put(s.auth, '/restaurant/settings', { menuOptions: false }).expect(
        200,
      );
      // Level pedas is required, but the till does not ask while the switch is off.
      await sell(s.auth, {
        lines: [{ productId: s.mie, qty: 1 }],
        paid: 50_000,
      }).expect(201);
      // A sale rung up offline while the switch was on keeps its choice and its price, never refused from the outbox.
      const sent = await sell(s.auth, {
        lines: [
          { productId: s.mie, qty: 1, options: [s.opt(s.level, 'Level 5')] },
        ],
        paid: 50_000,
      }).expect(201);
      expect(sent.body.total).toBe(16_000);
      // The groups are kept: on again, the choice is required again.
      await put(s.auth, '/restaurant/settings', { menuOptions: true }).expect(
        200,
      );
      await sell(s.auth, {
        lines: [{ productId: s.mie, qty: 1 }],
        paid: 50_000,
      }).expect(422);
    });

    it('refuses a required group left empty, too many choices, foreign or inactive options, options on a dus', async () => {
      const s = await shop();
      const r1 = await sell(s.auth, {
        lines: [{ productId: s.mie, qty: 1 }],
        paid: 50_000,
      }).expect(422);
      expect(r1.body.errors['lines.0.options']).toBe('Pilih Level pedas');
      const r2 = await sell(s.auth, {
        lines: [
          {
            productId: s.mie,
            qty: 1,
            options: [
              s.opt(s.level, 'Level 0'),
              s.opt(s.topping, 'Bakso'),
              s.opt(s.topping, 'Pangsit'),
              s.opt(s.topping, 'Ceker'),
            ],
          },
        ],
        paid: 50_000,
      }).expect(422);
      expect(r2.body.errors['lines.0.options']).toBe(
        'Pilih paling banyak 2 Topping',
      );
      // A topping on Bakso Urat, whose only group is Level pedas.
      await sell(s.auth, {
        lines: [
          {
            productId: s.bakso,
            qty: 1,
            options: [s.opt(s.level, 'Level 0'), s.opt(s.topping, 'Bakso')],
          },
        ],
        paid: 50_000,
      }).expect(422);
      // Options on a product without groups.
      await sell(s.auth, {
        lines: [
          { productId: s.teh, qty: 1, options: [s.opt(s.level, 'Level 0')] },
        ],
        paid: 50_000,
      }).expect(422);
      // Store B's option.
      const b = await shop();
      await sell(s.auth, {
        lines: [
          { productId: s.mie, qty: 1, options: [b.opt(b.level, 'Level 0')] },
        ],
        paid: 50_000,
      }).expect(422);
      // An option switched off (sold out today).
      await patch(s.auth, `/catalog/option-groups/${s.level.id}`, {
        ...LEVEL,
        options: s.level.options.map((o) => ({
          id: o.id,
          name: o.name,
          price: o.price,
          isActive: o.name !== 'Level 5',
        })),
      }).expect(200);
      const r3 = await sell(s.auth, {
        lines: [
          { productId: s.mie, qty: 1, options: [s.opt(s.level, 'Level 5')] },
        ],
        paid: 50_000,
      }).expect(422);
      expect(r3.body.errors['lines.0.options']).toBe(
        'Pilihan Level pedas sedang tidak tersedia',
      );
      // A dus of a product with options.
      await patch(s.auth, `/catalog/products/${s.teh}`, {
        units: [{ name: 'dus', unitQty: 12, price: 50_000 }],
      }).expect(200);
      await put(s.auth, `/catalog/products/${s.teh}/option-groups`, {
        groupIds: [s.topping.id],
      }).expect(200);
      const r4 = await sell(s.auth, {
        lines: [
          {
            productId: s.teh,
            qty: 1,
            unit: 'dus',
            options: [s.opt(s.topping, 'Bakso')],
          },
        ],
        paid: 100_000,
      }).expect(422);
      expect(r4.body.errors['lines.0.options']).toBe(
        'Pilihan menu hanya untuk satuan dasar',
      );
      expect(
        Number(
          (
            await admin<
              { n: string }[]
            >`select count(*) as n from pos.sales where tenant_id = ${s.tenantId}`
          )[0].n,
        ),
      ).toBe(0);
    });

    it('takes two lines of one product with different options or notes, refuses identical ones', async () => {
      const s = await shop();
      const l0 = s.opt(s.level, 'Level 0');
      const l3 = s.opt(s.level, 'Level 3');
      await sell(s.auth, {
        lines: [
          { productId: s.mie, qty: 1, options: [l0] },
          { productId: s.mie, qty: 1, options: [l3] },
          { productId: s.mie, qty: 1, options: [l3], note: 'kuah pisah' },
        ],
        paid: 50_000,
      }).expect(201);
      const r = await sell(s.auth, {
        lines: [
          { productId: s.mie, qty: 1, options: [l0] },
          { productId: s.mie, qty: 1, options: [l0] },
        ],
        paid: 50_000,
      }).expect(422);
      expect(r.body.message).toBe('Satu produk dan satuan cukup satu baris');
    });

    it('refuses a note above 100 characters and treats a blank note as none', async () => {
      const s = await shop();
      await sell(s.auth, {
        lines: [{ productId: s.teh, qty: 1, note: 'x'.repeat(101) }],
        paid: 5000,
      }).expect(422);
      const ok = await sell(s.auth, {
        lines: [{ productId: s.teh, qty: 1, note: '   ' }],
        paid: 5000,
      }).expect(201);
      const receipt = await get(s.auth, `/sales/${ok.body.id}/receipt`).expect(
        200,
      );
      expect(receipt.body.lines[0].note).toBeNull();
    });
  });
});
