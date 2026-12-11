import { sql } from 'drizzle-orm';
import { check, integer, text, uuid } from 'drizzle-orm/pg-core';
import { pos, updatedAt } from './_base';
import { tenants } from './tenants';

// Store profile (Lakasir General Setting → About/Profile): one row per store, created on the first save.
export const BUSINESS_TYPES = [
  'retail',
  'wholesale',
  'fnb',
  'fashion',
  'pharmacy',
  'other',
  // UMK-2385 design 74: the food kinds Mulai asks about.
  'restaurant',
  'cafe',
  'bakery',
  'catering',
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

/** Design 74: these kinds are offered Restaurant mode at Mulai (the choice locks nothing). */
export const FNB_BUSINESS_TYPES: readonly BusinessType[] = [
  'fnb',
  'restaurant',
  'cafe',
  'bakery',
  'catering',
];

export const storeProfiles = pos
  .table(
    'store_profiles',
    {
      tenantId: uuid('tenant_id')
        .primaryKey()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      name: text('name').notNull(),
      businessType: text('business_type', { enum: BUSINESS_TYPES }).notNull(),
      otherBusinessType: text('other_business_type'),
      address: text('address').notNull(),
      // UMK-2147: printed under the address on a receipt; optional.
      phone: text('phone'),
      // F9-08: the store's own line at the bottom of a receipt ("Terima kasih. IG @tokosari"); null prints the default.
      receiptFooter: text('receipt_footer'),
      // F9-08: the receipt printer's paper, in mm: 58 (the small Bluetooth printers most stalls use) or 80.
      receiptPaperWidth: integer('receipt_paper_width').notNull().default(58),
      // The owner's name on a receipt they rang up ("Kasir: Bu Sari"); null prints "Pemilik". Optional.
      ownerName: text('owner_name'),
      // Stored under tenants/<id>/ so the U8 purge's prefix delete removes it.
      logoKey: text('logo_key'),
      logoContentType: text('logo_content_type'),
      // UMK-1992: the store's static QRIS image, same storage rules as the logo.
      qrisKey: text('qris_key'),
      qrisContentType: text('qris_content_type'),
      updatedAt: updatedAt(),
    },
    (t) => [
      check(
        'store_profiles_business_type_ck',
        sql`${t.businessType} in ('retail', 'wholesale', 'fnb', 'fashion', 'pharmacy', 'other', 'restaurant', 'cafe', 'bakery', 'catering')`,
      ),
      check(
        'store_profiles_receipt_paper_width_ck',
        sql`${t.receiptPaperWidth} in (58, 80)`,
      ),
      check(
        'store_profiles_owner_name_ck',
        sql`${t.ownerName} is null or char_length(${t.ownerName}) between 1 and 60`,
      ),
    ],
  )
  .enableRLS();
