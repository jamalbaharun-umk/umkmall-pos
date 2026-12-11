import { z } from 'zod';
import { callRoute, type Loopback, type RouteAnswer } from '../agent/loopback';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  type ExpenseCategory,
} from '../db/schema';
import type { Permission } from '../staff/permissions';
import { AgentVoucherInput } from '../vouchers/vouchers.controller';
import { CONNECTOR_WRITES } from './connectors/connector-writes';

/**
 * Asisten POS write tools (A3, design 73 screens 5 and 5b). The model only PREPARES a write: the tool checks the
 * input, reads what the card needs over loopback and answers a draft. Nothing is saved until the person who asked
 * taps Simpan, which calls `save` with their own token (`DraftsService.save`). The assistant never voids, changes a
 * price or an existing row, or touches drawer cash: an expense it records is always paid outside the drawer.
 */
export type DraftRow = { label: string; value: string };
export type DraftView = { title: string; rows: DraftRow[] };

type Query = Record<string, string | number | boolean | undefined>;
type Get = (path: string, query?: Query) => Promise<unknown>;

export type WriteTool = {
  name: string;
  description: string;
  /** Null only for a connector action (`connector-writes.ts`): its route decides who may, by the assistant used. */
  permission: Permission | null;
  input: z.ZodObject<z.ZodRawShape>;
  /** True when the route dedupes by Idempotency-Key, so a lost answer can be saved again under the same key. */
  idempotent: boolean;
  /** The screen where the person can check a save whose answer was lost. */
  checkAt: string;
  preview: (
    get: Get,
    input: Record<string, unknown>,
  ) => Promise<DraftView | { error: string }>;
  save: (
    ctx: Loopback,
    input: Record<string, unknown>,
    key: string,
  ) => Promise<RouteAnswer>;
};

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-12" -> "12 Des 2026". */
export function dayText(date: string): string {
  if (!DATE_RE.test(date)) return date;
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1] ?? ''} ${y}`;
}

/** 25000 -> "Rp25.000" (integer rupiah, dots for thousands). */
export function rupiahText(n: number): string {
  return `Rp${Math.round(n).toLocaleString('id-ID')}`;
}

const rupiah = z.number().int('Harus bilangan bulat rupiah');
const date = z.string().regex(DATE_RE, 'Tanggal YYYY-MM-DD');

const PRODUCT_TYPE_TEXT: Record<string, string> = {
  product: 'Barang dengan stok',
  non_stock: 'Tanpa stok (dibuat saat dipesan)',
  service: 'Jasa',
};

const tool = (t: WriteTool) => t;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export const WRITE_TOOLS: WriteTool[] = [
  tool({
    name: 'record_expense',
    description:
      'Prepare an expense paid OUTSIDE the cash drawer (the assistant never takes drawer cash): amount (integer rupiah), category, note, date (YYYY-MM-DD, default today). category "lainnya" may carry customCategory (the shop\'s own name, at most 40 characters). Nothing is saved: the person taps Simpan on the card.',
    permission: 'expenses.manage',
    input: z.object({
      amount: rupiah.min(1).max(1_000_000_000),
      category: z.enum(EXPENSE_CATEGORIES),
      customCategory: z.string().trim().max(40).optional(),
      note: z.string().trim().max(200).optional(),
      date: date.optional(),
    }),
    idempotent: true,
    checkAt: 'Pengeluaran',
    preview: (_get, a) => {
      const category = a.category as ExpenseCategory;
      const rows: DraftRow[] = [
        { label: 'Jumlah', value: rupiahText(a.amount as number) },
        {
          label: 'Jenis',
          value:
            category === 'lainnya' && a.customCategory
              ? str(a.customCategory)
              : EXPENSE_CATEGORY_LABELS[category],
        },
        {
          label: 'Tanggal',
          value: a.date ? dayText(str(a.date)) : 'Hari ini',
        },
        { label: 'Sumber uang', value: 'Di luar laci' },
      ];
      if (a.note) rows.push({ label: 'Catatan', value: str(a.note) });
      return Promise.resolve({ title: 'Catat pengeluaran ini?', rows });
    },
    save: (ctx, a, key) =>
      callRoute(ctx, 'POST', '/expenses', {
        body: { ...a, source: 'outside' },
        headers: { 'idempotency-key': key },
      }),
  }),
  tool({
    name: 'create_product',
    description:
      'Prepare a NEW product with one base price: name, sellingPrice (integer rupiah), optional costPrice, unit, categoryId (from list_categories; none puts it in "Umum") and type ("product" tracks stock, "non_stock" is made to order, "service"). The assistant never changes an existing product. Nothing is saved: the person taps Simpan on the card.',
    permission: 'catalog.manage',
    input: z.object({
      name: z.string().trim().min(1).max(200),
      sellingPrice: rupiah.min(0).max(1_000_000_000),
      costPrice: rupiah.min(0).max(1_000_000_000).optional(),
      unit: z.string().trim().min(1).max(40).optional(),
      categoryId: z.string().uuid().optional(),
      type: z.enum(['product', 'non_stock', 'service']).optional(),
    }),
    idempotent: false,
    checkAt: 'Produk',
    preview: async (get, a) => {
      if (
        typeof a.costPrice === 'number' &&
        a.costPrice > (a.sellingPrice as number)
      )
        return { error: 'Harga modal tidak boleh melebihi harga jual.' };
      const name = str(a.name);
      const found = (await get('/catalog/products', {
        q: name,
        perPage: 20,
      })) as { data?: { name?: string }[] };
      if (
        found?.data?.some(
          (p) => p.name?.trim().toLowerCase() === name.toLowerCase(),
        )
      )
        return {
          error: `Produk "${name}" sudah ada. Asisten hanya membuat produk baru; ubah produk lama di layar Produk.`,
        };
      let category = 'Umum';
      if (a.categoryId) {
        const list = (await get('/catalog/categories')) as {
          data?: { id: string; name: string }[];
        };
        const c = list?.data?.find((x) => x.id === a.categoryId);
        if (!c)
          return {
            error: 'Kategori tidak ditemukan: pakai id dari list_categories.',
          };
        category = c.name;
      }
      const rows: DraftRow[] = [
        { label: 'Nama', value: name },
        { label: 'Harga jual', value: rupiahText(a.sellingPrice as number) },
      ];
      if (typeof a.costPrice === 'number')
        rows.push({ label: 'Harga modal', value: rupiahText(a.costPrice) });
      rows.push(
        { label: 'Satuan', value: str(a.unit) || 'pcs' },
        { label: 'Kategori', value: category },
        {
          label: 'Jenis',
          value: PRODUCT_TYPE_TEXT[str(a.type) || 'product'],
        },
      );
      return { title: 'Tambah produk ini?', rows };
    },
    save: (ctx, a) => callRoute(ctx, 'POST', '/catalog/products', { body: a }),
  }),
  tool({
    name: 'create_voucher',
    description:
      'Prepare a NEW voucher: name, code (no spaces), type percentage or flat, nominal (percent 1 to 30, or rupiah), kuota (1 to 10000 uses), startDate and expired (YYYY-MM-DD, start today or later, at most 92 days), minimalBuying (rupiah; required for flat, and a flat nominal is at most 30% of it). Never changes an existing voucher. Nothing is saved: the person taps Simpan on the card.',
    permission: 'vouchers.manage',
    input: z.object({
      name: z.string().trim().min(1).max(120),
      code: z.string().trim().min(1).max(40),
      type: z.enum(['percentage', 'flat']),
      nominal: rupiah,
      kuota: z.number().int(),
      startDate: date,
      expired: date,
      minimalBuying: rupiah.min(0).optional(),
    }),
    idempotent: false,
    checkAt: 'Voucher',
    preview: (_get, a) => {
      const v = AgentVoucherInput.safeParse(a);
      if (!v.success)
        return Promise.resolve({
          error: v.error.issues.map((i) => i.message).join('; '),
        });
      const d = v.data;
      const rows: DraftRow[] = [
        { label: 'Nama', value: d.name },
        { label: 'Kode', value: d.code },
        {
          label: 'Diskon',
          value:
            d.type === 'percentage' ? `${d.nominal}%` : rupiahText(d.nominal),
        },
      ];
      if (d.minimalBuying > 0)
        rows.push({
          label: 'Belanja minimal',
          value: rupiahText(d.minimalBuying),
        });
      rows.push(
        { label: 'Mulai', value: dayText(d.startDate) },
        { label: 'Selesai', value: dayText(d.expired) },
        {
          label: 'Kuota',
          value: `${d.kuota.toLocaleString('id-ID')} pemakaian`,
        },
      );
      return Promise.resolve({ title: 'Simpan voucher ini?', rows });
    },
    save: (ctx, a) => callRoute(ctx, 'POST', '/vouchers/agent', { body: a }),
  }),
  tool({
    name: 'add_customer',
    description:
      'Prepare a new customer with their name only (the phone number is added in the POS, never through the assistant). Nothing is saved: the person taps Simpan on the card.',
    permission: 'members.add',
    input: z.object({ name: z.string().trim().min(1).max(120) }),
    idempotent: false,
    checkAt: 'Pelanggan',
    preview: (_get, a) =>
      Promise.resolve({
        title: 'Tambah pelanggan ini?',
        rows: [{ label: 'Nama', value: str(a.name) }],
      }),
    save: (ctx, a) =>
      callRoute(ctx, 'POST', '/members/quick', { body: { name: a.name } }),
  }),
];

/** The write tools this person may use, when the owner's "Mencatat" switch is on. */
export function writeToolsFor(has: (p: Permission) => boolean): WriteTool[] {
  return WRITE_TOOLS.filter((t) => t.permission !== null && has(t.permission));
}

export function writeTool(name: string): WriteTool | undefined {
  return [...WRITE_TOOLS, ...CONNECTOR_WRITES].find((t) => t.name === name);
}
