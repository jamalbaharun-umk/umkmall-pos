import { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { ADMIN_DATABASE_URL } from './support/env';
import { FakeS3, fakeS3Env, startFakeS3 } from './support/fake-s3';

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b50000000049454e44ae426082',
  'hex',
);

/** UMK-1959: with POS_S3_BUCKET set, product images and the store logo live in the bucket, read through the API only. */
describe('product images in an S3-compatible bucket (UMK-1959)', () => {
  let app: INestApplication;
  let s3: FakeS3;
  const admin = postgres(ADMIN_DATABASE_URL, { max: 1, onnotice: () => {} });
  const http = () => request(app.getHttpServer());
  const env = () => fakeS3Env(s3);

  beforeAll(async () => {
    s3 = await startFakeS3();
    Object.assign(process.env, env());
    app = await createApp();
  });
  afterAll(async () => {
    for (const k of Object.keys(env())) delete process.env[k];
    await app.close();
    await admin.end();
    await s3.close();
  });

  async function storeWithImage() {
    const s = await createStore();
    const cat = await http()
      .post('/catalog/categories')
      .set('Authorization', s.auth)
      .send({ name: 'Snack' })
      .expect(201);
    const p = await http()
      .post('/catalog/products')
      .set('Authorization', s.auth)
      .send({ categoryId: cat.body.id, name: 'Keripik', sellingPrice: 2000 })
      .expect(201);
    const img = await http()
      .post(`/catalog/products/${p.body.id}/images`)
      .set('Authorization', s.auth)
      .attach('file', PNG, { filename: 'a.png', contentType: 'image/png' })
      .expect(201);
    await http()
      .put('/store/profile')
      .set('Authorization', s.auth)
      .send({
        name: 'Toko Sari',
        businessType: 'retail',
        address: 'Jl. Melati 1',
      })
      .expect(200);
    await http()
      .post('/store/profile/logo')
      .set('Authorization', s.auth)
      .attach('file', PNG, { filename: 'l.png', contentType: 'image/png' })
      .expect(201);
    return {
      ...s,
      productId: p.body.id as string,
      imageId: img.body.id as string,
    };
  }
  const keysOf = (tenantId: string) =>
    [...s3.objects.keys()].filter((k) => k.startsWith(`tenants/${tenantId}/`));
  const purge = (userId: string) =>
    http()
      .post('/internal/tenants/purge')
      .set('x-pos-service-key', process.env.POS_SERVICE_KEY!)
      .send({ userId });
  const markForDeletion = (userId: string) =>
    admin`update public.users set delete_status_flag = 'to_delete',
      delete_date = now() - interval '31 days' where id = ${userId}`;

  it("keeps images under the store's prefix in the bucket and serves them only through the API", async () => {
    const s = await storeWithImage();
    const keys = keysOf(s.tenantId);
    expect(keys).toHaveLength(2);
    expect(keys.some((k) => k.includes(`/products/${s.productId}/`))).toBe(
      true,
    );
    const got = await http()
      .get(`/catalog/products/${s.productId}/images/${s.imageId}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(got.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(got.body as Buffer, PNG)).toBe(0);
    // No bucket address reaches a client.
    const product = await http()
      .get(`/catalog/products/${s.productId}`)
      .set('Authorization', s.auth)
      .expect(200);
    expect(JSON.stringify(product.body)).not.toContain(s3.url);
    expect(JSON.stringify(product.body)).not.toContain(s3.bucket);
    // Another store reads none of it.
    const b = await createStore();
    await http()
      .get(`/catalog/products/${s.productId}/images/${s.imageId}`)
      .set('Authorization', b.auth)
      .expect(404);

    await http()
      .delete(`/catalog/products/${s.productId}/images/${s.imageId}`)
      .set('Authorization', s.auth)
      .expect((r) => expect([200, 204]).toContain(r.status));
    expect(keysOf(s.tenantId)).toHaveLength(1); // the logo stays
  });

  it("the purge deletes the store's objects in the bucket; a failing bucket answers 503 and keeps every row", async () => {
    const s = await storeWithImage();
    const other = await storeWithImage();
    await markForDeletion(s.userId);
    s3.failing = true;
    try {
      await purge(s.userId).expect(503);
    } finally {
      s3.failing = false;
    }
    const [{ n }] = await admin<{ n: number }[]>`
      select count(*)::int as n from pos.products where tenant_id = ${s.tenantId}`;
    expect(n).toBe(1);
    expect(keysOf(s.tenantId)).toHaveLength(2);

    await purge(s.userId).expect(200, { purged: true });
    expect(keysOf(s.tenantId)).toEqual([]);
    expect(keysOf(other.tenantId)).toHaveLength(2);
  });
});
