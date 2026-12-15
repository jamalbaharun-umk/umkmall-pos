import {
  lapsed,
  marginPercent,
  priceProposal,
  proposedPrice,
  usualGap,
} from './rules';

describe('Usulan asisten rules (G2a)', () => {
  it('proposes the lowest price that meets the margin target, rounded up to Rp500', () => {
    // Design 84: cost 34.200 at 10% = 38.000 exactly.
    expect(proposedPrice(34_200, 10)).toBe(38_000);
    expect(proposedPrice(34_201, 10)).toBe(38_500);
    expect(marginPercent(38_000, 34_200)).toBe(10);
    expect(marginPercent(36_000, 34_200)).toBe(5);
  });

  it('proposes only after a cost rise that pushed the margin under the target', () => {
    expect(
      priceProposal({
        price: 36_000,
        cost: 34_200,
        previousCost: 33_000,
        targetPercent: 10,
      }),
    ).toEqual({
      price: 38_000,
      marginNow: 5,
      marginNew: 10,
    });
    // No rise.
    expect(
      priceProposal({
        price: 36_000,
        cost: 34_200,
        previousCost: 34_200,
        targetPercent: 10,
      }),
    ).toBeNull();
    // Rose but the margin still meets the target.
    expect(
      priceProposal({
        price: 40_000,
        cost: 34_200,
        previousCost: 33_000,
        targetPercent: 10,
      }),
    ).toBeNull();
  });

  it('reads the usual gap between visits', () => {
    expect(usualGap([0, 7, 14, 20])).toBe(7);
    expect(usualGap([5])).toBeNull();
  });

  it('finds a regular who stopped coming, and not a newcomer or someone long gone', () => {
    // Weekly regular, last seen 25 days ago: gone > max(21, 3 x 7).
    expect(lapsed([0, 7, 14, 21], 46)).toEqual({ goneDays: 25, usualGap: 7 });
    // Only 20 days: not yet.
    expect(lapsed([0, 7, 14, 21], 41)).toBeNull();
    // Two visits are not a regular; same-day visits count once.
    expect(lapsed([0, 7, 7], 60)).toBeNull();
    // A monthly customer needs three months away.
    expect(lapsed([0, 30, 60], 100)).toBeNull();
    // Past 120 days: no longer proposed.
    expect(lapsed([0, 7, 14], 140)).toBeNull();
  });
});
