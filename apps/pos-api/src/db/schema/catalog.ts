import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pos, rupiah, updatedAt } from './_base';
import { tenants } from './tenants';

// U2 catalog (ported from Lakasir categories/products/barcodes/product_images).
// Stock is NOT here: the stock module (U3/U6) keeps quantities keyed by products.id.

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'restrict' });

export const categories = pos
  .table(
    'categories',
    {
      id: id(),
      tenantId: tenantId(),
      name: text('name').notNull(),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
      // Set when the store deletes a category that only deleted products still point to (their sales keep it).
      deletedAt: timestamp('deleted_at', { withTimezone: true }),
    },
    // Unique ignoring case ("Minuman" = "minuman") among the live ones, so a deleted name can be made again.
    (t) => [
      uniqueIndex('categories_tenant_name_uq')
        .on(t.tenantId, sql`lower(${t.name})`)
        .where(sql`${t.deletedAt} is null`),
    ],
  )
  .enableRLS();

export const PRODUCT_TYPES = [
  'product',
  'service',
  'non_stock',
  // UMK-2125: bought and stocked like `product`, never sold (the sale path refuses it); used by recipes.
  'ingredient',
  // UMK-2385 RM4 (design 77): a paket. One price; no stock of its own: its fixed items (`bundle_items`) and the
  // products its choice slots (option groups whose options name a product) are drawn when it is sold.
  'bundle',
] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

/** The types that keep stock in batches: purchases, stock in, opname and FIFO cost apply to them only. */
export const STOCKED_TYPES = ['product', 'ingredient'] as const;
export const isStocked = (type: string) =>
  (STOCKED_TYPES as readonly string[]).includes(type);

// UMK-2163 variants: a product sold in sizes and/or colours. Each combination is its own row in `products` (own SKU,
// price, stock), linked here by `products.variant_group_id`, so sales, stock, reports and recipes need nothing new.
// `sizes` and `colors` keep the owner's order for the pickers.
export const productVariantGroups = pos
  .table(
    'product_variant_groups',
    {
      id: id(),
      tenantId: tenantId(),
      name: text('name').notNull(),
      sizes: text('sizes')
        .array()
        .notNull()
        .default(sql`'{}'::text[]`),
      colors: text('colors')
        .array()
        .notNull()
        .default(sql`'{}'::text[]`),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [index('product_variant_groups_tenant_idx').on(t.tenantId)],
  )
  .enableRLS();

export const products = pos
  .table(
    'products',
    {
      id: id(),
      tenantId: tenantId(),
      // Same tenant as the product: checked by the catalog service before every write.
      categoryId: uuid('category_id')
        .notNull()
        .references(() => categories.id, { onDelete: 'restrict' }),
      name: text('name').notNull(),
      sku: text('sku').notNull(),
      unit: text('unit').notNull().default('PCS'),
      costPrice: rupiah('cost_price').notNull().default(0),
      // UMK-2131: when the cost first went above 0 (null while it is 0, "modal belum diisi"). Kept by the trigger
      // products_cost_set_at (migration 0054) on every write path, so the day-7 activation metric can read it.
      costSetAt: timestamp('cost_set_at', { withTimezone: true }),
      sellingPrice: rupiah('selling_price').notNull(),
      // UMK-2385 RM3 (design 76): the base unit's price on an ojol order, one price for every ojol app; null sells
      // at the normal price.
      ojolPrice: rupiah('ojol_price'),
      // 'product' and 'ingredient' track stock (STOCKED_TYPES); 'service' and 'non_stock' never do.
      type: text('type', { enum: PRODUCT_TYPES }).notNull().default('product'),
      isActive: boolean('is_active').notNull().default(true),
      // Made by a business template without a price (UMK-2128): listed by "Isi harga" while it is still Rp0 and
      // off the till. Cleared once the product is priced or put on sale, so a product the owner made at Rp0 and
      // switched off by hand never shows there.
      awaitingPrice: boolean('awaiting_price').notNull().default(false),
      // On-hand at or below this counts as "menipis" on the cashier grid and in the catalog (UMK-1966).
      lowStockThreshold: integer('low_stock_threshold').notNull().default(5),
      // UMK-2163: set on a variant (same tenant, checked by the variants service); size and/or colour name it.
      variantGroupId: uuid('variant_group_id').references(
        () => productVariantGroups.id,
        { onDelete: 'restrict' },
      ),
      variantSize: text('variant_size'),
      variantColor: text('variant_color'),
      // V3-13 (design 70): the owner's "Tampilkan di Etalase", off by default; shown only while eligible (storefront/).
      storefront: boolean('storefront').notNull().default(false),
      deletedAt: timestamp('deleted_at', { withTimezone: true }),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      // Live products only, so a deleted product's SKU can be reused.
      uniqueIndex('products_tenant_sku_uq')
        .on(t.tenantId, t.sku)
        .where(sql`${t.deletedAt} is null`),
      index('products_tenant_category_idx').on(t.tenantId, t.categoryId),
      check(
        'products_prices_ck',
        sql`${t.costPrice} >= 0 and ${t.sellingPrice} >= 0`,
      ),
      check(
        'products_ojol_price_ck',
        sql`${t.ojolPrice} is null or ${t.ojolPrice} > 0`,
      ),
      check(
        'products_type_ck',
        sql`${t.type} in ('product', 'service', 'non_stock', 'ingredient', 'bundle')`,
      ),
      check('products_sku_ck', sql`${t.sku} !~ '\\s'`),
      check('products_low_stock_ck', sql`${t.lowStockThreshold} >= 0`),
      // A live group has each size/colour combination once (ignoring case).
      uniqueIndex('products_variant_uq')
        .on(
          t.variantGroupId,
          sql`lower(coalesce(${t.variantSize}, ''))`,
          sql`lower(coalesce(${t.variantColor}, ''))`,
        )
        .where(sql`${t.deletedAt} is null and ${t.variantGroupId} is not null`),
      check(
        'products_variant_ck',
        sql`${t.variantGroupId} is null and ${t.variantSize} is null and ${t.variantColor} is null or ${t.variantGroupId} is not null and (${t.variantSize} is not null or ${t.variantColor} is not null)`,
      ),
    ],
  )
  .enableRLS();

export const productBarcodes = pos
  .table(
    'product_barcodes',
    {
      id: id(),
      tenantId: tenantId(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'cascade' }),
      code: text('code').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('product_barcodes_tenant_code_uq').on(t.tenantId, t.code),
      index('product_barcodes_product_idx').on(t.productId),
    ],
  )
  .enableRLS();

