// UMK-2162 (design 66): what one portion of a recipe takes from stock when it is sold, and how many portions the
// stock on hand can make. Pure and integer only, on the exact fractions of ./cost.ts.
import { requirements, wholeUnits } from '../production/requirements';
import { type CostRecipe, type Frac, mul, ratio } from './cost';

/**
 * Exact base units of each raw ingredient ONE portion of `recipeId` takes: one batch's requirements (sub-recipes
 * expanded, waste included) divided by the batch's yield.
 */
export function perPortion(
  recipes: ReadonlyMap<string, CostRecipe>,
  recipeId: string,
): Map<string, Frac> {
  const recipe = recipes.get(recipeId);
  if (!recipe) throw new Error('recipe not loaded');
  const out = new Map<string, Frac>();
  for (const [id, f] of requirements(recipes, recipeId, 1))
    out.set(id, mul(f, ratio(1, recipe.yieldQty)));
  return out;
}

/** Whole base units `qty` portions draw of one ingredient: rounded up once, per sale line. */
export const unitsFor = (portion: Frac, qty: number): bigint =>
  wholeUnits(mul(portion, ratio(qty, 1)));

/**
 * Portions `onHand` base units can make: the largest k with ceil(portion × k) ≤ onHand, which for a whole onHand is
 * floor(onHand ÷ portion).
 */
export const portionsFrom = (portion: Frac, onHand: number): number => {
  if (portion.n === 0n || onHand <= 0) return 0;
  const k = (BigInt(onHand) * portion.d) / portion.n;
  return k > BigInt(Number.MAX_SAFE_INTEGER)
    ? Number.MAX_SAFE_INTEGER
    : Number(k);
};
