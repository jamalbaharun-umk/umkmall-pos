import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';

type Store = Awaited<ReturnType<typeof createStore>>;
type Row = { id: string };

/** Server paging of suppliers, vouchers and stock counts (design 71): pages, search, limits, one store only. */
describe('list paging (design 71)', () => {
  let app: INestApplication;
  let a: Store;
  let b: Store;
  const http = () => request(app.getHttpServer());
  const get = (store: Store, path: string) =>
    http().get(path).set('Authorization', store.auth);
  const ids = (res: { body: unknown }) =>
    (res.body as { data: Row[] }).data.map((r) => r.id);

  beforeAll(async () => {
    app = await createApp();
    a = await createStore();
    b = await createStore();
  });
  afterAll(async () => {
    await app.close();
  });

  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', {
      timeZone: 'Asia/Jakarta',
    });

  it('pages suppliers by name and searches name or phone', async () => {
    const made: string[] = [];
    for (const [name, phone] of [
      ['Agen Beras', '081200000001'],
      ['Buana Minyak', '081200000002'],
      ['Cahaya Gula', '081299999999'],
    ])
      made.push(
        (
          await http()
            .post('/suppliers')
            .set('Authorization', a.auth)
            .send({ name, phone })
            .expect(201)
        ).body.id,
      );
    const first = await get(a, '/suppliers?page=1&perPage=2').expect(200);
    expect(first.body).toMatchObject({ total: 3, page: 1, perPage: 2 });
    expect(ids(first)).toEqual(made.slice(0, 2));
    expect(
      ids(await get(a, '/suppliers?page=2&perPage=2').expect(200)),
    ).toEqual([made[2]]);
    expect(ids(await get(a, '/suppliers?page=1&q=minyak').expect(200))).toEqual(
      [made[1]],
    );
    expect(ids(await get(a, '/suppliers?page=1&q=9999').expect(200))).toEqual([
      made[2],
    ]);
    // A % in the search is a letter, not a wildcard.
    expect(
      (await get(a, '/suppliers?page=1&q=%25').expect(200)).body.total,
    ).toBe(0);
    // Without page: the whole list, as the purchase form's picker reads it.
    expect(ids(await get(a, '/suppliers').expect(200))).toEqual(made);
    await get(a, '/suppliers?page=1&perPage=101').expect(422);
    await get(a, '/suppliers?page=0').expect(422);
    expect((await get(b, '/suppliers?page=1').expect(200)).body.total).toBe(0);
  });

  it('pages vouchers newest first and searches name or code', async () => {
    const made: string[] = [];
    for (const [name, code] of [
      ['Hemat Pagi', 'PAGI10'],
      ['Gajian', 'GAJIAN'],
      ['Akhir Pekan', 'WEEKEND'],
    ])
      made.push(
        (
          await http()
            .post('/vouchers')
            .set('Authorization', a.auth)
            .send({
              name,
              code,
              type: 'flat',
              nominal: 1000,
              kuota: 5,
              startDate: day(-1),
              expired: day(1),
            })
            .expect(201)
        ).body.id,
      );
    const first = await get(a, '/vouchers?page=1&perPage=2').expect(200);
    expect(first.body).toMatchObject({ total: 3, page: 1, perPage: 2 });
    expect(ids(first)).toEqual([made[2], made[1]]);
    expect(ids(await get(a, '/vouchers?page=2&perPage=2').expect(200))).toEqual(
      [made[0]],
    );
    expect(ids(await get(a, '/vouchers?page=1&q=gajian').expect(200))).toEqual([
      made[1],
    ]);
    expect(ids(await get(a, '/vouchers?page=1&q=pagi1').expect(200))).toEqual([
      made[0],
    ]);
    expect((await get(a, '/vouchers').expect(200)).body.data).toHaveLength(3);
    await get(a, '/vouchers?page=1&perPage=101').expect(422);
    expect((await get(b, '/vouchers?page=1').expect(200)).body.total).toBe(0);
  });

  it('pages stock counts newest first and filters by status', async () => {
    const cat = await http()
      .post('/catalog/categories')
      .set('Authorization', a.auth)
      .send({ name: 'Sembako' })
      .expect(201);
    const product = await http()
      .post('/catalog/products')
      .set('Authorization', a.auth)
      .send({
        categoryId: cat.body.id,
        name: 'Beras 5 kg',
        costPrice: 60000,
        sellingPrice: 70000,
      })
      .expect(201);
    const made: string[] = [];
    for (let i = 0; i < 3; i++)
      made.push(
        (
          await http()
            .post('/stock-opnames')
            .set('Authorization', a.auth)
            .send({ lines: [{ productId: product.body.id, countedQty: i }] })
            .expect(201)
        ).body.id,
      );
    const first = await get(a, '/stock-opnames?perPage=2').expect(200);
    expect(first.body).toMatchObject({ total: 3, page: 1, perPage: 2 });
    expect(ids(first)).toEqual([made[2], made[1]]);
    expect(
      ids(await get(a, '/stock-opnames?perPage=2&page=2').expect(200)),
    ).toEqual([made[0]]);
    expect(
      (await get(a, '/stock-opnames?status=draft').expect(200)).body.total,
    ).toBe(3);
    expect(
      (await get(a, '/stock-opnames?status=approved').expect(200)).body.total,
    ).toBe(0);
    expect(
      (await get(a, `/stock-opnames?from=${day(0)}&to=${day(0)}`).expect(200))
        .body.total,
    ).toBe(3);
    for (const bad of [
      '?perPage=101',
      '?status=x',
      `?from=${day(1)}&to=${day(0)}`,
    ])
      await get(a, `/stock-opnames${bad}`).expect(422);
    expect((await get(b, '/stock-opnames').expect(200)).body.total).toBe(0);
  });
  it('pages categories by name and searches the name', async () => {
    const c = await createStore();
    const made: string[] = [];
    for (const name of ['Bumbu', 'Makanan', 'Minuman'])
      made.push(
        (
          await http()
            .post('/catalog/categories')
            .set('Authorization', c.auth)
            .send({ name })
            .expect(201)
        ).body.id,
      );
    const first = await get(c, '/catalog/categories?page=1&perPage=2').expect(
      200,
    );
    expect(first.body).toMatchObject({ total: 3, page: 1, perPage: 2 });
    expect(ids(first)).toEqual(made.slice(0, 2));
    expect(
      ids(await get(c, '/catalog/categories?page=2&perPage=2').expect(200)),
    ).toEqual([made[2]]);
    expect(
      ids(await get(c, '/catalog/categories?page=1&q=minum').expect(200)),
    ).toEqual([made[2]]);
    expect(ids(await get(c, '/catalog/categories').expect(200))).toEqual(made);
    await get(c, '/catalog/categories?page=1&perPage=101').expect(422);
    // One category by id names a picker's value; another store gets 404.
    expect(
      (await get(c, `/catalog/categories/${made[1]}`).expect(200)).body,
    ).toEqual({ id: made[1], name: 'Makanan' });
    await get(b, `/catalog/categories/${made[1]}`).expect(404);
    await get(c, '/catalog/categories/bukan-id').expect(404);
    expect(
      (await get(b, '/catalog/categories?page=1&q=minum').expect(200)).body
        .total,
    ).toBe(0);
  });
});