export const productImages = pos
  .table(
    'product_images',
    {
      id: id(),
      tenantId: tenantId(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'cascade' }),
      // tenants/<tenantId>/products/<productId>/<uuid>.<ext> — the U8 purge deletes the tenants/<id>/ prefix.
      storageKey: text('storage_key').notNull().unique(),
      contentType: text('content_type').notNull(),
      sizeBytes: integer('size_bytes').notNull(),
      createdAt: createdAt(),
    },
    (t) => [index('product_images_product_idx').on(t.productId)],
  )
  .enableRLS();

// UMK-1985: other units a product is sold in (dus = 24 pcs) at a fixed price per unit. The base unit is
// products.unit / products.selling_price; stock is always kept in base units. A sale line snapshots the
// unit's name, multiplier and price, so editing or removing a row here never changes a past sale.
export const productUnits = pos
  .table(
    'product_units',
    {
      id: id(),
      tenantId: tenantId(),
      // Same tenant as the product: the catalog service checks the product before every write.
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'cascade' }),
      name: text('name').notNull(),
      // Base units in one of this unit.
      unitQty: integer('unit_qty').notNull(),
      price: rupiah('price').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('product_units_product_name_uq').on(
        t.productId,
        sql`lower(${t.name})`,
      ),
      index('product_units_tenant_idx').on(t.tenantId),
      check('product_units_ck', sql`${t.unitQty} >= 2 and ${t.price} > 0`),
    ],
  )
  .enableRLS();

// UMK-1985: wholesale tiers, per base unit: from `min_qty` base units of the product in one cart (all its
// lines, a dus counted as its base units) a base-unit line costs `price`.
export const productPriceTiers = pos
  .table(
    'product_price_tiers',
    {
      id: id(),
      tenantId: tenantId(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'cascade' }),
      minQty: integer('min_qty').notNull(),
      price: rupiah('price').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('product_price_tiers_product_min_uq').on(
        t.productId,
        t.minQty,
      ),
      index('product_price_tiers_tenant_idx').on(t.tenantId),
      check('product_price_tiers_ck', sql`${t.minQty} >= 2 and ${t.price} > 0`),
    ],
  )
  .enableRLS();

