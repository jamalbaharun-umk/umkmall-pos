import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';

type Failed = { row: number; errors: string[] };

/** UMK-2163: Ukuran and Warna columns in the product CSV import make one product with variants. */
describe('product import with variants (UMK-2163)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const post = (auth: string, path: string, body: object) =>
    http()
      .post(path)
      .set('Authorization', auth)
      .set('Idempotency-Key', randomUUID())
      .send(body);
  const get = (auth: string, path: string) =>
    http().get(path).set('Authorization', auth);

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const csv = [
    'Nama;Harga jual;Harga modal;Kategori;Ukuran;Warna;Stok',
    'Kaos Polos;65.000;40.000;Pakaian;S;Hitam;5',
    'Kaos Polos;65.000;40.000;Pakaian;M;Hitam;3',
    'Kaos Polos;70.000;40.000;Pakaian;S;Putih;0',
    'Kaos Polos;70.000;40.000;Pakaian;M;Putih;2',
    // Missing "Merah L": the whole product is marked, nothing of it saved.
    'Topi;30.000;;Pakaian;M;Hitam;',
    'Topi;30.000;;Pakaian;L;Hitam;',
    'Topi;30.000;;Pakaian;M;Merah;',
    'Beras 5 kg;68.000;;Sembako;;;10',
  ].join('\n');

  it('previews a product with variants and marks an incomplete one whole', async () => {
    const s = await createStore();
    const res = await post(s.auth, '/catalog/products/import/preview', {
      csv,
    }).expect(200);
    expect(res.body).toMatchObject({ total: 8, okCount: 5, errorCount: 3 });
    expect(res.body.rows[0]).toMatchObject({
      size: 'S',
      color: 'Hitam',
      status: 'ok',
    });
    expect(res.body.rows[4].errors).toEqual([
      'Varian belum lengkap: tambah baris Merah L',
    ]);
    expect(res.body.rows[5].errors).toEqual([
      'Tidak disimpan: varian di baris 6 perlu diperbaiki',
    ]);
    expect(
      (res.body.columns.read as { field: string }[]).map((c) => c.field),
    ).toEqual(expect.arrayContaining(['size', 'color']));
  });

  it('saves one variant group with its prices and opening stock, once', async () => {
    const s = await createStore();
    const res = await post(s.auth, '/catalog/products/import', { csv }).expect(
      201,
    );
    expect(res.body.created).toBe(5);
    expect((res.body.failed as Failed[]).map((f) => f.row)).toEqual([6, 7, 8]);
    const list = await get(s.auth, '/catalog/products?q=Kaos').expect(200);
    const groupId = list.body.data[0].variantGroupId as string;
    expect(groupId).toBeTruthy();
    const group = await get(
      s.auth,
      `/catalog/variant-groups/${groupId}`,
    ).expect(200);
    expect(group.body).toMatchObject({
      name: 'Kaos Polos',
      sizes: ['S', 'M'],
      colors: ['Hitam', 'Putih'],
      categoryName: 'Pakaian',
      type: 'product',
    });
    expect(
      (
        group.body.variants as {
          size: string;
          color: string;
          sellingPrice: number;
          stock: number;
        }[]
      ).map((v) => [v.color, v.size, v.sellingPrice, v.stock]),
    ).toEqual([
      ['Hitam', 'S', 65_000, 5],
      ['Hitam', 'M', 65_000, 3],
      ['Putih', 'S', 70_000, 0],
      ['Putih', 'M', 70_000, 2],
    ]);
    // The same file again: the group's name is taken, nothing is made twice.
    const again = await post(s.auth, '/catalog/products/import', {
      csv,
    }).expect(201);
    expect(again.body.created).toBe(0);
    expect(
      (await get(s.auth, '/catalog/products?q=Kaos').expect(200)).body.data,
    ).toHaveLength(4);
  });

  it('another store neither sees the group nor has its name taken', async () => {
    const a = await createStore();
    const b = await createStore();
    await post(a.auth, '/catalog/products/import', { csv }).expect(201);
    const groupId = (await get(a.auth, '/catalog/products?q=Kaos')).body.data[0]
      .variantGroupId as string;
    await get(b.auth, `/catalog/variant-groups/${groupId}`).expect(404);
    const preview = await post(b.auth, '/catalog/products/import/preview', {
      csv,
    }).expect(200);
    expect(preview.body.rows[0].status).toBe('ok');
  });
});
