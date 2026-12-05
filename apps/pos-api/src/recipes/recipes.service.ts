import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  agentMadeProduct,
  type AuditActor,
  recordAgentAudit,
} from '../audit/record';
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { codedError, fieldError } from '../common/validation';
import { isStocked } from '../db/schema/catalog';
import { requirements } from '../production/requirements';
import { type Db, InjectDb } from '../db/db.module';
import {
  ingredientCosts,
  products,
  recipeLines,
  recipes,
  stockBatches,
  productUnits,
} from '../db/schema';
import { isUniqueViolation } from '../staff/http';
import { everStocked } from './ever-stocked';
import {
  checkRecipeGraph,
  ceilFrac,
  CostTooLargeError,
  type CostRecipe,
  MAX_RECIPE_DEPTH,
  MAX_WASTE_PERCENT,
  recipeCoster,
  type UnitCost,
} from './cost';
import {
  COST_RISE_PERCENT,
  DEFAULT_TARGET_MARGIN,
  marginPermille,
  risePermille,
  roseEnough,
  suggestedPrice,
} from './suggest';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const Rupiah = z
  .number({ invalid_type_error: 'Harus berupa angka' })
  .int('Harus bilangan bulat rupiah')
  .min(0, 'Tidak boleh negatif')
  .max(1_000_000_000_000, 'Terlalu besar');

const Line = z
  .object({
    ingredientId: z.string().uuid().optional(),
    subRecipeId: z.string().uuid().optional(),
    // Base units of the ingredient (gram, ml, pcs), or portions of the sub-recipe's yield.
    quantity: z
      .number({ required_error: 'Takaran wajib diisi' })
      .int('Takaran harus bilangan bulat')
      .positive('Takaran harus lebih dari 0')
      .max(10_000_000, 'Takaran maksimal 10.000.000'),
    wastePercent: z
      .number()
      .int('Terbuang harus bilangan bulat')
      .min(0, 'Terbuang tidak boleh negatif')
      .max(MAX_WASTE_PERCENT, `Terbuang maksimal ${MAX_WASTE_PERCENT}%`)
      .default(0),
  })
  .strict()
  .refine((l) => Number(!!l.ingredientId) + Number(!!l.subRecipeId) === 1, {
    message: 'Pilih satu bahan atau satu resep dasar',
    path: ['ingredientId'],
  });

const fields = {
  yieldQty: z
    .number({ required_error: 'Hasil per adonan wajib diisi' })
    .int('Hasil harus bilangan bulat')
    .positive('Hasil harus lebih dari 0')
    .max(1_000_000, 'Hasil maksimal 1.000.000'),
  yieldUnit: z.string().trim().min(1).max(20).optional(),
  laborCost: Rupiah.optional(),
  note: z.string().trim().max(500).nullable().optional(),
  lines: z.array(Line).min(1, 'Isi minimal satu bahan').max(100),
};

export const RecipeCreate = z
  .object({ productId: z.string().uuid('Pilih produk'), ...fields })
  .strict();
export const RecipeUpdate = z.object(fields).partial().strict();
export const ManualCostInput = z
  .object({
    cost: Rupiah,
    // The pack the cost is for, in base units (Rp17.000 for 1.000 ml); 1 = per base unit.
    perQty: z
      .number()
      .int('Isi kemasan harus bilangan bulat')
      .positive('Isi kemasan harus lebih dari 0')
      .max(10_000_000, 'Isi kemasan maksimal 10.000.000')
      .default(1),
  })
  .strict();

type LineInput = z.infer<typeof Line>;

/**
 * The largest cost figure a recipe may reach (batch, per portion, HPP lengkap): the largest rupiah input. Writes
 * that would pass it are refused (422), so the exact BigInt math always rounds into a safe JS integer.
 */
export const MAX_RECIPE_COST = 1_000_000_000_000;
const TOO_LARGE =
  'Biaya resep terlalu besar (maksimal Rp1.000.000.000.000): periksa takaran dan harga bahan';

const pgCode = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err.code ?? err.cause?.code;
};

@Injectable()
export class RecipesService {
  constructor(@InjectDb() private readonly db: Db) {}

  // ---------- reads ----------

