import {
  CREDIT_PACKAGES,
  packageOf,
  purchaseOrderRef,
  receiptNumberOf,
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

  it('numbers a receipt by its Jakarta day and names a purchase apart from a sale', () => {
    const id = '0b0f6a52-6a2f-4b7e-9d50-2a3a3c0f8f11';
    // 18:30 UTC is 01:30 the next day in Jakarta.
    expect(receiptNumberOf(id, new Date('2026-12-11T18:30:00Z'))).toBe(
      'KA-20261212-0B0F6A52',
    );
    expect(purchaseOrderRef(id)).toBe(`aicredit:${id}`);
  });
});
