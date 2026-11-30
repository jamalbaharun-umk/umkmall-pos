import { z } from 'zod';
import { Rupiah } from '../common/validation';

/** UMK-2163 design 65: at most this many size × colour combinations per product. */
export const MAX_VARIANTS = 100;
const MAX_OPTIONS = 20;

const optionName = (what: string) =>
  z
    .string()
    .trim()
    .min(1, `${what} wajib diisi`)
    .max(30, `${what} maksimal 30 karakter`);

const options = (what: string) =>
  z
    .array(optionName(what))
    .max(MAX_OPTIONS, `Maksimal ${MAX_OPTIONS} pilihan ${what.toLowerCase()}`)
    .refine(
      (list) => new Set(list.map((o) => o.toLowerCase())).size === list.length,
      `${what} tidak boleh ganda`,
    )
    .default([]);

const sellingPrice = z
  .number({
    required_error: 'Harga jual wajib diisi',
    invalid_type_error: 'Harga jual harus berupa angka',
  })
  .int('Harga jual harus bilangan bulat rupiah')
  .positive('Harga jual harus lebih dari 0')
  .max(1_000_000_000_000, 'Harga jual terlalu besar');

const stock = z
  .number({ invalid_type_error: 'Stok harus berupa angka' })
  .int('Stok harus bilangan bulat')
  .min(0, 'Stok tidak boleh negatif')
  .max(1_000_000, 'Stok terlalu besar');

const variant = z
  .object({
    size: optionName('Ukuran').optional(),
    color: optionName('Warna').optional(),
    sellingPrice,
    stock: stock.optional(),
  })
  .strict();

const combos = {
  sizes: options('Ukuran'),
  colors: options('Warna'),
  variants: z
    .array(variant)
    .min(1, 'Tambah minimal satu ukuran atau warna')
    .max(MAX_VARIANTS, `Maksimal ${MAX_VARIANTS} kombinasi`),
};

/**
 * A new product with variants. `id` is chosen by the screen when the draft is made, so sending the same draft again
 * after a lost answer returns the group it already made instead of a second one.
 */
export const VariantGroupCreate = z
  .object({
    id: z.string().uuid('Draf tidak valid'),
    categoryId: z
      .string({ required_error: 'Pilih kategori' })
      .uuid('Pilih kategori'),
    name: z
      .string({ required_error: 'Nama produk wajib diisi' })
      .trim()
      .min(1, 'Nama produk wajib diisi')
      .max(80, 'Maksimal 80 karakter'),
    unit: z
      .string()
      .trim()
      .min(1, 'Satuan wajib diisi')
      .max(20, 'Maksimal 20 karakter')
      .optional(),
    costPrice: Rupiah.optional(),
    type: z.enum(['product', 'service', 'non_stock']).optional(),
    ...combos,
  })
  .strict();

/** New sizes and/or colours for an existing group: `variants` are exactly the combinations they add. */
export const VariantsAdd = z.object(combos).strict();

/** "Ubah satu varian": its price and/or its stock count. */
export const VariantUpdate = z
  .object({ sellingPrice: sellingPrice.optional(), stock: stock.optional() })
  .strict()
  .refine((v) => v.sellingPrice !== undefined || v.stock !== undefined, {
    message: 'Ubah harga atau stok',
    path: ['sellingPrice'],
  });

export type VariantGroupCreate = z.infer<typeof VariantGroupCreate>;
export type VariantsAdd = z.infer<typeof VariantsAdd>;
export type VariantUpdate = z.infer<typeof VariantUpdate>;
export type VariantInput = z.infer<typeof variant>;
