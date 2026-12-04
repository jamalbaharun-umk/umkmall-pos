import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';

// Persona retest pr252-02: products created at the same time in one store all get a generated SKU, none a 409.
describe('generated SKUs under parallel creates (pr252-02)', () => {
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

  it('gives every product and variant created at once its own SKU', async () => {
    const s = await createStore();
    const categoryId = (
      await post(s.auth, '/catalog/categories', { name: 'Minuman' }).expect(201)
    ).body.id as string;
    const products = Array.from({ length: 40 }, (_, i) =>
      post(s.auth, '/catalog/products', {
        categoryId,
        name: `Teh ${i}`,
        costPrice: 1_000,
        sellingPrice: 2_000,
        type: 'service',
      }),
    );
    const groups = Array.from({ length: 3 }, (_, i) =>
      post(s.auth, '/catalog/variant-groups', {
        id: randomUUID(),
        categoryId,
        name: `Teh Kemasan ${i}`,
        costPrice: 1_000,
        sizes: ['S', 'M'],
        colors: ['Hijau'],
        variants: [
          { size: 'S', color: 'Hijau', sellingPrice: 2_000 },
          { size: 'M', color: 'Hijau', sellingPrice: 2_500 },
        ],
      }),
    );
    const answers = await Promise.all([...products, ...groups]);
    expect(answers.map((r) => r.status)).toEqual(answers.map(() => 201));
    const list = await http()
      .get('/catalog/products?perPage=100')
      .set('Authorization', s.auth)
      .expect(200);
    const skus = (list.body as { data: { sku: string }[] }).data.map(
      (p) => p.sku,
    );
    expect(skus).toHaveLength(46);
    expect(new Set(skus).size).toBe(46);
  });
});
