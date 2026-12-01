import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, createStore } from './support/fixtures';
import { createCashier } from './support/staff';

type Store = Awaited<ReturnType<typeof createStore>>;

/** Status AND Indonesian field message for every refusal of the catalog, staff, roles and the error filter. */
describe('validation: catalog, staff, roles, error filter', () => {
  let app: INestApplication;
  let a: Store;
  const http = () => request(app.getHttpServer());
  const post = (path: string, body: unknown, store = a) =>
    http()
      .post(path)
      .set('Authorization', store.auth)
      .send(body as object);

  async function refused(
    req: request.Test,
    status: number,
    field: string,
    message: string,
  ) {
    const res = await req.expect(status);
    expect(res.body.errors?.[field]).toBe(message);
    expect(typeof res.body.message).toBe('string');
    expect(res.body).not.toHaveProperty('statusCode');
  }

  beforeAll(async () => {
    app = await createApp();
    a = await createStore();
  });
  afterAll(async () => {
    await app.close();
  });

  async function category(name = `Kat ${Math.random()}`) {
    return (await post('/catalog/categories', { name }).expect(201)).body as {
      id: string;
    };
  }

  describe('categories', () => {
    it('name missing, blank or too long → 422; duplicate → 409 on name', async () => {
      await refused(
        post('/catalog/categories', {}),
        422,
        'name',
        'Nama kategori wajib diisi',
      );
      await refused(
        post('/catalog/categories', { name: '  ' }),
        422,
        'name',
        'Nama kategori wajib diisi',
      );
      await refused(
        post('/catalog/categories', { name: 'x'.repeat(121) }),
        422,
        'name',
        'Maksimal 120 karakter',
      );
      await category('Minuman');
      for (const name of ['Minuman', 'MINUMAN'])
        await refused(
          post('/catalog/categories', { name }),
          409,
          'name',
          'Nama kategori sudah dipakai',
        );
    });
  });

  describe('products', () => {
    it('required fields, types and ranges answer 422 with the field message', async () => {
      const cat = await category();
      const base = { categoryId: cat.id, name: 'Es Teh', sellingPrice: 5000 };
      const product = (body: Record<string, unknown>) =>
        post('/catalog/products', body);
      await refused(
        product({ ...base, name: undefined }),
        422,
        'name',
        'Nama produk wajib diisi',
      );
      await refused(
        product({ ...base, categoryId: 'bukan-id' }),
        422,
        'categoryId',
        'Pilih kategori',
      );
      await refused(
        product({ ...base, sellingPrice: undefined }),
        422,
        'sellingPrice',
        'Harga jual wajib diisi',
      );
      await refused(
        product({ ...base, sellingPrice: 0 }),
        422,
        'sellingPrice',
        'Harga jual harus lebih dari 0',
      );
      await refused(
        product({ ...base, sellingPrice: '5000' }),
        422,
        'sellingPrice',
        'Harga jual harus berupa angka',
      );
      await refused(
        product({ ...base, sellingPrice: 10.5 }),
        422,
        'sellingPrice',
        'Harga jual harus bilangan bulat rupiah',
      );
      await refused(
        product({ ...base, costPrice: -1 }),
        422,
        'costPrice',
        'Tidak boleh negatif',
      );
      // a6-12: a cost above the price is a clearance price: saved, with the loss said out loud.
      const clearance = await product({
        ...base,
        name: 'Es Teh obral',
        costPrice: 6000,
      }).expect(201);
      expect(clearance.body.warnings).toEqual([
        {
          code: 'selling_below_cost',
          field: 'sellingPrice',
          message: 'Harga jual di bawah modal: rugi Rp1.000 per PCS',
        },
      ]);
      await refused(
        product({ ...base, lowStockThreshold: -1 }),
        422,
        'lowStockThreshold',
        'Batas stok menipis tidak boleh negatif',
      );
      await refused(
        product({ ...base, lowStockThreshold: 2.5 }),
        422,
        'lowStockThreshold',
        'Batas stok menipis harus bilangan bulat',
      );
      await refused(
        product({ ...base, lowStockThreshold: '5' }),
        422,
        'lowStockThreshold',
        'Batas stok menipis harus berupa angka',
      );
      await refused(
        product({ ...base, sku: 'A B C' }),
        422,
        'sku',
        'SKU tidak boleh berisi spasi',
      );
      await refused(
        product({ ...base, barcodes: ['12'] }),
        422,
        'barcodes.0',
        'Barcode minimal 3 karakter',
      );
      await refused(
        product({ ...base, barcodes: ['899', '899'] }),
        422,
        'barcodes',
        'Barcode tidak boleh ganda',
      );
      await refused(
        product({
          ...base,
          categoryId: '00000000-0000-4000-8000-000000000000',
        }),
        422,
        'categoryId',
        'Kategori tidak ditemukan',
      );
    });

    it('duplicate SKU or barcode → 409 on the field, naming the product that has it (a6-11)', async () => {
      const cat = await category();
      const body = { categoryId: cat.id, name: 'Kopi', sellingPrice: 8000 };
      await post('/catalog/products', {
        ...body,
        sku: 'KOPI-1',
        barcodes: ['8990001'],
      }).expect(201);
      await refused(
        post('/catalog/products', { ...body, name: 'Teh', sku: 'KOPI-1' }),
        409,
        'sku',
        'SKU sudah dipakai Kopi',
      );
      await refused(
        post('/catalog/products', { ...body, barcodes: ['8990001'] }),
        409,
        'barcodes',
        'Barcode 8990001 sudah dipakai Kopi',
      );
      // On a change too, and never naming the product being changed.
      const teh = await post('/catalog/products', {
        ...body,
        name: 'Teh',
        sku: 'TEH-1',
      }).expect(201);
      await refused(
        http()
          .patch(`/catalog/products/${teh.body.id}`)
          .set('Authorization', a.auth)
          .send({ sku: 'KOPI-1' }),
        409,
        'sku',
        'SKU sudah dipakai Kopi',
      );
      await refused(
        http()
          .patch(`/catalog/products/${teh.body.id}`)
          .set('Authorization', a.auth)
          .send({ barcodes: ['8990001'] }),
        409,
        'barcodes',
        'Barcode 8990001 sudah dipakai Kopi',
      );
    });

    it('a clash names the live product, never a deleted one with the same SKU (a6-11)', async () => {
      const cat = await category();
      const gone = await post('/catalog/products', {
        categoryId: cat.id,
        name: 'Kopi Lama',
        sku: 'KOPI-LAMA',
        sellingPrice: 8000,
      }).expect(201);
      await http()
        .delete(`/catalog/products/${gone.body.id}`)
        .set('Authorization', a.auth)
        .expect(204);
      // A deleted product frees its SKU; the next live owner of it is the one named.
      await post('/catalog/products', {
        categoryId: cat.id,
        name: 'Kopi Baru',
        sku: 'KOPI-LAMA',
        sellingPrice: 8000,
      }).expect(201);
      await refused(
        post('/catalog/products', {
          categoryId: cat.id,
          name: 'Kopi Ketiga',
          sku: 'KOPI-LAMA',
          sellingPrice: 8000,
        }),
        409,
        'sku',
        'SKU sudah dipakai Kopi Baru',
      );
    });

    it('a category still in use says how many products and what to do (a6-11)', async () => {
      const cat = await category();
      for (const name of ['Gula', 'Garam'])
        await post('/catalog/products', {
          categoryId: cat.id,
          name,
          sellingPrice: 1000,
        }).expect(201);
      const res = await http()
        .delete(`/catalog/categories/${cat.id}`)
        .set('Authorization', a.auth)
        .expect(409);
      expect(res.body.code).toBe('category_in_use');
      expect(res.body.message).toMatch(/2 produk.*Pindahkan/);
    });

    it('deletes an empty category, and one only deleted products point to; its name can be made again', async () => {
      const del = (id: string) =>
        http().delete(`/catalog/categories/${id}`).set('Authorization', a.auth);
      const listed = async () =>
        (
          (
            await http()
              .get('/catalog/categories')
              .set('Authorization', a.auth)
              .expect(200)
          ).body as { data: { id: string; name: string }[] }
        ).data;
      const empty = await category();
      await del(empty.id).expect(204);

      const name = `Roti ${Math.random()}`;
      const cat = await category(name);
      const made = await post('/catalog/products', {
        categoryId: cat.id,
        name: 'Roti tawar',
        sellingPrice: 12000,
      }).expect(201);
      await http()
        .delete(`/catalog/products/${(made.body as { id: string }).id}`)
        .set('Authorization', a.auth)
        .expect(204);
      await del(cat.id).expect(204);
      expect((await listed()).map((c) => c.id)).not.toContain(cat.id);
      // Gone for every write: a second delete, a rename and a new product all miss it.
      await del(cat.id).expect(404);
      await http()
        .patch(`/catalog/categories/${cat.id}`)
        .set('Authorization', a.auth)
        .send({ name: 'Lain' })
        .expect(404);
      await post('/catalog/products', {
        categoryId: cat.id,
        name: 'Roti keju',
        sellingPrice: 12000,
      }).expect(422);
      const again = await category(name);
      expect(again.id).not.toBe(cat.id);
    });

    it('hides the cost price from a cashier without catalog, report or purchasing rights', async () => {
      const cat = await category();
      const made = await post('/catalog/products', {
        categoryId: cat.id,
        name: 'Teh Botol',
        costPrice: 3000,
        sellingPrice: 5000,
      }).expect(201);
      const cashier = await createCashier(app, a, ['sales.create']);
      const one = await http()
        .get(`/catalog/products/${made.body.id}`)
        .set('Authorization', cashier.auth)
        .expect(200);
      expect(one.body).not.toHaveProperty('costPrice');
      expect(one.body.sellingPrice).toBe(5000);
      const list = await http()
        .get('/catalog/products')
        .set('Authorization', cashier.auth)
        .expect(200);
      expect(
        (list.body as { data: object[] }).data.every(
          (p) => !('costPrice' in p),
        ),
      ).toBe(true);
      const owner = await http()
        .get(`/catalog/products/${made.body.id}`)
        .set('Authorization', a.auth)
        .expect(200);
      expect(owner.body.costPrice).toBe(3000);
      const buyer = await createCashier(app, a, ['purchasing.manage']);
      const seen = await http()
        .get(`/catalog/products/${made.body.id}`)
        .set('Authorization', buyer.auth)
        .expect(200);
      expect(seen.body.costPrice).toBe(3000);
    });

    it('an image over 2 MB is a 422 on file', async () => {
      const cat = await category();
      const made = await post('/catalog/products', {
        categoryId: cat.id,
        name: 'Besar',
        sellingPrice: 1000,
      }).expect(201);
      await refused(
        http()
          .post(`/catalog/products/${made.body.id}/images`)
          .set('Authorization', a.auth)
          .attach('file', Buffer.alloc(2 * 1024 * 1024 + 10), 'big.png'),
        422,
        'file',
        'Ukuran gambar maksimal 2 MB',
      );
    });
  });

  describe('staff and roles', () => {
    it('staff name and PIN refusals; duplicate name → 409', async () => {
      await refused(
        post('/staff', { pin: '1234' }),
        422,
        'name',
        'Nama wajib diisi',
      );
      await refused(
        post('/staff', { name: 'Budi' }),
        422,
        'pin',
        'PIN wajib diisi',
      );
      await refused(
        post('/staff', { name: 'Budi', pin: '12a' }),
        422,
        'pin',
        'PIN harus 4 sampai 8 angka',
      );
      await refused(
        post('/staff', {
          name: 'Budi',
          pin: '1234',
          roleIds: ['00000000-0000-4000-8000-000000000000'],
        }),
        422,
        'roleIds',
        'Peran tidak ditemukan',
      );
      const budi = await post('/staff', { name: 'Budi', pin: '1234' }).expect(
        201,
      );
      await refused(
        post('/staff', { name: 'budi', pin: '5678' }),
        409,
        'name',
        'Nama staf sudah dipakai',
      );
      const other = await post('/staff', { name: 'Ani', pin: '5678' }).expect(
        201,
      );
      await refused(
        http()
          .patch(`/staff/${other.body.id}`)
          .set('Authorization', a.auth)
          .send({ name: 'Budi' }),
        409,
        'name',
        'Nama staf sudah dipakai',
      );
      // A deleted staff member's name is free again (the index covers live rows only).
      await http()
        .delete(`/staff/${other.body.id}`)
        .set('Authorization', a.auth)
        .expect(204);
      await post('/staff', { name: 'ANI', pin: '5678' }).expect(201);
      // Renaming to its own name is not a duplicate; another store may use the name.
      await http()
        .patch(`/staff/${budi.body.id}`)
        .set('Authorization', a.auth)
        .send({ name: 'Budi' })
        .expect(200);
      const b = await createStore();
      await post('/staff', { name: 'Budi', pin: '1234' }, b).expect(201);
    });

    it('role and device names are required', async () => {
      await refused(
        post('/roles', { permissions: [] }),
        422,
        'name',
        'Nama peran wajib diisi',
      );
      await refused(
        post('/roles', { name: ' ' }),
        422,
        'name',
        'Nama peran wajib diisi',
      );
      await refused(
        post('/staff/devices', {}),
        422,
        'name',
        'Nama perangkat wajib diisi',
      );
    });

    it('role name duplicate → 409 on name', async () => {
      await post('/roles', { name: 'Gudang', permissions: [] }).expect(201);
      await refused(
        post('/roles', { name: 'Gudang', permissions: [] }),
        409,
        'name',
        'Nama peran sudah dipakai',
      );
    });
  });

  describe('error filter', () => {
    it('a body that is not JSON → 400 in Indonesian', async () => {
      const res = await http()
        .post('/catalog/categories')
        .set('Authorization', a.auth)
        .set('Content-Type', 'application/json')
        .send('{"name":')
        .expect(400);
      expect(res.body).toEqual({ message: 'Format data tidak valid' });
    });

    it("Nest's English defaults become Indonesian", async () => {
      expect((await http().get('/tenant/me').expect(401)).body).toEqual({
        message: 'Sesi berakhir, silakan masuk lagi',
      });
      expect(
        (
          await http()
            .get('/tidak-ada')
            .set('Authorization', a.auth)
            .expect(404)
        ).body,
      ).toEqual({
        message: 'Data tidak ditemukan',
      });
      const cashier = await createCashier(app, a, ['sales.create']);
      expect(
        (
          await post(
            '/catalog/categories',
            { name: 'X' },
            { ...a, auth: cashier.auth },
          ).expect(403)
        ).body,
      ).toEqual({ message: 'Anda tidak punya izin untuk ini' });
    });

    it('a device header with a non-UUID id is refused, not a 500', async () => {
      await http()
        .get('/auth/device/staff')
        .set('X-Pos-Device', `${'g'.repeat(36)}.${'a'.repeat(43)}`)
        .expect(401);
    });
  });
});
