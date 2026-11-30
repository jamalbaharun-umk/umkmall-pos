import type { CostRecipe } from './cost';
import { perPortion, portionsFrom, unitsFor } from './deduct';

const ing = (ingredientId: string, quantity: number, wastePercent = 0) => ({
  ingredientId,
  subRecipeId: null,
  quantity,
  wastePercent,
});
const sub = (subRecipeId: string, quantity: number) => ({
  ingredientId: null,
  subRecipeId,
  quantity,
  wastePercent: 0,
});
const graph = (...rs: CostRecipe[]) => new Map(rs.map((r) => [r.id, r]));
const recipe = (
  id: string,
  yieldQty: number,
  lines: CostRecipe['lines'],
): CostRecipe => ({ id, yieldQty, laborCost: 0, lines });

describe('recipe deduction on sale (UMK-2162)', () => {
  const g = graph(
    recipe('nasi', 2, [ing('telur', 3), ing('beras', 400), sub('sambal', 1)]),
    recipe('sambal', 4, [ing('cabai', 100, 10)]),
  );

  it('splits a batch into one portion, through sub-recipes and waste', () => {
    const p = perPortion(g, 'nasi');
    expect(unitsFor(p.get('telur')!, 1)).toBe(2n); // 1.5 rounded up
    expect(unitsFor(p.get('beras')!, 1)).toBe(200n);
    // Half a sambal batch per portion: 110 g with waste ÷ 4 ÷ 2 = 13.75 → 14
    expect(unitsFor(p.get('cabai')!, 1)).toBe(14n);
  });

  it('rounds up once per line, not per portion', () => {
    const p = perPortion(g, 'nasi');
    expect(unitsFor(p.get('telur')!, 3)).toBe(5n); // 4.5, not 3 × 2
    expect(unitsFor(p.get('telur')!, 4)).toBe(6n);
  });

  it('counts the whole portions the stock makes', () => {
    const p = perPortion(g, 'nasi');
    expect(portionsFrom(p.get('telur')!, 6)).toBe(4);
    expect(portionsFrom(p.get('telur')!, 1)).toBe(0);
    expect(portionsFrom(p.get('telur')!, 0)).toBe(0);
    expect(portionsFrom(p.get('telur')!, -3)).toBe(0);
  });

  it('refuses a recipe that is not loaded', () => {
    expect(() => perPortion(g, 'mie')).toThrow();
  });
});
