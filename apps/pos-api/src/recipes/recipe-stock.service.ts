import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { codedError } from '../common/validation';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { products, recipes, stockBatches } from '../db/schema';
import { isStocked } from '../db/schema/catalog';
import type { Tx } from '../stock/stock.service';
import {
  add,
  ceilFrac,
  type Frac,
  mul,
  ratio,
  type UnitCost,
  ZERO,
} from './cost';
import { perPortion, portionsFrom, unitsFor } from './deduct';
import { everStocked } from './ever-stocked';
import { RecipesService } from './recipes.service';

/** An ingredient a deducting recipe names, as the sale and the till need it. */
export type RecipeIngredient = {
  id: string;
  name: string;
  unit: string;
  /** Drawn on a sale only when it ever had stock: "stok belum diisi" sells without drawing (design 66). */
  drawn: boolean;
};

/** What one sale line of a deducting recipe takes: units drawn per ingredient, and the cost of what is not drawn. */
export type LineDraw = {
  index: number;
  draws: { ingredientId: string; units: number }[];
  /** Ingredients without stock yet: not drawn, costed at their known unit cost (rounded up once per line). */
  undrawnCost: number;
};

/** Largest quantity a stock column holds (Postgres integer). */
const MAX_UNITS = 2_147_483_647n;

/** Unit label as the messages say it: "butir", "g", "ml". */
const unitLabel = (unit: string) => unit.toLowerCase();

/**
 * UMK-2162 (design 66): recipes whose ingredients leave stock when the product is sold (`recipes.deduct_on_sale`).
 * The sale draws them in its own transaction (SalesService); the till reads how many portions the stock can make.
 */
