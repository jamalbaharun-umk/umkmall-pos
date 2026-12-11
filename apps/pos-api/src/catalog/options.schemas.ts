import { z } from 'zod';
import { Rupiah } from '../common/validation';
import { MAX_GROUPS_PER_PRODUCT, MAX_OPTIONS_PER_GROUP } from '../db/schema';
import { Uuid } from './catalog.schemas';

// UMK-2385 RM1: menu options ("Level pedas", "Topping"), shared by the products they are attached to.

const name = (what: string) =>
  z
    .string({ required_error: `Nama ${what} wajib diisi` })
    .trim()
    .min(1, `Nama ${what} wajib diisi`)
    .max(60, 'Maksimal 60 karakter');

const OptionInput = z
  .object({
    // Present for an option the group already has (rename, reprice); absent for a new one.
    id: Uuid.optional(),
    name: name('pilihan'),
    price: Rupiah.default(0),
    isActive: z.boolean().default(true),
    // UMK-2385 RM1b, RM4: the product this option uses, drawn and costed per unit sold (an ingredient such as 30 ml
    // susu oat, or the menu item a paket's slot offers); null for a choice that uses nothing of its own.
    productId: Uuid.nullable().default(null),
    productQty: z
      .number({ invalid_type_error: 'Jumlah bahan harus berupa angka' })
      .int('Jumlah bahan harus bilangan bulat')
      .min(1, 'Jumlah bahan minimal 1')
      .max(100_000, 'Jumlah bahan maksimal 100.000')
      .default(1),
  })
  .strict();

const select = z
  .number({ invalid_type_error: 'Harus berupa angka' })
  .int('Harus bilangan bulat');

const groupFields = {
  name: name('grup pilihan'),
  // 0 = optional; 1 or more = the cashier must choose at least that many.
  minSelect: select.min(0, 'Minimal 0').max(10, 'Maksimal 10').default(0),
  maxSelect: select.min(1, 'Minimal 1').max(10, 'Maksimal 10').default(1),
  // In the order the till shows them. Saving the group replaces its list: an option left out is removed.
  options: z
    .array(OptionInput)
    .min(1, 'Tambah minimal satu pilihan')
    .max(
      MAX_OPTIONS_PER_GROUP,
      `Maksimal ${MAX_OPTIONS_PER_GROUP} pilihan dalam satu grup`,
    ),
};

const checkGroup = (
  g: {
    minSelect: number;
    maxSelect: number;
    options: { name: string; id?: string }[];
  },
  ctx: z.RefinementCtx,
) => {
  if (g.minSelect > g.maxSelect)
    ctx.addIssue({
      code: 'custom',
      path: ['minSelect'],
      message: 'Minimal pilih tidak boleh lebih dari maksimal pilih',
    });
  if (g.maxSelect > g.options.length)
    ctx.addIssue({
      code: 'custom',
      path: ['maxSelect'],
      message: 'Maksimal pilih tidak boleh lebih dari jumlah pilihan',
    });
  const names = g.options.map((o) => o.name.toLowerCase());
  const dup = names.findIndex((n, i) => names.indexOf(n) !== i);
  if (dup >= 0)
    ctx.addIssue({
      code: 'custom',
      path: ['options', dup, 'name'],
      message: 'Nama pilihan tidak boleh sama',
    });
  const ids = g.options.flatMap((o) => (o.id ? [o.id] : []));
  if (new Set(ids).size !== ids.length)
    ctx.addIssue({
      code: 'custom',
      path: ['options'],
      message: 'Pilihan tidak boleh ganda',
    });
};

export const OptionGroupInput = z
  .object(groupFields)
  .strict()
  .superRefine(checkGroup);
export type OptionGroupInput = z.infer<typeof OptionGroupInput>;

/** The groups of one product, in the order the till asks them; an empty list detaches every group. */
export const ProductOptionGroupsInput = z
  .object({
    groupIds: z
      .array(Uuid)
      .max(
        MAX_GROUPS_PER_PRODUCT,
        `Maksimal ${MAX_GROUPS_PER_PRODUCT} grup pilihan untuk satu produk`,
      )
      .refine(
        (ids) => new Set(ids).size === ids.length,
        'Grup pilihan tidak boleh ganda',
      ),
  })
  .strict();
export type ProductOptionGroupsInput = z.infer<typeof ProductOptionGroupsInput>;

/** The options a sale line chose (ids of options of the product's groups). */
export const LineOptions = z
  .array(Uuid)
  .max(60, 'Terlalu banyak pilihan')
  .refine(
    (ids) => new Set(ids).size === ids.length,
    'Pilihan tidak boleh ganda',
  );