  /** The store's whole recipe graph and the unit cost of every ingredient it names. */
  private async load(db: Db | Tx, tenantId: string) {
    const [rows, lines] = await Promise.all([
      db
        .select({
          id: recipes.id,
          productId: recipes.productId,
          yieldQty: recipes.yieldQty,
          yieldUnit: recipes.yieldUnit,
          laborCost: recipes.laborCost,
          note: recipes.note,
          deductOnSale: recipes.deductOnSale,
          createdAt: recipes.createdAt,
          updatedAt: recipes.updatedAt,
          productName: products.name,
          productType: products.type,
          productUnit: products.unit,
          productDeletedAt: products.deletedAt,
          costPrice: products.costPrice,
          sellingPrice: products.sellingPrice,
        })
        .from(recipes)
        .innerJoin(
          products,
          and(
            eq(products.tenantId, tenantId),
            eq(products.id, recipes.productId),
          ),
        )
        .where(eq(recipes.tenantId, tenantId))
        .orderBy(asc(products.name), asc(recipes.id)),
      db
        .select({
          id: recipeLines.id,
          recipeId: recipeLines.recipeId,
          ingredientId: recipeLines.ingredientId,
          subRecipeId: recipeLines.subRecipeId,
          quantity: recipeLines.quantity,
          wastePercent: recipeLines.wastePercent,
        })
        .from(recipeLines)
        .where(eq(recipeLines.tenantId, tenantId))
        .orderBy(asc(recipeLines.recipeId), asc(recipeLines.position)),
    ]);
    const ingredientIds = [
      ...new Set(
        lines.flatMap((l) => (l.ingredientId ? [l.ingredientId] : [])),
      ),
    ];
    const [costs, deleted] = await Promise.all([
      this.unitCosts(db, tenantId, ingredientIds),
      this.deletedIngredients(db, tenantId, ingredientIds),
    ]);
    const graph = new Map<string, CostRecipe>(
      rows.map((r) => [
        r.id,
        { id: r.id, yieldQty: r.yieldQty, laborCost: r.laborCost, lines: [] },
      ]),
    );
    for (const l of lines) graph.get(l.recipeId)?.lines.push(l);
    /** Soft-deleted ingredient ids a recipe uses, its sub-recipes' included. */
    const deletedIn = (id: string, seen = new Set<string>()): string[] => {
      if (seen.has(id)) return [];
      seen.add(id);
      const out = new Set<string>();
      for (const l of graph.get(id)?.lines ?? []) {
        if (l.ingredientId && deleted.has(l.ingredientId))
          out.add(l.ingredientId);
        if (l.subRecipeId)
          for (const d of deletedIn(l.subRecipeId, seen)) out.add(d);
      }
      return [...out];
    };
    return {
      rows,
      lines,
      costs,
      graph,
      deletedIn,
      coster: recipeCoster(graph, costs),
    };
  }

  /** UMK-2132: the store's recipe graph as the reads see it, for a production run inside the caller's transaction. */
  graph(db: Db | Tx, tenantId: string) {
    return this.load(db, tenantId);
  }