@Injectable()
export class RecipeStock {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly recipes: RecipesService,
  ) {}

  /** Product id → recipe id of the given products whose recipe deducts on sale. */
  async deducting(db: Db | Tx, tenantId: string, productIds: string[]) {
    if (!productIds.length) return new Map<string, string>();
    const rows = await db
      .select({ id: recipes.id, productId: recipes.productId })
      .from(recipes)
      .where(
        and(
          eq(recipes.tenantId, tenantId),
          inArray(recipes.productId, productIds),
          eq(recipes.deductOnSale, true),
        ),
      );
    return new Map(rows.map((r) => [r.productId, r.id]));
  }

  /**
   * a7-02: products whose recipe is made ahead in Produksi (not deducted on sale): an empty one at the till is "Belum
   * ada stok jadi. Catat di Produksi", not "buy more at Pembelian".
   */
  async produced(tenantId: string, productIds: string[]): Promise<Set<string>> {
    if (!productIds.length) return new Set();
    const rows = await this.db
      .select({ productId: recipes.productId })
      .from(recipes)
      .where(
        and(
          eq(recipes.tenantId, tenantId),
          inArray(recipes.productId, productIds),
          eq(recipes.deductOnSale, false),
        ),
      );
    return new Set(rows.map((r) => r.productId));
  }

  /** Name, unit and whether each ingredient is drawn: a stocked type that has ever had a batch. */
  async ingredients(db: Db | Tx, tenantId: string, ids: string[]) {
    const out = new Map<string, RecipeIngredient>();
    if (!ids.length) return out;
    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        unit: products.unit,
        type: products.type,
      })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), inArray(products.id, ids)));
    const stocked = await everStocked(db, tenantId, ids);
    for (const r of rows)
      out.set(r.id, {
        id: r.id,
        name: r.name,
        unit: unitLabel(r.unit),
        drawn: isStocked(r.type) && stocked.has(r.id),
      });
    return out;
  }

  /**
   * The draws of every sale line whose product's recipe deducts on sale, or an empty list. Read inside the sale's
   * transaction, under the recipes' shared lock, so no recipe write lands between this read and the draws.
   */
  async planSale(
    tx: Tx,
    tenantId: string,
    lines: { index: number; productId: string; baseQty: number }[],
  ): Promise<{
    lines: LineDraw[];
    ingredients: Map<string, RecipeIngredient>;
  }> {
    const deducting = await this.deducting(tx, tenantId, [
      ...new Set(lines.map((l) => l.productId)),
    ]);
    if (!deducting.size) return { lines: [], ingredients: new Map() };
    await this.recipes.readLock(tx, tenantId);
    const { graph, costs } = await this.recipes.graph(tx, tenantId);
    const portions = new Map<string, Map<string, Frac>>();
    for (const recipeId of new Set(deducting.values()))
      portions.set(recipeId, perPortion(graph, recipeId));
    const ids = [
      ...new Set([...portions.values()].flatMap((m) => [...m.keys()])),
    ];
    const ingredients = await this.ingredients(tx, tenantId, ids);
    const out: LineDraw[] = [];
    for (const l of lines) {
      const recipeId = deducting.get(l.productId);
      if (!recipeId) continue;
      const draws: LineDraw['draws'] = [];
      let undrawn: Frac = ZERO;
      for (const [id, portion] of portions.get(recipeId)!) {
        const units = unitsFor(portion, l.baseQty);
        if (units === 0n) continue;
        if (ingredients.get(id)?.drawn) {
          if (units > MAX_UNITS)
            throw codedError(
              'QUANTITY_TOO_LARGE',
              `lines.${l.index}.qty`,
              'Jumlah terlalu besar untuk bahan resep ini: kurangi jumlahnya',
            );
          draws.push({ ingredientId: id, units: Number(units) });
        } else {
          const c: UnitCost | undefined = costs.get(id);
          if (c)
            undrawn = add(
              undrawn,
              mul(ratio(Number(units), 1), ratio(c.amount, c.per)),
            );
        }
      }
      draws.sort((a, b) => (a.ingredientId < b.ingredientId ? -1 : 1));
      out.push({ index: l.index, draws, undrawnCost: ceilFrac(undrawn) });
    }
    return { lines: out, ingredients };
  }

  /**
   * The till's figures for products whose recipe deducts on sale: portions the drawn ingredients' stock can make
   * (`null` when no ingredient is drawn yet: "Stok bahan belum diisi, tetap bisa dijual").
   */
  async makeable(
    tenantId: string,
    productIds: string[],
  ): Promise<Map<string, number | null>> {
    const out = new Map<string, number | null>();
    const deducting = await this.deducting(this.db, tenantId, productIds);
    if (!deducting.size) return out;
    const { graph } = await this.recipes.graph(this.db, tenantId);
    const portions = new Map<string, Map<string, Frac>>();
    for (const recipeId of new Set(deducting.values()))
      portions.set(recipeId, perPortion(graph, recipeId));
    const ids = [
      ...new Set([...portions.values()].flatMap((m) => [...m.keys()])),
    ];
    const [ingredients, onHand] = await Promise.all([
      this.ingredients(this.db, tenantId, ids),
      this.onHand(tenantId, ids),
    ]);
    for (const [productId, recipeId] of deducting) {
      let least: number | null = null;
      for (const [id, portion] of portions.get(recipeId)!) {
        if (!ingredients.get(id)?.drawn || portion.n === 0n) continue;
        const k = portionsFrom(portion, onHand.get(id) ?? 0);
        least = least === null ? k : Math.min(least, k);
      }
      out.set(productId, least);
    }
    return out;
  }

  private async onHand(tenantId: string, ids: string[]) {
    if (!ids.length) return new Map<string, number>();
    const rows = await this.db
      .select({
        productId: stockBatches.productId,
        qty: sql<string>`sum(${stockBatches.qtyRemaining})`,
      })
      .from(stockBatches)
      .where(
        and(
          eq(stockBatches.tenantId, tenantId),
          inArray(stockBatches.productId, ids),
        ),
      )
      .groupBy(stockBatches.productId);
    return new Map(rows.map((r) => [r.productId, Number(r.qty)]));
  }
}