// UMK-2385 RM1: menu options. A group ("Level pedas": pick exactly 1; "Topping": pick 0 to 3) belongs to the store and
// is attached to many products in order, so editing it once changes every product that uses it. An option may add a
// price per unit. A sale copies the chosen options onto `sale_line_options`, so editing or deleting one here never
// changes a past receipt.
export const MAX_OPTIONS_PER_GROUP = 10;
export const MAX_GROUPS_PER_PRODUCT = 5;

export const optionGroups = pos
  .table(
    'option_groups',
    {
      id: id(),
      tenantId: tenantId(),
      name: text('name').notNull(),
      // How many options a line of a product with this group must and may have: min 0 = optional, min 1 = required.
      minSelect: integer('min_select').notNull().default(0),
      maxSelect: integer('max_select').notNull().default(1),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      uniqueIndex('option_groups_tenant_name_uq').on(
        t.tenantId,
        sql`lower(${t.name})`,
      ),
      check(
        'option_groups_select_ck',
        sql`${t.minSelect} >= 0 and ${t.maxSelect} >= 1 and ${t.minSelect} <= ${t.maxSelect} and ${t.maxSelect} <= 10`,
      ),
    ],
  )
  .enableRLS();

export const options = pos
  .table(
    'options',
    {
      id: id(),
      tenantId: tenantId(),
      // Same tenant as the group: the options service checks the group before every write.
      groupId: uuid('group_id')
        .notNull()
        .references(() => optionGroups.id, { onDelete: 'cascade' }),
      name: text('name').notNull(),
      // Rupiah added to one unit of the line; 0 for a free choice ("Tidak pedas").
      price: rupiah('price').notNull().default(0),
      // Off = not offered at the till (sold out today), kept for the group's order and past receipts.
      isActive: boolean('is_active').notNull().default(true),
      position: integer('position').notNull().default(0),
      // UMK-2385 RM1b and RM4: the product this option uses, `product_qty` base units per unit sold: an ingredient
      // ("Susu oat", 30 ml) or a menu item chosen in a paket's slot ("Es teh", 1). Drawn from stock and costed when sold,
      // and printed at that product's kitchen station. Same tenant, checked by the options service.
      productId: uuid('product_id').references(() => products.id, {
        onDelete: 'restrict',
      }),
      productQty: integer('product_qty').notNull().default(1),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      uniqueIndex('options_group_name_uq').on(t.groupId, sql`lower(${t.name})`),
      index('options_tenant_idx').on(t.tenantId),
      check('options_price_ck', sql`${t.price} >= 0`),
      check(
        'options_product_qty_ck',
        sql`${t.productQty} between 1 and 100000`,
      ),
    ],
  )
  .enableRLS();

export const productOptionGroups = pos
  .table(
    'product_option_groups',
    {
      id: id(),
      tenantId: tenantId(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'cascade' }),
      groupId: uuid('group_id')
        .notNull()
        .references(() => optionGroups.id, { onDelete: 'cascade' }),
      position: integer('position').notNull().default(0),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('product_option_groups_uq').on(t.productId, t.groupId),
      index('product_option_groups_group_idx').on(t.groupId),
      index('product_option_groups_tenant_idx').on(t.tenantId),
    ],
  )
  .enableRLS();

/**
 * UMK-2385 RM4 (design 77): a paket's fixed items ("Nasi putih, Ayam goreng"), `qty` base units of each per paket sold.
 * Both products are of the same tenant (checked by the bundles service); a component is never itself a paket.
 */
export const bundleItems = pos
  .table(
    'bundle_items',
    {
      id: id(),
      tenantId: tenantId(),
      bundleId: uuid('bundle_id')
        .notNull()
        .references(() => products.id, { onDelete: 'cascade' }),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'restrict' }),
      qty: integer('qty').notNull().default(1),
      position: integer('position').notNull().default(0),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('bundle_items_uq').on(t.bundleId, t.productId),
      index('bundle_items_tenant_idx').on(t.tenantId),
      index('bundle_items_product_idx').on(t.productId),
      check('bundle_items_qty_ck', sql`${t.qty} between 1 and 1000`),
      check('bundle_items_self_ck', sql`${t.bundleId} <> ${t.productId}`),
    ],
  )
  .enableRLS();