  /** The ingredients among `ids` that were deleted from the catalog after a recipe named them. */
  private async deletedIngredients(
    db: Db | Tx,
    tenantId: string,
    ids: string[],
  ) {
    if (!ids.length) return new Set<string>();
    const rows = await db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          eq(products.tenantId, tenantId),
          inArray(products.id, ids),
          isNotNull(products.deletedAt),
        ),
      );
    return new Set(rows.map((r) => r.id));
  }

  /**
   * 422 unless every recipe of the store costs at most MAX_RECIPE_COST. Run inside a write's transaction after
   * the write, so a change that would push a recipe (or a recipe using it as a sub-recipe) past the cap rolls back.
   */
  private async assertCostsInRange(tx: Tx, tenantId: string, field: string) {
    const { rows, coster } = await this.load(tx, tenantId);
    for (const r of rows) {
      let s: ReturnType<typeof coster.summary>;
      try {
        s = coster.summary(r.id);
      } catch (e) {
        if (e instanceof CostTooLargeError) throw fieldError(field, TOO_LARGE);
        throw e;
      }
      if (
        Math.max(s.batchCost, s.costPerPortion, s.fullCostPerPortion) >
        MAX_RECIPE_COST
      )
        throw fieldError(field, TOO_LARGE);
    }
  }

  /** A read whose figures left the safe range (a purchase cost written later): 422, never a wrong number. */
  private async costed<T>(read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (e) {
      if (e instanceof CostTooLargeError) throw fieldError('lines', TOO_LARGE);
      throw e;
    }
  }

  /**
   * Latest purchase cost per base unit; else the manual cost; else the ingredient product's own cost price
   * (UMK-2141: an owner who typed a Harga modal on the ingredient is not asked again); else none ("missing cost").
   */
  private async unitCosts(db: Db | Tx, tenantId: string, ids: string[]) {
    const out = new Map<string, UnitCost>();
    if (!ids.length) return out;
    const [bought, manual, own] = await Promise.all([
      db
        .selectDistinctOn([stockBatches.productId], {
          productId: stockBatches.productId,
          unitCost: stockBatches.unitCost,
        })
        .from(stockBatches)
        .where(
          and(
            eq(stockBatches.tenantId, tenantId),
            eq(stockBatches.source, 'purchase'),
            inArray(stockBatches.productId, ids),
          ),
        )
        .orderBy(
          asc(stockBatches.productId),
          sql`${stockBatches.receivedAt} desc`,
          sql`${stockBatches.createdAt} desc`,
        ),
      db
        .select({
          productId: ingredientCosts.productId,
          cost: ingredientCosts.cost,
          perQty: ingredientCosts.perQty,
        })
        .from(ingredientCosts)
        .where(
          and(
            eq(ingredientCosts.tenantId, tenantId),
            inArray(ingredientCosts.productId, ids),
          ),
        ),
      db
        .select({ productId: products.id, costPrice: products.costPrice })
        .from(products)
        .where(and(eq(products.tenantId, tenantId), inArray(products.id, ids))),
    ]);
    for (const o of own)
      if (o.costPrice > 0)
        out.set(o.productId, {
          amount: o.costPrice,
          per: 1,
          source: 'product',
        });
    for (const m of manual)
      out.set(m.productId, { amount: m.cost, per: m.perQty, source: 'manual' });
    for (const b of bought)
      out.set(b.productId, { amount: b.unitCost, per: 1, source: 'purchase' });
    return out;
  }

  list(tenantId: string) {
    return this.costed(() => this.listRows(tenantId));
  }

  private async listRows(tenantId: string) {
    const { rows, coster, deletedIn } = await this.load(this.db, tenantId);
    return rows.map((r) => {
      const s = coster.summary(r.id);
      return {
        id: r.id,
        product: {
          id: r.productId,
          name: r.productName,
          type: r.productType,
        },
        yieldQty: r.yieldQty,
        yieldUnit: r.yieldUnit,
        costPerPortion: s.costPerPortion,
        fullCostPerPortion: s.fullCostPerPortion,
        missingCost: s.missingCostIngredientIds.length > 0,
        deletedIngredient: deletedIn(r.id).length > 0,
      };
    });
  }

  get(tenantId: string, id: string, db: Db | Tx = this.db) {
    return this.costed(() => this.read(tenantId, id, db));
  }

  /** UMK-2126: `get` with the suggested selling price for a target margin (whole percent, validated by the caller). */
  async getWithSuggestion(tenantId: string, id: string, targetMargin: number) {
    const r = await this.get(tenantId, id);
    const complete =
      r.missingCostIngredientIds.length === 0 &&
      r.deletedIngredientIds.length === 0;
    const price = complete
      ? suggestedPrice(r.costPerPortion, targetMargin)
      : null;
    return {
      ...r,
      // Never applied by itself: "Pakai sebagai harga jual" is the owner's own PATCH of the product.
      suggestedPrice:
        price === null
          ? null
          : {
              targetMargin,
              price,
              currentPrice: r.product.sellingPrice,
              marginAtCurrentPermille: marginPermille(
                r.product.sellingPrice,
                r.costPerPortion,
              ),
            },
    };
  }

  /**
   * UMK-2126 "Biaya naik": recipes whose cost per portion is COST_RISE_PERCENT or more above the product's stored
   * cost price (what the owner last applied), largest rise first. A product without a cost price has no baseline,
   * and a recipe with a missing or deleted ingredient cost is incomplete: neither is listed.
   */
  alerts(tenantId: string, limit: number) {
    return this.costed(async () => {
      const { rows, coster, deletedIn } = await this.load(this.db, tenantId);
      const all = rows.flatMap((r) => {
        if (r.productDeletedAt || r.costPrice <= 0 || deletedIn(r.id).length)
          return [];
        const s = coster.summary(r.id);
        if (
          s.missingCostIngredientIds.length ||
          !roseEnough(s.costPerPortion, r.costPrice)
        )
          return [];
        return [
          {
            recipeId: r.id,
            product: { id: r.productId, name: r.productName },
            previousCost: r.costPrice,
            costPerPortion: s.costPerPortion,
            risePermille: risePermille(s.costPerPortion, r.costPrice)!,
            sellingPrice: r.sellingPrice,
            marginPermille: marginPermille(r.sellingPrice, s.costPerPortion),
            // The card's "Usulan harga": at the default margin; nothing is applied.
            suggested: {
              targetMargin: DEFAULT_TARGET_MARGIN,
              price: suggestedPrice(s.costPerPortion, DEFAULT_TARGET_MARGIN),
            },
          },
        ];
      });
      all.sort(
        (a, b) =>
          b.risePermille - a.risePermille ||
          a.product.name.localeCompare(b.product.name),
      );
      return {
        thresholdPercent: COST_RISE_PERCENT,
        total: all.length,
        rows: all.slice(0, limit),
      };
    });
  }

  /** The full recipe of each product that has one (one graph load for all), for the agent's HPP data. */
  breakdowns(tenantId: string, productIds: string[]) {
    return this.costed(async () => {
      const loaded = await this.load(this.db, tenantId);
      const wanted = new Set(productIds);
      return Promise.all(
        loaded.rows
          .filter((r) => wanted.has(r.productId))
          .map((r) => this.read(tenantId, r.id, this.db, loaded)),
      );
    });
  }

  private async read(
    tenantId: string,
    id: string,
    db: Db | Tx,
    loaded?: Awaited<ReturnType<RecipesService['load']>>,
  ) {
    const { rows, lines, costs, coster, deletedIn } =
      loaded ?? (await this.load(db, tenantId));
    const r = rows.find((x) => x.id === id);
    if (!r) throw new NotFoundException();
    const own = lines.filter((l) => l.recipeId === id);
    const ingredientIds = own.flatMap((l) =>
      l.ingredientId ? [l.ingredientId] : [],
    );
    const names = new Map(
      ingredientIds.length
        ? (
            await db
              .select({
                id: products.id,
                name: products.name,
                unit: products.unit,
                type: products.type,
                deletedAt: products.deletedAt,
              })
              .from(products)
              .where(
                and(
                  eq(products.tenantId, tenantId),
                  inArray(products.id, ingredientIds),
                ),
              )
          ).map((p) => [p.id, p])
        : [],
    );
    // Final persona round (a7): a price per gram reads as jargon; the largest unit the ingredient is bought in
    // ("karung" of 25.000 g) gives a price per pack as well.
    const packs = new Map<string, { name: string; qty: number }>();
    if (ingredientIds.length)
      for (const u of await db
        .select({
          productId: productUnits.productId,
          name: productUnits.name,
          qty: productUnits.unitQty,
        })
        .from(productUnits)
        .where(
          and(
            eq(productUnits.tenantId, tenantId),
            inArray(productUnits.productId, ingredientIds),
          ),
        )) {
        const best = packs.get(u.productId);
        if (!best || u.qty > best.qty)
          packs.set(u.productId, { name: u.name, qty: u.qty });
      }
    // Final persona round: the recipe shows how much of each ingredient is in stock, in its own unit.
    const onHand = new Map(
      ingredientIds.length
        ? (
            await db
              .select({
                productId: stockBatches.productId,
                qty: sql<string>`coalesce(sum(${stockBatches.qtyRemaining}), 0)`,
              })
              .from(stockBatches)
              .where(
                and(
                  eq(stockBatches.tenantId, tenantId),
                  inArray(stockBatches.productId, ingredientIds),
                ),
              )
              .groupBy(stockBatches.productId)
          ).map((b) => [b.productId, Number(b.qty)])
        : [],
    );
    const byId = new Map(rows.map((x) => [x.id, x]));
    const s = coster.summary(id);
    return {
      id: r.id,
      product: {
        id: r.productId,
        name: r.productName,
        type: r.productType,
        unit: r.productUnit,
        costPrice: r.costPrice,
        sellingPrice: r.sellingPrice,
      },
      yieldQty: r.yieldQty,
      yieldUnit: r.yieldUnit,
      laborCost: r.laborCost,
      note: r.note,
      // UMK-2162: "Potong bahan saat terjual".
      deductOnSale: r.deductOnSale,
      lines: own.map((l, i) => {
        const sub = l.subRecipeId ? byId.get(l.subRecipeId) : undefined;
        const ingredient = l.ingredientId
          ? names.get(l.ingredientId)
          : undefined;
        const unitCost = l.ingredientId ? costs.get(l.ingredientId) : null;
        return {
          id: l.id,
          kind: l.ingredientId ? 'ingredient' : 'sub_recipe',
          ingredientId: l.ingredientId,
          subRecipeId: l.subRecipeId,
          name: ingredient?.name ?? sub?.productName ?? null,
          quantity: l.quantity,
          unit: ingredient?.unit ?? sub?.yieldUnit ?? null,
          wastePercent: l.wastePercent,
          // Base units on hand of a stocked ingredient; null for a sub-recipe or an ingredient whose stock is not kept.
          stock:
            ingredient && isStocked(ingredient.type)
              ? (onHand.get(l.ingredientId!) ?? 0)
              : null,
          // The ingredient's largest purchase unit and its price at this unit cost (rounded up, display only).
          pack: (() => {
            const p = l.ingredientId ? packs.get(l.ingredientId) : undefined;
            return p && unitCost
              ? {
                  name: p.name,
                  qty: p.qty,
                  amount: Math.ceil((unitCost.amount * p.qty) / unitCost.per),
                }
              : null;
          })(),
          // Rupiah per `per` base units, as the store gave it; null for a sub-recipe or a missing cost.
          unitCost: unitCost
            ? {
                amount: unitCost.amount,
                per: unitCost.per,
                source: unitCost.source,
              }
            : null,
          // This line's share of one batch, rounded up for display only (the totals round once).
          cost: ceilFrac(s.lines[i].cost),
          missingCost: s.lines[i].missing.length > 0,
          // The ingredient (or one inside the sub-recipe) was deleted from the catalog: still costed, flagged.
          deleted: l.ingredientId
            ? (ingredient?.deletedAt ?? null) !== null
            : deletedIn(l.subRecipeId!).length > 0,
        };
      }),
      batchCost: s.batchCost,
      costPerPortion: s.costPerPortion,
      // Read-only "HPP lengkap": cost per portion plus labour per batch ÷ yield. Fixed costs (expenses) are not
      // allocated to products anywhere in the POS, so none are added; cost_price stays variable cost (cogs).
      fullCostPerPortion: s.fullCostPerPortion,
      fixedCostsIncluded: false,
      missingCostIngredientIds: s.missingCostIngredientIds,
      deletedIngredientIds: deletedIn(id),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  // ---------- writes ----------

  /** One recipe write at a time per store, so two edits cannot build a cycle together. */
  private lock(tx: Tx, tenantId: string) {
    return tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('pos.recipes'), hashtext(${tenantId}))`,
    );
  }

  /**
   * UMK-2132: the shared side of `lock` (same key). A production run holds it while it reads the graph and draws,
   * so no recipe write of the store lands in between; runs do not wait for one another.
   */
  readLock(tx: Tx, tenantId: string) {
    return tx.execute(
      sql`select pg_advisory_xact_lock_shared(hashtext('pos.recipes'), hashtext(${tenantId}))`,
    );
  }

  /** 422 unless every line names a live ingredient or a recipe of this store, and the graph stays sound. */
  private async checkLines(
    tx: Tx,
    tenantId: string,
    recipeId: string,
    lines: LineInput[],
  ) {
    const ingredientIds = [
      ...new Set(
        lines.flatMap((l) => (l.ingredientId ? [l.ingredientId] : [])),
      ),
    ];
    const found = ingredientIds.length
      ? await tx
          .select({ id: products.id })
          .from(products)
          .where(
            and(
              eq(products.tenantId, tenantId),
              inArray(products.id, ingredientIds),
              isNull(products.deletedAt),
              eq(products.type, 'ingredient'),
            ),
          )
      : [];
    const okIngredients = new Set(found.map((f) => f.id));
    const badIngredient = lines.findIndex(
      (l) => l.ingredientId && !okIngredients.has(l.ingredientId),
    );
    if (badIngredient >= 0)
      throw fieldError(
        `lines.${badIngredient}.ingredientId`,
        'Bahan tidak ditemukan (harus produk bertipe bahan baku)',
      );

    const edgeRows = await tx
      .select({ id: recipes.id, sub: recipeLines.subRecipeId })
      .from(recipes)
      .leftJoin(
        recipeLines,
        and(
          eq(recipeLines.tenantId, tenantId),
          eq(recipeLines.recipeId, recipes.id),
        ),
      )
      .where(eq(recipes.tenantId, tenantId));
    const edges = new Map<string, string[]>();
    for (const e of edgeRows) {
      if (!edges.has(e.id)) edges.set(e.id, []);
      if (e.sub) edges.get(e.id)!.push(e.sub);
    }
    const badSub = lines.findIndex(
      (l) => l.subRecipeId && !edges.has(l.subRecipeId),
    );
    if (badSub >= 0)
      throw fieldError(
        `lines.${badSub}.subRecipeId`,
        'Resep dasar tidak ditemukan',
      );
    edges.set(
      recipeId,
      lines.flatMap((l) => (l.subRecipeId ? [l.subRecipeId] : [])),
    );
    const problem = checkRecipeGraph(edges);
    if (problem === 'cycle')
      throw fieldError(
        'lines',
        'Resep dasar tidak boleh memakai resep ini sendiri (berputar)',
      );
    if (problem === 'depth')
      throw fieldError(
        'lines',
        `Resep dasar paling dalam ${MAX_RECIPE_DEPTH} tingkat`,
      );
  }

  private async writeLines(
    tx: Tx,
    tenantId: string,
    recipeId: string,
    lines: LineInput[],
  ) {
    await tx
      .delete(recipeLines)
      .where(
        and(
          eq(recipeLines.tenantId, tenantId),
          eq(recipeLines.recipeId, recipeId),
        ),
      );
    await tx.insert(recipeLines).values(
      lines.map((l, i) => ({
        tenantId,
        recipeId,
        position: i,
        ingredientId: l.ingredientId ?? null,
        subRecipeId: l.subRecipeId ?? null,
        quantity: l.quantity,
        wastePercent: l.wastePercent,
      })),
    );
  }

  async create(
    tenantId: string,
    input: z.infer<typeof RecipeCreate>,
    actor?: AuditActor,
  ) {
    return this.db.transaction(async (tx) => {
      await this.lock(tx, tenantId);
      const [product] = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.tenantId, tenantId),
            eq(products.id, input.productId),
            isNull(products.deletedAt),
          ),
        );
      if (!product) throw fieldError('productId', 'Produk tidak ditemukan');
      // The agent never changes an existing product (owner ruling 24 Nov 2026): it writes a recipe only for a product
      // an agent session made (create_recipe's new-product flow); for any other product the tool answers a draft.
      if (actor?.kind === 'agent') {
        const made = await agentMadeProduct(tx, tenantId, input.productId);
        if (!made)
          throw fieldError(
            'productId',
            'Agent hanya membuat resep untuk produk baru. Resep produk yang sudah ada dimasukkan pemilik di POS.',
            403,
          );
      }
      const [taken] = await tx
        .select({ id: recipes.id })
        .from(recipes)
        .where(
          and(
            eq(recipes.tenantId, tenantId),
            eq(recipes.productId, input.productId),
          ),
        );
      if (taken)
        throw fieldError('productId', 'Produk ini sudah punya resep', 409);
      const [row] = await tx
        .insert(recipes)
        .values({
          tenantId,
          productId: input.productId,
          yieldQty: input.yieldQty,
          ...(input.yieldUnit !== undefined && { yieldUnit: input.yieldUnit }),
          ...(input.laborCost !== undefined && { laborCost: input.laborCost }),
          note: input.note ?? null,
        })
        .returning({ id: recipes.id })
        .catch((e: unknown) => {
          if (isUniqueViolation(e))
            throw fieldError('productId', 'Produk ini sudah punya resep', 409);
          throw e;
        });
      await this.checkLines(tx, tenantId, row.id, input.lines);
      await this.writeLines(tx, tenantId, row.id, input.lines);
      await this.assertCostsInRange(tx, tenantId, 'lines');
      await recordAgentAudit(tx, actor, 'agent_recipe_create', {
        target: { type: 'recipe', id: row.id },
        details: { productId: input.productId },
      });
      return this.get(tenantId, row.id, tx);
    });
  }

  async update(
    tenantId: string,
    id: string,
    input: z.infer<typeof RecipeUpdate>,
  ) {
    return this.db.transaction(async (tx) => {
      await this.lock(tx, tenantId);
      const [row] = await tx
        .update(recipes)
        .set({
          ...(input.yieldQty !== undefined && { yieldQty: input.yieldQty }),
          ...(input.yieldUnit !== undefined && { yieldUnit: input.yieldUnit }),
          ...(input.laborCost !== undefined && { laborCost: input.laborCost }),
          ...(input.note !== undefined && { note: input.note }),
          updatedAt: new Date(),
        })
        .where(and(eq(recipes.tenantId, tenantId), eq(recipes.id, id)))
        .returning({ id: recipes.id });
      if (!row) throw new NotFoundException();
      if (input.lines) {
        await this.checkLines(tx, tenantId, id, input.lines);
        await this.writeLines(tx, tenantId, id, input.lines);
      }
      // A smaller yield raises the cost too, also of every recipe using this one.
      await this.assertCostsInRange(tx, tenantId, 'lines');
      return this.get(tenantId, id, tx);
    });
  }

  async remove(tenantId: string, id: string) {
    const [row] = await this.db
      .delete(recipes)
      .where(and(eq(recipes.tenantId, tenantId), eq(recipes.id, id)))
      .returning({ id: recipes.id })
      .catch((e: unknown) => {
        if (pgCode(e) === '23503')
          throw new ConflictException(
            'Resep ini dipakai sebagai resep dasar di resep lain',
          );
        throw e;
      });
    if (!row) throw new NotFoundException();
  }

  /**
   * UMK-2162 (design 66) "Potong bahan saat terjual". Switching off is always allowed. Switching on is refused (422)
   * for a recipe without lines, one naming a deleted ingredient, one whose raw ingredients (sub-recipes expanded)
   * do not all have stock yet ("Isi stok bahan dulu", `missing` names them), and one whose product still holds
   * stock of its own (made by Produksi or bought): the two do not run together on one product.
   */
  async setDeductOnSale(tenantId: string, id: string, enabled: boolean) {
    return this.db.transaction(async (tx) => {
      await this.lock(tx, tenantId);
      const { rows, graph, deletedIn } = await this.load(tx, tenantId);
      const recipe = rows.find((r) => r.id === id);
      if (!recipe) throw new NotFoundException();
      if (enabled) {
        if (!graph.get(id)?.lines.length)
          throw codedError(
            'RECIPE_EMPTY',
            'deductOnSale',
            'Resep ini belum punya bahan',
          );
        if (deletedIn(id).length)
          throw codedError(
            'INGREDIENT_DELETED',
            'deductOnSale',
            'Ada bahan resep yang sudah dihapus dari katalog: ganti bahan itu di resep dulu',
          );
        const ids = [...requirements(graph, id, 1).keys()];
        const [items, stocked] = await Promise.all([
          tx
            .select({
              id: products.id,
              name: products.name,
              type: products.type,
            })
            .from(products)
            .where(
              and(eq(products.tenantId, tenantId), inArray(products.id, ids)),
            )
            .orderBy(asc(products.name)),
          everStocked(tx, tenantId, ids),
        ]);
        const missing = items.filter(
          (p) => !isStocked(p.type) || !stocked.has(p.id),
        );
        if (missing.length)
          throw new HttpException(
            {
              message: `Isi stok bahan dulu: ${missing.map((p) => p.name).join(', ')} belum punya stok`,
              errors: {
                deductOnSale: `Isi stok bahan dulu: ${missing.map((p) => p.name).join(', ')} belum punya stok`,
              },
              code: 'INGREDIENT_STOCK_MISSING',
              missing: missing.map((p) => ({ id: p.id, name: p.name })),
            },
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
        const [own] = await tx
          .select({
            qty: sql<string>`coalesce(sum(${stockBatches.qtyRemaining}), 0)`,
          })
          .from(stockBatches)
          .where(
            and(
              eq(stockBatches.tenantId, tenantId),
              eq(stockBatches.productId, recipe.productId),
            ),
          );
        if (Number(own.qty) > 0)
          throw codedError(
            'PRODUCT_HAS_STOCK',
            'deductOnSale',
            `${recipe.productName} masih punya stok sendiri (${Number(own.qty)}). Jual atau sesuaikan stok itu dulu, lalu nyalakan potong bahan`,
            { onHand: Number(own.qty) },
          );
      }
      await tx
        .update(recipes)
        .set({ deductOnSale: enabled, updatedAt: new Date() })
        .where(and(eq(recipes.tenantId, tenantId), eq(recipes.id, id)));
      return this.get(tenantId, id, tx);
    });
  }

  /**
   * "Pakai sebagai harga modal": the cost per portion becomes the product's cost_price. The selling price is
   * never touched. Refused (422) while a line has no cost or names a deleted ingredient, for an ingredient (its
   * cost comes from purchases), and above the selling price (the catalog's own rule).
   *
   * One transaction: the recipe lock (no line changes meanwhile), then the product row `for update`, so the
   * selling price judged is the one the write lands next to. `cost_set_at` is the 0054 trigger's: set when the
   * cost first goes above 0, kept on a later change, cleared at 0.
   */
  async applyCost(tenantId: string, id: string) {
    return this.db.transaction(async (tx) => {
      await this.lock(tx, tenantId);
      const [recipe] = await tx
        .select({ productId: recipes.productId })
        .from(recipes)
        .where(and(eq(recipes.tenantId, tenantId), eq(recipes.id, id)));
      if (!recipe) throw new NotFoundException();
      const [product] = await tx
        .select({
          id: products.id,
          type: products.type,
          sellingPrice: products.sellingPrice,
        })
        .from(products)
        .where(
          and(
            eq(products.tenantId, tenantId),
            eq(products.id, recipe.productId),
            isNull(products.deletedAt),
          ),
        )
        .for('update');
      if (!product) throw new NotFoundException();
      if (product.type === 'ingredient')
        throw fieldError(
          'productId',
          'Modal bahan baku diambil dari pembelian, bukan dari resep',
        );
      const r = await this.get(tenantId, id, tx);
      if (r.deletedIngredientIds.length)
        throw fieldError(
          'lines',
          'Ada bahan yang sudah dihapus dari katalog: ganti bahan itu di resep dulu',
        );
      if (r.missingCostIngredientIds.length)
        throw fieldError(
          'lines',
          'Ada bahan yang belum punya harga: isi pembelian atau harga manual dulu',
        );
      if (r.costPerPortion > product.sellingPrice)
        throw fieldError(
          'costPrice',
          'Harga modal tidak boleh melebihi harga jual',
        );
      const [row] = await tx
        .update(products)
        .set({ costPrice: r.costPerPortion, updatedAt: new Date() })
        .where(
          and(eq(products.tenantId, tenantId), eq(products.id, product.id)),
        )
        .returning({
          id: products.id,
          costPrice: products.costPrice,
          sellingPrice: products.sellingPrice,
        });
      return {
        productId: row.id,
        costPrice: row.costPrice,
        sellingPrice: row.sellingPrice,
      };
    });
  }

  // ---------- manual ingredient cost ----------

  private async ingredient(tenantId: string, productId: string) {
    const [p] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          eq(products.tenantId, tenantId),
          eq(products.id, productId),
          isNull(products.deletedAt),
          eq(products.type, 'ingredient'),
        ),
      );
    if (!p) throw new NotFoundException();
  }

  async setManualCost(
    tenantId: string,
    productId: string,
    input: z.infer<typeof ManualCostInput>,
  ) {
    await this.ingredient(tenantId, productId);
    return this.db.transaction(async (tx) => {
      // The recipe lock: a recipe edit and a cost change are checked against each other's result.
      await this.lock(tx, tenantId);
      const [row] = await tx
        .insert(ingredientCosts)
        .values({ tenantId, productId, cost: input.cost, perQty: input.perQty })
        .onConflictDoUpdate({
          target: [ingredientCosts.tenantId, ingredientCosts.productId],
          set: {
            cost: input.cost,
            perQty: input.perQty,
            updatedAt: new Date(),
          },
        })
        .returning({
          productId: ingredientCosts.productId,
          cost: ingredientCosts.cost,
          perQty: ingredientCosts.perQty,
        });
      await this.assertCostsInRange(tx, tenantId, 'cost');
      return row;
    });
  }

  async removeManualCost(tenantId: string, productId: string) {
    const [row] = await this.db
      .delete(ingredientCosts)
      .where(
        and(
          eq(ingredientCosts.tenantId, tenantId),
          eq(ingredientCosts.productId, productId),
        ),
      )
      .returning({ id: ingredientCosts.id });
    if (!row) throw new NotFoundException();
  }
}
