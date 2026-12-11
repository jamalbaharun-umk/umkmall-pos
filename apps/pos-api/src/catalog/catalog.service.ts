import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { StockService } from '../stock/stock.service';
import { RecipeStock } from '../recipes/recipe-stock.service';
import { fieldError } from '../common/validation';
import { storeToday } from '../common/store-day';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  categories,
  productBarcodes,
  productImages,
  productPriceTiers,
  products,
  productUnits,
  productVariantGroups,
  stockBatches,
  isStocked,
  STOCKED_TYPES,
} from '../db/schema';
import {
  belowCostWarning,
  pricingIssues,
  pricingWarnings,
  type PriceTier,
  type ProductPricing,
  type ProductUnit,
} from './pricing';
import { loadPricing, type StoredPricing } from './pricing-store';
import { lockSkuNumbering, skuPrefix } from './sku-lock';
import type {
  ProductCreate,
  QuickProductCreate,
  ProductQuery,
  ProductUpdate,
} from './catalog.schemas';
import { detectImage, OBJECT_STORAGE, type ObjectStorage } from './storage';

/** a6-06: how many days ahead a batch's expiry counts as "Segera kedaluwarsa" (the dashboard widget's default). */
export const EXPIRING_DAYS = 30;
import {
  type AuditActor,
  recordAgentAudit,
  recordAudit,
} from '../audit/record';
import {
  storefrontReady,
  storefrontRefusal,
  storefrontRefused,
} from '../storefront/storefront';
import { containing, type ListQuery } from '../common/paging';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// Postgres unique violations → 409 on the field, with a stable, internals-free message.
const CONFLICTS: Record<string, [field: string, message: string]> = {
  categories_tenant_name_uq: ['name', 'Nama kategori sudah dipakai'],
  products_tenant_sku_uq: ['sku', 'SKU sudah dipakai produk lain'],
  product_barcodes_tenant_code_uq: [
    'barcodes',
    'Barcode sudah dipakai produk lain',
  ],
};

function pgError(e: unknown): { code?: string; constraint_name?: string } {
  // drizzle wraps the driver error in `cause`.
  const err = e as { code?: string; cause?: unknown };
  return err.code ? err : (err.cause ?? {});
}

function conflictOf(e: unknown): [string, string] | null {
  const pg = pgError(e);
  return pg.code === '23505'
    ? (CONFLICTS[pg.constraint_name ?? ''] ?? null)
    : null;
}

