import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;
type Variant = {
  productId: string;
  name: string;
  size: string | null;
  color: string | null;
  sellingPrice: number;
  stock: number | null;
};
type Group = {
  id: string;
  sizes: string[];
  colors: string[];
  variants: Variant[];
};

// UMK-2163 design 65: sizes × colours, each combination a product of its own.
describe('product variants (UMK-2163)', () => {
  let app: INestApplication;
  let a: Store;
  let b: Store;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
    a = await createStore();
    b = await createStore();
  });
  afterAll(async () => {
    await app.close();
  });

  const post = (auth: string, url: string, body: object) =>
    http().post(url).set('Authorization', auth).send(body);

  async function category(store: Store) {
    const res = await post(store.auth, '/catalog/categories', {
      name: `Pakaian ${Math.random()}`,
    }).expect(201);
    return res.body.id as string;
  }

  /** Kaos Polos: S, M × Hitam, Putih at Rp65.000, stock 10, 12, 7, 0. */
  async function kaos(store: Store, id = randomUUID()) {
    const categoryId = await category(store);
    const body = {
      id,
      categoryId,
      name: 'Kaos Polos',
      costPrice: 40_000,
      sizes: ['S', 'M'],
      colors: ['Hitam', 'Putih'],
      variants: [
        { size: 'S', color: 'Hitam', sellingPrice: 65_000, stock: 10 },
        { size: 'm', color: 'hitam', sellingPrice: 65_000, stock: 12 },
        { size: 'S', color: 'Putih', sellingPrice: 65_000, stock: 7 },
        { size: 'M', color: 'Putih', sellingPrice: 70_000 },
      ],
    };
    const res = await post(store.auth, '/catalog/variant-groups', body).expect(
      201,
    );
    return { group: res.body as Group, body, categoryId };
  }

  it('makes one product per combination, with its own price and opening stock, in the owner order', async () => {
    const { group } = await kaos(a);
    expect(
      group.variants.map((v) => [v.name, v.sellingPrice, v.stock]),
    ).toEqual([
      ['Kaos Polos Hitam S', 65_000, 10],
      ['Kaos Polos Hitam M', 65_000, 12],
      ['Kaos Polos Putih S', 65_000, 7],
      ['Kaos Polos Putih M', 70_000, 0],
    ]);
    // The option's own spelling, whatever case the line was sent in.
    expect(group.variants[1]).toMatchObject({ size: 'M', color: 'Hitam' });
    const list = await http()
      .get(`/catalog/products?q=${encodeURIComponent('kaos hitam')}`)
      .set('Authorization', a.auth)
      .expect(200);
    const found = list.body.data as {
      name: string;
      variantGroupId: string;
      variantSize: string;
      variantGroupName: string;
      stock: number;
    }[];
    expect(found.map((p) => p.name).sort()).toEqual([
      'Kaos Polos Hitam M',
      'Kaos Polos Hitam S',
    ]);
    expect(found.every((p) => p.variantGroupId === group.id)).toBe(true);
    expect(found[0]).toMatchObject({ variantGroupName: 'Kaos Polos' });
  });

  it('answers the first result when the same draft is sent again, and never makes a second set', async () => {
    const { group, body } = await kaos(a);
    const again = await post(a.auth, '/catalog/variant-groups', body).expect(
      201,
    );
    expect((again.body as Group).variants.map((v) => v.productId)).toEqual(
      group.variants.map((v) => v.productId),
    );
  });

  it('refuses a list that does not match the options, and more than 100 combinations', async () => {
    const categoryId = await category(a);
    const base = { id: randomUUID(), categoryId, name: 'Celana' };
    const missing = await post(a.auth, '/catalog/variant-groups', {
      ...base,
      sizes: ['S', 'M'],
      variants: [{ size: 'S', sellingPrice: 1000 }],
    }).expect(422);
    expect(missing.body.errors).toHaveProperty('variants');
    await post(a.auth, '/catalog/variant-groups', {
      ...base,
      sizes: ['S'],
      variants: [
        { size: 'S', sellingPrice: 1000 },
        { size: 's', sellingPrice: 1000 },
      ],
    }).expect(422);
    await post(a.auth, '/catalog/variant-groups', {
      ...base,
      sizes: ['S'],
      variants: [{ size: 'S', color: 'Merah', sellingPrice: 1000 }],
    }).expect(422);
    const sizes = Array.from({ length: 11 }, (_, i) => `U${i}`);
    const colors = Array.from({ length: 10 }, (_, i) => `W${i}`);
    const many = await post(a.auth, '/catalog/variant-groups', {
      ...base,
      sizes,
      colors,
      variants: [{ size: 'U0', color: 'W0', sellingPrice: 1000 }],
    }).expect(422);
    expect(many.body.errors.variants).toContain('100');
    await post(a.auth, '/catalog/variant-groups', {
      ...base,
      costPrice: 5000,
      sizes: ['S'],
      variants: [{ size: 'S', sellingPrice: 1000 }],
    }).expect(422);
  });

  it('adds a size later: only the new combinations are made', async () => {
    const { group } = await kaos(a);
    const res = await post(
      a.auth,
      `/catalog/variant-groups/${group.id}/variants`,
      {
        sizes: ['XL'],
        variants: [
          { size: 'XL', color: 'Hitam', sellingPrice: 75_000, stock: 3 },
          { size: 'XL', color: 'Putih', sellingPrice: 75_000 },
        ],
      },
    ).expect(201);
    const after = res.body as Group;
    expect(after.sizes).toEqual(['S', 'M', 'XL']);
    expect(after.variants.map((v) => v.name)).toEqual([
      'Kaos Polos Hitam S',
      'Kaos Polos Hitam M',
      'Kaos Polos Hitam XL',
      'Kaos Polos Putih S',
      'Kaos Polos Putih M',
      'Kaos Polos Putih XL',
    ]);
    // An existing combination again, or a colour list on top: refused.
    await post(a.auth, `/catalog/variant-groups/${group.id}/variants`, {
      sizes: ['S'],
      variants: [{ size: 'S', color: 'Hitam', sellingPrice: 1000 }],
    }).expect(422);
  });

  it('adds a size after one variant was deleted: the deleted combination is not asked for again', async () => {
    const { group } = await kaos(a);
    const gone = group.variants.find(
      (v) => v.size === 'S' && v.color === 'Putih',
    )!;
    await http()
      .delete(`/catalog/products/${gone.productId}`)
      .set('Authorization', a.auth)
      .expect(204);
    const res = await post(
      a.auth,
      `/catalog/variant-groups/${group.id}/variants`,
      {
        sizes: ['L'],
        variants: [
          { size: 'L', color: 'Hitam', sellingPrice: 65_000 },
          { size: 'L', color: 'Putih', sellingPrice: 65_000 },
        ],
      },
    ).expect(201);
    expect((res.body as Group).variants.map((v) => v.name)).toEqual([
      'Kaos Polos Hitam S',
      'Kaos Polos Hitam M',
      'Kaos Polos Hitam L',
      'Kaos Polos Putih M',
      'Kaos Polos Putih L',
    ]);
  });

  it('changes one variant: its price, and its stock as a counted correction', async () => {
    const { group } = await kaos(a);
    const v = group.variants[0];
    const res = await http()
      .patch(`/catalog/variant-groups/${group.id}/variants/${v.productId}`)
      .set('Authorization', a.auth)
      .send({ sellingPrice: 60_000, stock: 4 })
      .expect(200);
    expect((res.body as Group).variants[0]).toMatchObject({
      sellingPrice: 60_000,
      stock: 4,
    });
    const up = await http()
      .patch(
        `/catalog/variant-groups/${group.id}/variants/${group.variants[3].productId}`,
      )
      .set('Authorization', a.auth)
      .send({ stock: 5 })
      .expect(200);
    expect((up.body as Group).variants[3].stock).toBe(5);
  });

  it('sells a variant like any product: its own stock goes down', async () => {
    const store = await createStore();
    const { group } = await kaos(store);
    await post(store.auth, '/shifts/open', { openingCash: 0 }).expect(201);
    const v = group.variants[0];
    await http()
      .post('/sales')
      .set('Authorization', store.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ productId: v.productId, qty: 2 }], paid: 130_000 })
      .expect(201);
    const after = await http()
      .get(`/catalog/variant-groups/${group.id}`)
      .set('Authorization', store.auth)
      .expect(200);
    expect((after.body as Group).variants.map((x) => x.stock)).toEqual([
      8, 12, 7, 0,
    ]);
  });

  it('lets a cashier read a group for the picker but not change one', async () => {
    const { group, body } = await kaos(a);
    const { auth } = await createCashier(app, a);
    await http()
      .get(`/catalog/variant-groups/${group.id}`)
      .set('Authorization', auth)
      .expect(200);
    await post(auth, '/catalog/variant-groups', {
      ...body,
      id: randomUUID(),
    }).expect(403);
    await http()
      .patch(
        `/catalog/variant-groups/${group.id}/variants/${group.variants[0].productId}`,
      )
      .set('Authorization', auth)
      .send({ sellingPrice: 1000 })
      .expect(403);
  });

  it("gives store B a 404 on store A's group for read, add and update, and refuses A's draft id", async () => {
    const { group, body } = await kaos(a);
    await http()
      .get(`/catalog/variant-groups/${group.id}`)
      .set('Authorization', b.auth)
      .expect(404);
    await post(b.auth, `/catalog/variant-groups/${group.id}/variants`, {
      sizes: ['XL'],
      variants: [
        { size: 'XL', color: 'Hitam', sellingPrice: 1000 },
        { size: 'XL', color: 'Putih', sellingPrice: 1000 },
      ],
    }).expect(404);
    await http()
      .patch(
        `/catalog/variant-groups/${group.id}/variants/${group.variants[0].productId}`,
      )
      .set('Authorization', b.auth)
      .send({ sellingPrice: 1000 })
      .expect(404);
    const bCategory = await category(b);
    await post(b.auth, '/catalog/variant-groups', {
      ...body,
      categoryId: bCategory,
    }).expect(409);
    await http()
      .get('/catalog/variant-groups/not-a-uuid')
      .set('Authorization', a.auth)
      .expect(404);
  });

  it('answers 404 once every variant is deleted', async () => {
    const { group } = await kaos(a);
    for (const v of group.variants)
      await http()
        .delete(`/catalog/products/${v.productId}`)
        .set('Authorization', a.auth)
        .expect(204);
    await http()
      .get(`/catalog/variant-groups/${group.id}`)
      .set('Authorization', a.auth)
      .expect(404);
  });
});
