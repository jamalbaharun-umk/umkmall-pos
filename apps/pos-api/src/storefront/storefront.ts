import { sql } from 'drizzle-orm';
import { codedError } from '../common/validation';
import { products } from '../db/schema';

// V3-13 (design 70) "Tampilkan di Etalase": which products may be ready for UMKMall's Etalase. The owner's choice is
// `products.storefront`; a product counts as "Siap tampil" only while it is also eligible, so switching a product off,
// pricing it at Rp0 or making it an ingredient takes it off without touching the choice.

export type StorefrontRefusal = 'inactive' | 'ingredient' | 'no_price';

export const STOREFRONT_REFUSAL_TEXT: Record<StorefrontRefusal, string> = {
  inactive: 'Produk tidak aktif tidak bisa siap tampil. Aktifkan produk dulu.',
  ingredient: 'Bahan baku tidak bisa tampil di Etalase.',
  no_price: 'Produk berharga Rp0 tidak bisa tampil di Etalase.',
};

/** Why a product cannot be ready for the Etalase, or null when it can. */
export function storefrontRefusal(p: {
  isActive: boolean;
  type: string;
  sellingPrice: number;
}): StorefrontRefusal | null {
  if (!p.isActive) return 'inactive';
  if (p.type === 'ingredient') return 'ingredient';
  if (p.sellingPrice <= 0) return 'no_price';
  return null;
}

/** The 422 a save answers when the switch is on for a product that cannot be shown. */
export const storefrontRefused = (reason: StorefrontRefusal) =>
  codedError(
    'STOREFRONT_NOT_ALLOWED',
    'storefront',
    STOREFRONT_REFUSAL_TEXT[reason],
  );

/** "Siap tampil" in SQL: chosen and eligible (the list filter). */
export const storefrontReady = sql`(${products.storefront} and ${products.isActive} and ${products.type} <> 'ingredient' and ${products.sellingPrice} > 0)`;
