import {
  CREDIT_PACKAGES,
  packageOf,
  purchaseOrderRef,
  receiptNumberOf,
  taxOf,
} from './packages';

describe('credit packages (A4)', () => {
  it('sells the three approved packages', () => {
    expect(CREDIT_PACKAGES.map((p) => [p.price, p.credits])).toEqual([
      [10_000, 100],
      [25_000, 300],
      [50_000, 700],
    ]);
    expect(packageOf('k300')).toMatchObject({ price: 25_000, credits: 300 });
    expect(packageOf('k999')).toBeUndefined();
    expect(new Set(CREDIT_PACKAGES.map((p) => p.code)).size).toBe(3);
  });

  it('splits a total into DPP = total / 1.11 rounded, and PPN = the rest', () => {
    expect(taxOf(10_000)).toEqual({ dpp: 9_009, ppn: 991 });
    // 25.000 / 1,11 = 22.522,52: rounds up.
    expect(taxOf(25_000)).toEqual({ dpp: 22_523, ppn: 2_477 });
    expect(taxOf(50_000)).toEqual({ dpp: 45_045, ppn: 4_955 });
    expect(taxOf(111)).toEqual({ dpp: 100, ppn: 11 });
    expect(taxOf(0)).toEqual({ dpp: 0, ppn: 0 });
    // Every total up to Rp5.000: the lines add up and DPP is the nearest whole rupiah.
    for (let total = 0; total <= 5_000; total++) {
      const { dpp, ppn } = taxOf(total);
      expect(Number.isInteger(dpp) && Number.isInteger(ppn)).toBe(true);
      expect(dpp + ppn).toBe(total);
      // |dpp * 111 - total * 100| <= 55.5: dpp is the nearest whole rupiah to total / 1.11.
      expect(Math.abs(dpp * 111 - total * 100) * 2).toBeLessThanOrEqual(111);
    }
  });

  it('refuses a total that is not whole rupiah', () => {
    expect(() => taxOf(10.5)).toThrow();
    expect(() => taxOf(-1)).toThrow();
  });

  it('numbers a receipt by its Jakarta day and names a purchase apart from a sale', () => {
    const id = '0b0f6a52-6a2f-4b7e-9d50-2a3a3c0f8f11';
    // 18:30 UTC is 01:30 the next day in Jakarta.
    expect(receiptNumberOf(id, new Date('2026-12-11T18:30:00Z'))).toBe(
      'KA-20261212-0B0F6A52',
    );
    expect(purchaseOrderRef(id)).toBe(`aicredit:${id}`);
  });
});