function rethrow(e: unknown): never {
  const hit = conflictOf(e);
  if (hit) throw fieldError(hit[0], hit[1], 409);
  throw e;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const productColumns = {
  id: products.id,
  categoryId: products.categoryId,
  categoryName: categories.name,
  name: products.name,
  sku: products.sku,
  unit: products.unit,
  costPrice: products.costPrice,
  sellingPrice: products.sellingPrice,
  ojolPrice: products.ojolPrice,
  type: products.type,
  isActive: products.isActive,
  storefront: products.storefront,
  lowStockThreshold: products.lowStockThreshold,
  // UMK-2163: the till shows a group's variants as one tile with a size/colour picker.
  variantGroupId: products.variantGroupId,
  variantGroupName: productVariantGroups.name,
  variantSize: products.variantSize,
  variantColor: products.variantColor,
  createdAt: products.createdAt,
  updatedAt: products.updatedAt,
};

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** UMK-2130: where a product made from the till goes until the owner files it. */
export const QUICK_CATEGORY = 'Lainnya';
export const DEFAULT_CATEGORY = 'Umum';

@Injectable()
export class CatalogService {
  constructor(
    @InjectDb() private readonly db: Db,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    private readonly stock: StockService,
    private readonly recipeStock: RecipeStock,
  ) {}

  // ---------- categories ----------

  listCategories(tenantId: string) {
    return this.db
      .select({
        id: categories.id,
        name: categories.name,
        createdAt: categories.createdAt,
      })
      .from(categories)
      .where(this.liveCategory(tenantId))
      .orderBy(asc(categories.name));
  }

  /** One category's name, for a picker that names its value before any search (design 71). */
  async getCategory(tenantId: string, id: string) {
    const [row] = await this.db
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(and(this.liveCategory(tenantId), eq(categories.id, id)));
    if (!row) throw new NotFoundException();
    return row;
  }

  /** One page by name (design 71); `q` matches the name. */
  async pageCategories(tenantId: string, q: ListQuery & { page: number }) {
    const where = and(
      this.liveCategory(tenantId),
      q.q ? ilike(categories.name, containing(q.q)) : undefined,
    );
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(categories)
      .where(where);
    const data = await this.db
      .select({
        id: categories.id,
        name: categories.name,
        createdAt: categories.createdAt,
      })
      .from(categories)
      .where(where)
      .orderBy(asc(categories.name), asc(categories.id))
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage);
    return { data, total, page: q.page, perPage: q.perPage };
  }

  async createCategory(tenantId: string, name: string, actor?: AuditActor) {
    try {
      return await this.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(categories)
          .values({ tenantId, name })
          .returning({
            id: categories.id,
            name: categories.name,
            createdAt: categories.createdAt,
          });
        await recordAgentAudit(tx, actor, 'agent_category_create', {
          target: { type: 'category', id: row.id, label: name },
        });
        return row;
      });
    } catch (e) {
      rethrow(e);
    }
  }

  async updateCategory(tenantId: string, id: string, name: string) {
    try {
      const [row] = await this.db
        .update(categories)
        .set({ name, updatedAt: new Date() })
        .where(and(this.liveCategory(tenantId), eq(categories.id, id)))
        .returning({
          id: categories.id,
          name: categories.name,
          createdAt: categories.createdAt,
        });
      if (!row) throw new NotFoundException();
      return row;
    } catch (e) {
      rethrow(e);
    }
  }

  private liveCategory(tenantId: string) {
    return and(eq(categories.tenantId, tenantId), isNull(categories.deletedAt));
  }

  /**
   * A category with live products is refused with their count. One that only deleted products still point to (their
   * sales history needs it) is marked deleted; an unused one is removed.
   */
  async deleteCategory(tenantId: string, id: string) {
    const live = () => this.liveProductsIn(tenantId, id);
    const inUse = await live();
    if (inUse > 0) throw categoryInUse(inUse);
    const [row] = await this.db
      .delete(categories)
      .where(and(this.liveCategory(tenantId), eq(categories.id, id)))
      .returning({ id: categories.id })
      .catch(async (e: unknown) => {
        if (pgError(e).code !== '23503') throw e;
        // Referenced: by deleted products only, unless one was made since the count.
        const now = await live();
        if (now > 0) throw categoryInUse(now);
        return this.db
          .update(categories)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(and(this.liveCategory(tenantId), eq(categories.id, id)))
          .returning({ id: categories.id });
      });
    if (!row) throw new NotFoundException();
  }

  private async liveProductsIn(tenantId: string, categoryId: string) {
    const [row] = await this.db
      .select({ n: count() })
      .from(products)
      .where(and(this.live(tenantId), eq(products.categoryId, categoryId)));
    return row.n;
  }

  // ---------- products ----------

  private live(tenantId: string) {
    return and(eq(products.tenantId, tenantId), isNull(products.deletedAt));
  }

  async listProducts(tenantId: string, q: ProductQuery) {
    const filters = [this.live(tenantId)];
    if (q.sku) filters.push(eq(products.sku, q.sku));
    if (q.type) filters.push(eq(products.type, q.type));
    // UMK-2125: the till lists what can be sold (never an ingredient); the stock pickers list the stocked types.
    if (q.use === 'sale') filters.push(ne(products.type, 'ingredient'));
    if (q.use === 'stock')
      filters.push(inArray(products.type, [...STOCKED_TYPES]));
    if (q.use === 'purchase')
      filters.push(inArray(products.type, [...STOCKED_TYPES, 'non_stock']));
    if (q.active) filters.push(eq(products.isActive, q.active === 'true'));
    if (q.ids) filters.push(inArray(products.id, q.ids));
    if (q.variantGroupId)
      filters.push(eq(products.variantGroupId, q.variantGroupId));
    if (q.barcode)
      filters.push(
        sql`exists (select 1 from ${productBarcodes} b where b.product_id = ${products.id} and b.code = ${q.barcode})`,
      );
    // UMK-2165: every word must match somewhere, so "kaos hitam" finds "Kaos Polos Hitam S".
    for (const word of (q.q ?? '').split(/\s+/).filter(Boolean).slice(0, 8)) {
      const like = `%${escapeLike(word)}%`;
      filters.push(
        or(
          ilike(products.name, like),
          ilike(products.sku, like),
          sql`exists (select 1 from ${productBarcodes} b where b.product_id = ${products.id} and b.code ilike ${like})`,
        ),
      );
    }
    // The till's category tabs follow the search, never the category itself (every tab stays reachable).
    const facetWhere = and(...filters);
    if (q.categoryId) filters.push(eq(products.categoryId, q.categoryId));
    // Counts for the "Menipis (n)" / "Habis (n)" filters follow the search and category, not the stock filter.
    const countsWhere = and(...filters);
    if (q.stock) filters.push(this.stockStateIs(tenantId, q.stock));
    // "Modal belum diisi" is about what is sold: an ingredient's cost comes from its purchases (UMK-2125), and the
    // products summary tile counts the same set.
    if (q.cost === 'missing')
      filters.push(eq(products.costPrice, 0), ne(products.type, 'ingredient'));
    if (q.storefront === 'ready') filters.push(storefrontReady);
    const where = and(...filters);
    const [rows, [{ total }], stockCounts] = await Promise.all([
      this.db
        .select(productColumns)
        .from(products)
        .innerJoin(categories, eq(categories.id, products.categoryId))
        .leftJoin(
          productVariantGroups,
          eq(productVariantGroups.id, products.variantGroupId),
        )
        .where(where)
        .orderBy(...this.order(tenantId, q.sort))
        .limit(q.perPage)
        .offset((q.page - 1) * q.perPage),
      this.db.select({ total: count() }).from(products).where(where),
      this.stockCounts(tenantId, countsWhere),
    ]);
    const facets =
      q.facets === 'categories'
        ? await this.db
            .select({
              id: categories.id,
              name: categories.name,
              count: sql<number>`count(*)::int`,
            })
            .from(products)
            .innerJoin(categories, eq(categories.id, products.categoryId))
            .where(facetWhere)
            .groupBy(categories.id, categories.name)
            .orderBy(asc(categories.name), asc(categories.id))
        : undefined;
    const [codes, pricing, onHand, makeable, produced] = await Promise.all([
      this.barcodesOf(rows.map((r) => r.id)),
      loadPricing(
        this.db,
        tenantId,
        rows.map((r) => r.id),
      ),
      this.stock.onHand(
        tenantId,
        rows.filter((r) => isStocked(r.type)).map((r) => r.id),
      ),
      this.recipeStock.makeable(
        tenantId,
        rows.map((r) => r.id),
      ),
      this.recipeStock.produced(
        tenantId,
        rows.map((r) => r.id),
      ),
    ]);
    return {
      data: rows.map((r) => ({
        ...this.present(r, codes.get(r.id) ?? [], pricing.get(r.id)),
        // Only stocked types (product, ingredient) track stock; service and non_stock rows answer null.
        stock: isStocked(r.type) ? (onHand[r.id] ?? 0) : null,
        // UMK-2162: a recipe that deducts on sale sells from its ingredients: `makeable` portions ("Bisa dibuat 12",
        // 0 = "Bahan kurang"), or null while no ingredient has stock yet ("Stok bahan belum diisi").
        deductsIngredients: makeable.has(r.id),
        makeable: makeable.get(r.id) ?? null,
        // a7-02: its stock is made in Produksi from a recipe.
        madeInProduction: produced.has(r.id),
      })),
      page: q.page,
      perPage: q.perPage,
      total,
      stockCounts: {
        low: stockCounts.low,
        out: stockCounts.out,
        expiring: stockCounts.expiring,
      },
      // UMK-2130: "Modal belum diisi (n)", following the search and category like the stock counts.
      costMissingCount: stockCounts.costMissing,
      ...(facets ? { categories: facets } : {}),
    };
  }

  /**
   * The filter chips' counts over `where`: the same rules as `stockStateIs`, with the batches read once per product
   * (one lateral sum) instead of once per rule. Four correlated sums over a 10 000-product store took ~50 ms a list
   * (perf/README.md).
   */
  private async stockCounts(tenantId: string, where: SQL | undefined) {
    const stocked = inArray(products.type, [...STOCKED_TYPES]);
    // g67L-02: "Menipis" and "Habis" count what is on sale, like the products summary ("Perlu perhatian", "Status
    // stok"), so a hidden product at 0 never makes the tab and the summary disagree.
    const onSale = sql`${stocked} and ${products.isActive}`;
    const [row] = await this.db.execute<{
      low: number;
      out: number;
      expiring: number;
      costMissing: number;
    }>(sql`
      select count(*) filter (where ${onSale} and b.on_hand > 0 and b.on_hand <= ${products.lowStockThreshold})::int as low,
             count(*) filter (where ${onSale} and b.on_hand = 0)::int as out,
             count(*) filter (where ${stocked} and b.expiring)::int as expiring,
             count(*) filter (where ${products.costPrice} = 0 and ${products.type} <> 'ingredient')::int as "costMissing"
        from ${products}
        cross join lateral (
          select coalesce(sum(sb.qty_remaining), 0) as on_hand,
                 coalesce(bool_or(sb.qty_remaining > 0 and sb.expires_at is not null
                   and sb.expires_at <= ${storeToday(tenantId)}::date + ${EXPIRING_DAYS}::int), false) as expiring
            from ${stockBatches} sb
           where sb.product_id = ${products.id} and sb.tenant_id = ${tenantId}) b
       where ${where}`);
    return row;
  }

  private onHandSql(tenantId: string) {
    return sql`coalesce((select sum(b.qty_remaining) from ${stockBatches} b where b.product_id = ${products.id} and b.tenant_id = ${tenantId}), 0)`;
  }

  /** a6-04: the list's order; the id last keeps pages stable. */
  private order(tenantId: string, sort: ProductQuery['sort']) {
    const stocked = inArray(products.type, [...STOCKED_TYPES]);
    switch (sort) {
      case 'name':
        return [asc(sql`lower(${products.name})`), asc(products.id)];
      case 'price':
        return [asc(products.sellingPrice), asc(products.id)];
      case 'stock':
        return [
          sql`case when ${stocked} then ${this.onHandSql(tenantId)} end asc nulls last`,
          asc(sql`lower(${products.name})`),
          asc(products.id),
        ];
      default:
        return [desc(products.createdAt), desc(products.id)];
    }
  }

  /**
   * On-hand from the batches (the only truth, see StockService.onHand) against the product's threshold; or (a6-06)
   * a batch with stock whose expiry is at most EXPIRING_DAYS after the store's today, past dates included.
   */
  private stockStateIs(tenantId: string, state: 'low' | 'out' | 'expiring') {
    const onHand = this.onHandSql(tenantId);
    const stocked = inArray(products.type, [...STOCKED_TYPES]);
    if (state === 'expiring')
      return sql`(${stocked} and exists (select 1 from ${stockBatches} b where b.product_id = ${products.id}
        and b.tenant_id = ${tenantId} and b.qty_remaining > 0 and b.expires_at is not null
        and b.expires_at <= ${storeToday(tenantId)}::date + ${EXPIRING_DAYS}::int))`;
    // Only what is on sale, like the counts (g67L-02).
    return state === 'out'
      ? sql`(${stocked} and ${products.isActive} and ${onHand} = 0)`
      : sql`(${stocked} and ${products.isActive} and ${onHand} > 0 and ${onHand} <= ${products.lowStockThreshold})`;
  }

  async getProduct(tenantId: string, id: string) {
    const [row] = await this.db
      .select(productColumns)
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .leftJoin(
        productVariantGroups,
        eq(productVariantGroups.id, products.variantGroupId),
      )
      .where(and(this.live(tenantId), eq(products.id, id)));
    if (!row) throw new NotFoundException();
    const [codes, pricing, images] = await Promise.all([
      this.barcodesOf([id]),
      loadPricing(this.db, tenantId, [id]),
      this.db
        .select({
          id: productImages.id,
          contentType: productImages.contentType,
          sizeBytes: productImages.sizeBytes,
        })
        .from(productImages)
        .where(
          and(
            eq(productImages.tenantId, tenantId),
            eq(productImages.productId, id),
          ),
        )
        .orderBy(asc(productImages.createdAt)),
    ]);
    return {
      ...this.present(row, codes.get(id) ?? [], pricing.get(id)),
      images,
    };
  }

  /** `awaitingPrice` is the onboarding template's mark ("Isi harga"); no client input sets it. */
  async createProduct(
    tenantId: string,
    input: ProductCreate,
    {
      awaitingPrice = false,
      actor,
    }: { awaitingPrice?: boolean; actor?: AuditActor } = {},
  ) {
    const categoryId =
      input.categoryId ??
      (await this.namedCategory(tenantId, DEFAULT_CATEGORY));
    const category = await this.requireCategory(tenantId, categoryId);
    const pricing: ProductPricing = {
      unit: input.unit ?? 'PCS',
      sellingPrice: input.sellingPrice,
      units: input.units ?? [],
      tiers: input.priceTiers ?? [],
    };
    this.assertPricing(pricing);
    if (input.storefront) {
      const refused = storefrontRefusal({
        isActive: input.isActive ?? true,
        type: input.type ?? 'product',
        sellingPrice: input.sellingPrice,
      });
      if (refused) throw storefrontRefused(refused);
    }
    const generate = !input.sku;
    // A generated SKU can race another create; retry with the next number.
    for (let attempt = 0; ; attempt++) {
      try {
        const id = await this.db.transaction(async (tx) => {
          const sku = generate
            ? await this.nextSku(
                tx,
                tenantId,
                category.name,
                input.name,
                attempt,
              )
            : input.sku!;
          const [row] = await tx
            .insert(products)
            .values({
              tenantId,
              categoryId,
              name: input.name,
              sku,
              unit: pricing.unit,
              costPrice: input.costPrice,
              sellingPrice: input.sellingPrice,
              ojolPrice: input.ojolPrice ?? null,
              type: input.type,
              isActive: input.isActive,
              storefront: input.storefront,
              lowStockThreshold: input.lowStockThreshold,
              awaitingPrice,
            })
            .returning({ id: products.id });
          await this.replaceBarcodes(
            tx,
            tenantId,
            row.id,
            input.barcodes ?? [],
          );
          await this.replaceUnits(tx, tenantId, row.id, pricing.units);
          await this.replaceTiers(tx, tenantId, row.id, pricing.tiers);
          // UMK-2171: a product UMKMall's agent made shows in Log aktivitas.
          if (actor?.kind === 'agent')
            await recordAudit(tx, actor, 'agent_product_create', {
              target: { type: 'product', id: row.id, label: input.name },
              details: { productId: row.id },
            });
          return row.id;
        });
        return {
          ...(await this.getProduct(tenantId, id)),
          warnings: [
            ...belowCostWarning(
              input.costPrice ?? 0,
              input.sellingPrice,
              pricing.unit,
            ),
            ...pricingWarnings(pricing),
          ],
        };
      } catch (e) {
        if (
          generate &&
          attempt < 3 &&
          conflictOf(e) === CONFLICTS.products_tenant_sku_uq
        )
          continue;
        await this.throwNamedConflict(tenantId, e, input);
        rethrow(e);
      }
    }
  }

  /**
   * UMK-2130 "Produk cepat": a `non_stock` product in the store's "Lainnya" category (made the first time, found
   * ignoring case after that), SKU generated, cost 0 when not given (flagged "Modal belum diisi").
   */
  async createQuickProduct(tenantId: string, input: QuickProductCreate) {
    const categoryId = await this.namedCategory(tenantId, QUICK_CATEGORY);
    return this.createProduct(tenantId, {
      categoryId,
      name: input.name,
      sellingPrice: input.sellingPrice,
      costPrice: input.costPrice,
      type: 'non_stock',
      barcodes: input.barcode ? [input.barcode] : undefined,
    });
  }

  /** The id of the store's category of this name (ignoring case), made if it has none (a race answers the other insert's row). */
  private async namedCategory(tenantId: string, name: string): Promise<string> {
    const find = async () =>
      (
        await this.db
          .select({ id: categories.id })
          .from(categories)
          .where(
            and(
              this.liveCategory(tenantId),
              sql`lower(${categories.name}) = lower(${name})`,
            ),
          )
      )[0]?.id;
    const found = await find();
    if (found) return found;
    const [row] = await this.db
      .insert(categories)
      .values({ tenantId, name })
      .onConflictDoNothing()
      .returning({ id: categories.id });
    return row?.id ?? (await find());
  }

  /**
   * a6-11: a SKU or barcode another product already has is answered with that product's name, so the owner knows
   * which one to open ("SKU sudah dipakai Teh Botol"). Anything else falls through to `rethrow`.
   */
  private async throwNamedConflict(
    tenantId: string,
    e: unknown,
    input: { sku?: string; barcodes?: string[] },
    selfId?: string,
  ): Promise<void> {
    const hit = conflictOf(e);
    if (hit === CONFLICTS.products_tenant_sku_uq && input.sku) {
      const [other] = await this.db
        .select({ name: products.name })
        .from(products)
        .where(
          and(
            eq(products.tenantId, tenantId),
            eq(products.sku, input.sku),
            // The unique index covers live products only: a deleted one with the same SKU is never the clash.
            isNull(products.deletedAt),
            selfId ? ne(products.id, selfId) : undefined,
          ),
        )
        .limit(1);
      if (other)
        throw fieldError('sku', `SKU sudah dipakai ${other.name}`, 409);
    }
    if (
      hit === CONFLICTS.product_barcodes_tenant_code_uq &&
      input.barcodes?.length
    ) {
      const [other] = await this.db
        .select({ code: productBarcodes.code, name: products.name })
        .from(productBarcodes)
        .innerJoin(products, eq(products.id, productBarcodes.productId))
        .where(
          and(
            eq(productBarcodes.tenantId, tenantId),
            inArray(productBarcodes.code, input.barcodes),
            isNull(products.deletedAt),
            selfId ? ne(productBarcodes.productId, selfId) : undefined,
          ),
        )
        .limit(1);
      if (other)
        throw fieldError(
          'barcodes',
          `Barcode ${other.code} sudah dipakai ${other.name}`,
          409,
        );
    }
  }

  async updateProduct(tenantId: string, id: string, input: ProductUpdate) {
    const [current] = await this.db
      .select({
        costPrice: products.costPrice,
        sellingPrice: products.sellingPrice,
      })
      .from(products)
      .where(and(this.live(tenantId), eq(products.id, id)));
    if (!current) throw new NotFoundException();
    if (input.categoryId)
      await this.requireCategory(tenantId, input.categoryId);
    // a6-12: a selling price under the cost is saved and answered as a warning (below), not refused.
    const cost = input.costPrice ?? current.costPrice;
    const selling = input.sellingPrice ?? current.sellingPrice;
    const { barcodes, units, priceTiers, ...fields } = input;
    let pricing: ProductPricing;
    try {
      pricing = await this.db.transaction(async (tx) => {
        // The row lock makes "read the stored units and tiers, check, write" one step per product.
        const [locked] = await tx
          .select({
            unit: products.unit,
            sellingPrice: products.sellingPrice,
            isActive: products.isActive,
            type: products.type,
            storefront: products.storefront,
          })
          .from(products)
          .where(and(this.live(tenantId), eq(products.id, id)))
          .for('update');
        if (!locked) throw new NotFoundException();
        // V3-13: turning the switch on is refused for a product that cannot be shown, judged on the saved result.
        if (fields.storefront === true) {
          const refused = storefrontRefusal({
            isActive: fields.isActive ?? locked.isActive,
            type: fields.type ?? locked.type,
            sellingPrice: fields.sellingPrice ?? locked.sellingPrice,
          });
          if (refused) throw storefrontRefused(refused);
        }
        const stored = (await loadPricing(tx, tenantId, [id])).get(id);
        const merged: ProductPricing = {
          unit: fields.unit ?? locked.unit,
          sellingPrice: fields.sellingPrice ?? locked.sellingPrice,
          units: units ?? stored?.units ?? [],
          tiers: priceTiers ?? stored?.tiers ?? [],
        };
        this.assertPricing(merged, priceTiers ? 'priceTiers' : 'sellingPrice');
        // A price or going on sale ends a template product's wait for "Isi harga".
        const priced =
          fields.isActive === true || (fields.sellingPrice ?? 0) > 0;
        await tx
          .update(products)
          .set({
            ...fields,
            ...(priced && { awaitingPrice: false }),
            updatedAt: new Date(),
          })
          .where(and(this.live(tenantId), eq(products.id, id)));
        if (barcodes) await this.replaceBarcodes(tx, tenantId, id, barcodes);
        if (units) await this.replaceUnits(tx, tenantId, id, units);
        if (priceTiers) await this.replaceTiers(tx, tenantId, id, priceTiers);
        return merged;
      });
    } catch (e) {
      await this.throwNamedConflict(tenantId, e, input, id);
      rethrow(e);
    }
    return {
      ...(await this.getProduct(tenantId, id)),
      warnings: [
        ...belowCostWarning(cost, selling, pricing.unit),
        ...pricingWarnings(pricing),
      ],
    };
  }

  async deleteProduct(tenantId: string, id: string) {
    const images = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(products)
        .set({ deletedAt: new Date() })
        .where(and(this.live(tenantId), eq(products.id, id)))
        .returning({ id: products.id });
      if (!row) throw new NotFoundException();
      // Free the barcodes for reuse; drop the image rows (bytes deleted after commit).
      await tx
        .delete(productBarcodes)
        .where(
          and(
            eq(productBarcodes.tenantId, tenantId),
            eq(productBarcodes.productId, id),
          ),
        );
      return tx
        .delete(productImages)
        .where(
          and(
            eq(productImages.tenantId, tenantId),
            eq(productImages.productId, id),
          ),
        )
        .returning({ key: productImages.storageKey });
    });
    await Promise.all(images.map((i) => this.storage.delete(i.key)));
  }

  // ---------- images ----------

  async addImage(
    tenantId: string,
    productId: string,
    file: { buffer: Buffer } | undefined,
    actor?: AuditActor,
  ) {
    await this.requireProduct(tenantId, productId);
    const kind =
      file && file.buffer.length <= MAX_IMAGE_BYTES
        ? detectImage(file.buffer)
        : null;
    if (!file || !kind) {
      throw fieldError(
        'file',
        'Gambar harus JPG, PNG atau WebP, maksimal 2 MB',
      );
    }
    const storageKey = `tenants/${tenantId}/products/${productId}/${randomUUID()}.${kind.ext}`;
    await this.storage.put(storageKey, file.buffer);
    try {
      return await this.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(productImages)
          .values({
            tenantId,
            productId,
            storageKey,
            contentType: kind.contentType,
            sizeBytes: file.buffer.length,
          })
          .returning({
            id: productImages.id,
            contentType: productImages.contentType,
            sizeBytes: productImages.sizeBytes,
          });
        await recordAgentAudit(tx, actor, 'agent_photo_add', {
          target: { type: 'product', id: productId },
          details: { productId, imageId: row.id },
        });
        return row;
      });
    } catch (e) {
      await this.storage.delete(storageKey);
      throw e;
    }
  }

  private async findImage(
    tenantId: string,
    productId: string,
    imageId: string,
  ) {
    await this.requireProduct(tenantId, productId);
    const [image] = await this.db
      .select({
        key: productImages.storageKey,
        contentType: productImages.contentType,
      })
      .from(productImages)
      .where(
        and(
          eq(productImages.tenantId, tenantId),
          eq(productImages.productId, productId),
          eq(productImages.id, imageId),
        ),
      );
    if (!image) throw new NotFoundException();
    return image;
  }

  async getImage(tenantId: string, productId: string, imageId: string) {
    const image = await this.findImage(tenantId, productId, imageId);
    const body = await this.storage.get(image.key);
    if (!body) throw new NotFoundException();
    return { body, contentType: image.contentType };
  }

  async deleteImage(tenantId: string, productId: string, imageId: string) {
    const image = await this.findImage(tenantId, productId, imageId);
    await this.db
      .delete(productImages)
      .where(
        and(
          eq(productImages.tenantId, tenantId),
          eq(productImages.id, imageId),
        ),
      );
    await this.storage.delete(image.key);
  }

  // ---------- helpers ----------

  private async requireCategory(tenantId: string, id: string) {
    const [row] = await this.db
      .select({ name: categories.name })
      .from(categories)
      .where(and(this.liveCategory(tenantId), eq(categories.id, id)));
    // 422, not 404: the category is a field of the payload, not the resource in the path.
    if (!row) throw fieldError('categoryId', 'Kategori tidak ditemukan');
    return row;
  }

  private async requireProduct(tenantId: string, id: string) {
    const [row] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(and(this.live(tenantId), eq(products.id, id)));
    if (!row) throw new NotFoundException();
  }

  /** CAT-NAM-0001: letters/digits only, never a space (Lakasir flaw 9). */
  private async nextSku(
    tx: Tx,
    tenantId: string,
    category: string,
    name: string,
    bump: number,
  ) {
    const prefix = skuPrefix(category, name);
    await lockSkuNumbering(tx, tenantId);
    const [{ n }] = await tx
      .select({ n: count() })
      .from(products)
      .where(eq(products.tenantId, tenantId));
    return `${prefix}-${String(n + 1 + bump).padStart(4, '0')}`;
  }

  private async replaceBarcodes(
    tx: Tx,
    tenantId: string,
    productId: string,
    codes: string[],
  ) {
    await tx
      .delete(productBarcodes)
      .where(
        and(
          eq(productBarcodes.tenantId, tenantId),
          eq(productBarcodes.productId, productId),
        ),
      );
    if (codes.length)
      await tx
        .insert(productBarcodes)
        .values(codes.map((code) => ({ tenantId, productId, code })));
  }

  /** 422 on the first rule the product's units and tiers break (UMK-1985). */
  private assertPricing(
    pricing: ProductPricing,
    priceField: 'priceTiers' | 'sellingPrice' = 'priceTiers',
  ) {
    const [issue] = pricingIssues(pricing, priceField);
    if (issue) throw fieldError(issue.field, issue.message);
  }

  private async replaceUnits(
    tx: Tx,
    tenantId: string,
    productId: string,
    units: ProductUnit[],
  ) {
    await tx
      .delete(productUnits)
      .where(
        and(
          eq(productUnits.tenantId, tenantId),
          eq(productUnits.productId, productId),
        ),
      );
    if (units.length)
      await tx.insert(productUnits).values(
        units.map((u) => ({
          tenantId,
          productId,
          name: u.name,
          unitQty: u.unitQty,
          price: u.price,
        })),
      );
  }

  private async replaceTiers(
    tx: Tx,
    tenantId: string,
    productId: string,
    tiers: PriceTier[],
  ) {
    await tx
      .delete(productPriceTiers)
      .where(
        and(
          eq(productPriceTiers.tenantId, tenantId),
          eq(productPriceTiers.productId, productId),
        ),
      );
    if (tiers.length)
      await tx.insert(productPriceTiers).values(
        tiers.map((t) => ({
          tenantId,
          productId,
          minQty: t.minQty,
          price: t.price,
        })),
      );
  }

  private async barcodesOf(productIds: string[]) {
    const map = new Map<string, string[]>();
    if (!productIds.length) return map;
    const rows = await this.db
      .select({
        productId: productBarcodes.productId,
        code: productBarcodes.code,
      })
      .from(productBarcodes)
      .where(inArray(productBarcodes.productId, productIds))
      .orderBy(asc(productBarcodes.createdAt), asc(productBarcodes.code));
    for (const r of rows)
      map.set(r.productId, [...(map.get(r.productId) ?? []), r.code]);
    return map;
  }

  private present(
    {
      categoryName,
      ...row
    }: { categoryName: string; categoryId: string } & Record<string, unknown>,
    barcodes: string[],
    pricing?: StoredPricing,
  ) {
    return {
      ...row,
      category: { id: row.categoryId, name: categoryName },
      barcodes,
      // UMK-1985: other units (smallest pack first) and wholesale tiers per base unit (lowest quantity first).
      units: pricing?.units ?? [],
      priceTiers: pricing?.tiers ?? [],
    };
  }
}

const categoryInUse = (n: number) =>
  new ConflictException({
    message: `Kategori ini masih dipakai ${n} produk. Pindahkan produknya ke kategori lain dulu, baru kategori bisa dihapus.`,
    code: 'category_in_use',
  });
