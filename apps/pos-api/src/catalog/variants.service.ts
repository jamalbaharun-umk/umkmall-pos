import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { lockSkuNumbering } from './sku-lock';
import { and, count, eq, isNull } from 'drizzle-orm';
import { fieldError } from '../common/validation';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  categories,
  isStocked,
  products,
  productVariantGroups,
} from '../db/schema';
import { StockService } from '../stock/stock.service';
import { CatalogService } from './catalog.service';
import type {
  VariantGroupCreate,
  VariantInput,
  VariantsAdd,
  VariantUpdate,
} from './variants.schemas';
import { MAX_VARIANTS } from './variants.schemas';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const keyOf = (size?: string | null, color?: string | null) =>
  `${(size ?? '').toLowerCase()}|${(color ?? '').toLowerCase()}`;

/** Every size × colour the options make (one list alone when the other is empty). */
export function combinations(sizes: string[], colors: string[]) {
  const s = sizes.length ? sizes : [undefined];
  const c = colors.length ? colors : [undefined];
  return c.flatMap((color) => s.map((size) => ({ size, color })));
}

/** "Kaos Polos Hitam S": the name a variant sells under, so the receipt and a search by words find it. */
export const variantName = (
  name: string,
  size?: string | null,
  color?: string | null,
) => [name, color, size].filter(Boolean).join(' ');

/**
 * The variants checked against the combinations they must cover, exactly once each, with the option's own spelling.
 * `taken` are the keys a group already has (when options are added).
 */
export function checkVariants(
  sizes: string[],
  colors: string[],
  variants: VariantInput[],
  taken: Set<string> = new Set(),
) {
  if (!sizes.length && !colors.length)
    throw fieldError('sizes', 'Tambah minimal satu ukuran atau warna');
  const all = combinations(sizes, colors);
  if (all.length > MAX_VARIANTS)
    throw fieldError(
      'variants',
      `Maksimal ${MAX_VARIANTS} kombinasi; sekarang ${all.length}`,
    );
  const wanted = new Map(
    all
      .filter((c) => !taken.has(keyOf(c.size, c.color)))
      .map((c) => [keyOf(c.size, c.color), c]),
  );
  const seen = new Set<string>();
  const rows = variants.map((v) => {
    const key = keyOf(v.size, v.color);
    const combo = wanted.get(key);
    if (!combo || seen.has(key))
      throw fieldError(
        'variants',
        'Daftar kombinasi tidak cocok dengan ukuran dan warna',
      );
    seen.add(key);
    return { ...v, size: combo.size ?? null, color: combo.color ?? null };
  });
  if (seen.size !== wanted.size)
    throw fieldError(
      'variants',
      'Daftar kombinasi tidak cocok dengan ukuran dan warna',
    );
  return rows;
}

const union = (have: string[], add: string[]) => [
  ...have,
  ...add.filter((a) => !have.some((h) => h.toLowerCase() === a.toLowerCase())),
];

function isSkuConflict(e: unknown) {
  const err = e as { code?: string; constraint_name?: string; cause?: unknown };
  const pg = (err.code ? err : (err.cause ?? {})) as {
    code?: string;
    constraint_name?: string;
  };
  return pg.code === '23505' && pg.constraint_name === 'products_tenant_sku_uq';
}

const alnum = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

type Template = {
  categoryId: string;
  categoryName: string;
  name: string;
  unit: string;
  costPrice: number;
  type: 'product' | 'service' | 'non_stock';
};

