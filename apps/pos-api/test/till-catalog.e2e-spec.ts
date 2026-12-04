import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';

type Store = Awaited<ReturnType<typeof createStore>>;
type Page = {
  data: {
    id: string;
    name: string;
    isActive: boolean;
    variantGroupId: string | null;
  }[];
  total: number;
  categories?: { id: string; name: string; count: number }[];
};

// Plan 2026-12-04-001: the till finds every product. `active`, `ids`, `variantGroupId` and `facets=categories`.
describe('till catalog filters (plan 2026-12-04-001)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const post = (auth: string, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);
  const list = async (s: Store, query: string) =>
    (
      await http()
        .get(`/catalog/products?${query}`)
        .set('Authorization', s.auth)
        .expect(200)
    ).body as Page;
  const names = async (s: Store, query: string) =>
    (await list(s, query)).data.map((p) => p.name).sort();

  async function shop() {
    const s = await createStore();
    const category = async (name: string) =>
      (await post(s.auth, '/catalog/categories', { name }).expect(201)).body
        .id as string;
    const minuman = await category('Minuman');
    const makanan = await category('Makanan');
    const bahan = await category('Bahan');
    const product = async (
      categoryId: string,
      name: string,
      extra: object = {},
    ) =>
      (
        await post(s.auth, '/catalog/products', {
          categoryId,
          name,
          costPrice: 1_000,
          sellingPrice: 2_000,
          type: 'service',
          ...extra,
        }).expect(201)
      ).body.id as string;
    const teh = await product(minuman, 'Teh manis');
    const kopi = await product(minuman, 'Kopi hitam');
    const roti = await product(makanan, 'Roti bakar');
    const lama = await product(makanan, 'Roti lama', { isActive: false });
    const gula = await product(bahan, 'Gula', {
      type: 'ingredient',
      unit: 'g',
      sellingPrice: 10,
      costPrice: 5,
    });
    const group = await post(s.auth, '/catalog/variant-groups', {
      id: randomUUID(),
      categoryId: makanan,
      name: 'Kaos Polos',
      costPrice: 40_000,
      sizes: ['S', 'M'],
      colors: ['Hitam'],
      variants: [
        { size: 'S', color: 'Hitam', sellingPrice: 65_000 },
        { size: 'M', color: 'Hitam', sellingPrice: 65_000 },
      ],
    }).expect(201);
    return {
      s,
      minuman,
      makanan,
      bahan,
      teh,
      kopi,
      roti,
      lama,
      gula,
      groupId: group.body.id as string,
    };
  }

  it('lists only what is on sale with active=true, only what is switched off with active=false', async () => {
    const t = await shop();
    const on = await names(t.s, 'use=sale&active=true&perPage=100');
    expect(on).toContain('Roti bakar');
    expect(on).not.toContain('Roti lama');
    expect(on).not.toContain('Gula');
    expect(await names(t.s, 'use=sale&active=false')).toEqual(['Roti lama']);
    // without the filter both stay listed, as before
    expect(await names(t.s, 'use=sale&q=roti')).toEqual([
      'Roti bakar',
      'Roti lama',
    ]);
  });

  it('resolves products by ids, within the session store only', async () => {
    const a = await shop();
    const b = await shop();
    expect(
      await names(a.s, `ids=${a.teh},${a.roti},${a.teh}&use=sale&active=true`),
    ).toEqual(['Roti bakar', 'Teh manis']);
    // an inactive product named by id still answers only without the active filter
    expect(await names(a.s, `ids=${a.lama}&active=true`)).toEqual([]);
    expect(await names(a.s, `ids=${a.lama}`)).toEqual(['Roti lama']);
    // store B never sees store A's products by id
    const cross = await list(b.s, `ids=${a.teh},${a.roti}`);
    expect(cross.data).toEqual([]);
    expect(cross.total).toBe(0);
  });

  it('refuses a malformed ids list with 422', async () => {
    const t = await shop();
    for (const bad of ['nope', `${t.teh},x`, ',', ''])
      await http()
        .get(`/catalog/products?ids=${encodeURIComponent(bad)}`)
        .set('Authorization', t.s.auth)
        .expect(422);
    const many = Array.from({ length: 101 }, () => randomUUID()).join(',');
    await http()
      .get(`/catalog/products?ids=${many}`)
      .set('Authorization', t.s.auth)
      .expect(422);
  });

  it("lists one variant group's rows, never another store's group", async () => {
    const a = await shop();
    const b = await shop();
    const rows = await list(a.s, `variantGroupId=${a.groupId}&use=sale`);
    expect(rows.data).toHaveLength(2);
    expect(rows.data.every((p) => p.variantGroupId === a.groupId)).toBe(true);
    expect((await list(b.s, `variantGroupId=${a.groupId}`)).data).toEqual([]);
    await http()
      .get('/catalog/products?variantGroupId=nope')
      .set('Authorization', a.s.auth)
      .expect(422);
  });

  it('answers category counts that follow the search but not the chosen category', async () => {
    const t = await shop();
    const sale = await list(
      t.s,
      `use=sale&active=true&facets=categories&categoryId=${t.minuman}`,
    );
    // only the category's products are listed, but every category with something to sell is counted
    expect(sale.data.map((p) => p.name).sort()).toEqual([
      'Kopi hitam',
      'Teh manis',
    ]);
    expect(sale.categories).toEqual([
      { id: t.makanan, name: 'Makanan', count: 3 },
      { id: t.minuman, name: 'Minuman', count: 2 },
    ]);
    // the search narrows the counts; a category with no match is left out
    expect(
      (await list(t.s, 'use=sale&active=true&facets=categories&q=roti'))
        .categories,
    ).toEqual([{ id: t.makanan, name: 'Makanan', count: 1 }]);
    // no facets asked: no categories key
    expect((await list(t.s, 'use=sale')).categories).toBeUndefined();
    // another store's counts are its own
    const other = await shop();
    const counts = (await list(other.s, 'use=sale&facets=categories'))
      .categories!;
    expect(counts.map((c) => c.id).sort()).toEqual(
      [other.makanan, other.minuman].sort(),
    );
  });
});
