import { suggest } from './suggest';

describe('restock suggestion (G1a)', () => {
  it('skips a product that lasts the chosen days and is above its threshold', () => {
    expect(
      suggest({ onHand: 50, threshold: 5, used: 28, days: 7, unitQty: null }),
    ).toBeNull();
  });

  it('covers the days of use plus the threshold, minus what is on hand', () => {
    // 56 used in 28 days = 2 a day; 7 days = 14; target 14 + 5 = 19; on hand 4 -> 15.
    expect(
      suggest({ onHand: 4, threshold: 5, used: 56, days: 7, unitQty: null }),
    ).toEqual({ baseQty: 15, unitCount: 15, need: 14 });
  });

  it('rounds up to whole buying units', () => {
    // 15 base units missing, bought per dus of 12 -> 2 dus = 24.
    expect(
      suggest({ onHand: 4, threshold: 5, used: 56, days: 7, unitQty: 12 }),
    ).toEqual({ baseQty: 24, unitCount: 2, need: 14 });
  });

  it('lists a product that will run out before the days are over, even above its threshold', () => {
    // 10 a day for 7 days = 70; on hand 30 > threshold 5 but < 70.
    expect(
      suggest({ onHand: 30, threshold: 5, used: 280, days: 7, unitQty: null }),
    ).toEqual({ baseQty: 45, unitCount: 45, need: 70 });
  });

  it('asks for at least one unit of a product at its threshold that has not sold', () => {
    expect(
      suggest({ onHand: 5, threshold: 5, used: 0, days: 7, unitQty: null }),
    ).toEqual({ baseQty: 1, unitCount: 1, need: 0 });
  });

  it('treats negative stock or returns as zero', () => {
    expect(
      suggest({ onHand: -3, threshold: 2, used: -10, days: 7, unitQty: null }),
    ).toEqual({ baseQty: 2, unitCount: 2, need: 0 });
  });
});