/** UMK-2163 design 65: products sold in sizes and colours. */
@Injectable()
export class VariantsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly catalog: CatalogService,
    private readonly stock: StockService,
  ) {}

  async create(tenantId: string, actorId: string, input: VariantGroupCreate) {
    // A draft sent again after a lost answer: answer what it made.
    if (await this.groupRow(tenantId, input.id))
      return this.get(tenantId, input.id);
    const [category] = await this.db
      .select({ name: categories.name })
      .from(categories)
      .where(
        and(
          eq(categories.tenantId, tenantId),
          isNull(categories.deletedAt),
          eq(categories.id, input.categoryId),
        ),
      );
    if (!category) throw fieldError('categoryId', 'Kategori tidak ditemukan');
    const rows = checkVariants(input.sizes, input.colors, input.variants);
    const template: Template = {
      categoryId: input.categoryId,
      categoryName: category.name,
      name: input.name,
      unit: input.unit ?? 'PCS',
      costPrice: input.costPrice ?? 0,
      type: input.type ?? 'product',
    };
    this.assertCost(template.costPrice, rows);
    const made = await this.withSkuRetry((attempt) =>
      this.db.transaction(async (tx) => {
        const [group] = await tx
          .insert(productVariantGroups)
          .values({
            id: input.id,
            tenantId,
            name: input.name,
            sizes: input.sizes,
            colors: input.colors,
          })
          .onConflictDoNothing()
          .returning({ id: productVariantGroups.id });
        if (!group) return false;
        await this.insertVariants(
          tx,
          tenantId,
          actorId,
          input.id,
          template,
          rows,
          attempt,
        );
        return true;
      }),
    );
    // Lost the race to the same draft sent twice at once, or the id is not this store's.
    if (!made && !(await this.groupRow(tenantId, input.id)))
      throw new ConflictException('Draf varian sudah dipakai; buat draf baru');
    return this.get(tenantId, input.id);
  }

  async get(tenantId: string, id: string) {
    const group = await this.groupRow(tenantId, id);
    if (!group) throw new NotFoundException();
    const rows = await this.db
      .select({
        productId: products.id,
        name: products.name,
        sku: products.sku,
        size: products.variantSize,
        color: products.variantColor,
        sellingPrice: products.sellingPrice,
        type: products.type,
        unit: products.unit,
        isActive: products.isActive,
        categoryId: products.categoryId,
        categoryName: categories.name,
      })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(this.liveVariants(tenantId, id));
    // Every variant deleted: the product is gone.
    if (!rows.length) throw new NotFoundException();
    const onHand = await this.stock.onHand(
      tenantId,
      rows.filter((r) => isStocked(r.type)).map((r) => r.productId),
    );
    const pos = (list: string[], v: string | null) =>
      v === null
        ? -1
        : list.findIndex((o) => o.toLowerCase() === v.toLowerCase());
    rows.sort(
      (a, b) =>
        pos(group.colors, a.color) - pos(group.colors, b.color) ||
        pos(group.sizes, a.size) - pos(group.sizes, b.size),
    );
    return {
      id: group.id,
      name: group.name,
      sizes: group.sizes,
      colors: group.colors,
      categoryId: rows[0].categoryId,
      categoryName: rows[0].categoryName,
      unit: rows[0].unit,
      type: rows[0].type,
      variants: rows.map((r) => ({
        productId: r.productId,
        name: r.name,
        sku: r.sku,
        size: r.size,
        color: r.color,
        sellingPrice: r.sellingPrice,
        isActive: r.isActive,
        stock: isStocked(r.type) ? (onHand[r.productId] ?? 0) : null,
      })),
    };
  }

  /** New sizes and/or colours: the group's options grow and the new combinations become products. */
  async add(tenantId: string, actorId: string, id: string, input: VariantsAdd) {
    await this.withSkuRetry((attempt) =>
      this.db.transaction(async (tx) => {
        const [group] = await tx
          .select()
          .from(productVariantGroups)
          .where(
            and(
              eq(productVariantGroups.tenantId, tenantId),
              eq(productVariantGroups.id, id),
            ),
          )
          .for('update');
        if (!group) throw new NotFoundException();
        const live = await tx
          .select({
            size: products.variantSize,
            color: products.variantColor,
            categoryId: products.categoryId,
            categoryName: categories.name,
            unit: products.unit,
            costPrice: products.costPrice,
            type: products.type,
          })
          .from(products)
          .innerJoin(categories, eq(categories.id, products.categoryId))
          .where(this.liveVariants(tenantId, id));
        if (!live.length) throw new NotFoundException();
        // A size-only product cannot gain colours (its variants have none), and the other way round.
        if (
          (input.colors.length && !group.colors.length) ||
          (input.sizes.length && !group.sizes.length)
        )
          throw fieldError(
            input.colors.length && !group.colors.length ? 'colors' : 'sizes',
            'Produk ini dibuat tanpa pilihan ini; buat produk varian baru',
          );
        const sizes = union(group.sizes, input.sizes);
        const colors = union(group.colors, input.colors);
        // Only combinations with a new size or colour are made: one the owner deleted stays deleted (PR 149 review).
        const taken = new Set([
          ...live.map((v) => keyOf(v.size, v.color)),
          ...combinations(group.sizes, group.colors).map((c) =>
            keyOf(c.size, c.color),
          ),
        ]);
        const rows = checkVariants(sizes, colors, input.variants, taken);
        const t = live[0];
        const template: Template = {
          categoryId: t.categoryId,
          categoryName: t.categoryName,
          name: group.name,
          unit: t.unit,
          costPrice: t.costPrice,
          type: t.type as Template['type'],
        };
        this.assertCost(template.costPrice, rows);
        await this.insertVariants(
          tx,
          tenantId,
          actorId,
          id,
          template,
          rows,
          attempt,
        );
        await tx
          .update(productVariantGroups)
          .set({ sizes, colors, updatedAt: new Date() })
          .where(eq(productVariantGroups.id, id));
      }),
    );
    return this.get(tenantId, id);
  }

  /** "Ubah satu varian": price through the product rules; a stock count different from on-hand is a correction. */
  async update(
    tenantId: string,
    actorId: string,
    id: string,
    productId: string,
    input: VariantUpdate,
  ) {
    const [row] = await this.db
      .select({ type: products.type })
      .from(products)
      .where(and(this.liveVariants(tenantId, id), eq(products.id, productId)));
    if (!row) throw new NotFoundException();
    if (input.stock !== undefined && !isStocked(row.type))
      throw fieldError('stock', 'Produk ini tidak memakai stok');
    if (input.sellingPrice !== undefined)
      await this.catalog.updateProduct(tenantId, productId, {
        sellingPrice: input.sellingPrice,
      });
    if (input.stock !== undefined) {
      const target = input.stock;
      await this.db.transaction(async (tx) => {
        const onHand = await this.stock.lockedOnHand(tx, tenantId, productId);
        if (target === onHand) return;
        await this.stock.adjust(tx, {
          tenantId,
          productId,
          delta: target - onHand,
          reason: 'opname',
          refId: null,
          actorId,
        });
      });
    }
    return this.get(tenantId, id);
  }

  // ---------- helpers ----------

  private async groupRow(tenantId: string, id: string) {
    const [g] = await this.db
      .select()
      .from(productVariantGroups)
      .where(
        and(
          eq(productVariantGroups.tenantId, tenantId),
          eq(productVariantGroups.id, id),
        ),
      );
    return g;
  }

  private liveVariants(tenantId: string, groupId: string) {
    return and(
      eq(products.tenantId, tenantId),
      eq(products.variantGroupId, groupId),
      isNull(products.deletedAt),
    );
  }

  private assertCost(cost: number, rows: { sellingPrice: number }[]) {
    if (rows.some((r) => cost > r.sellingPrice))
      throw fieldError(
        'costPrice',
        'Harga modal tidak boleh melebihi harga jual',
      );
  }

  /** A generated SKU can race another create: the whole write runs again with the numbers bumped. */
  private async withSkuRetry<T>(run: (attempt: number) => Promise<T>) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await run(attempt);
      } catch (e) {
        if (attempt < 3 && isSkuConflict(e)) continue;
        throw e;
      }
    }
  }

  private async insertVariants(
    tx: Tx,
    tenantId: string,
    actorId: string,
    groupId: string,
    t: Template,
    rows: ReturnType<typeof checkVariants>,
    attempt: number,
  ) {
    const prefix = `${alnum(t.categoryName).slice(0, 3) || 'PRD'}-${alnum(t.name).slice(0, 3) || 'X'}`;
    await lockSkuNumbering(tx, tenantId);
    const [{ n }] = await tx
      .select({ n: count() })
      .from(products)
      .where(eq(products.tenantId, tenantId));
    for (const [i, r] of rows.entries()) {
      const [p] = await tx
        .insert(products)
        .values({
          tenantId,
          categoryId: t.categoryId,
          name: variantName(t.name, r.size, r.color),
          sku: `${prefix}-${String(n + 1 + i + attempt * rows.length).padStart(4, '0')}`,
          unit: t.unit,
          costPrice: t.costPrice,
          sellingPrice: r.sellingPrice,
          type: t.type,
          variantGroupId: groupId,
          variantSize: r.size,
          variantColor: r.color,
        })
        .returning({ id: products.id });
      if (r.stock && isStocked(t.type))
        await this.stock.receive(tx, {
          tenantId,
          productId: p.id,
          qty: r.stock,
          unitCost: t.costPrice,
          source: 'opening',
          actorId,
        });
    }
  }
}
