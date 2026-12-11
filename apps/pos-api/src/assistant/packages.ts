// Buying credits (plan 2026-12-11-006, unit A4): what the owner can buy. Prices are whole rupiah. UMKMall is not a
// PKP (owner, 2026-12-11), so a purchase carries no PPN and its receipt shows the total only.

export type CreditPackage = {
  code: string;
  /** Integer rupiah: what the QRIS bill is for. */
  price: number;
  credits: number;
};

/** Design 73 v5, owner approved 2026-12-11. A purchase keeps its own price and credits, so a change here is safe. */
export const CREDIT_PACKAGES: readonly CreditPackage[] = [
  { code: 'k100', price: 10_000, credits: 100 },
  { code: 'k300', price: 25_000, credits: 300 },
  { code: 'k700', price: 50_000, credits: 700 },
];

export const packageOf = (code: string): CreditPackage | undefined =>
  CREDIT_PACKAGES.find((p) => p.code === code);

/** Paid credits are usable for this long after the payment (owner decision K4). */
export const PAID_CREDIT_MONTHS = 12;

/** The receipt's number: the payment day (Asia/Jakarta) and the start of the purchase id. Stable for a purchase. */
export function receiptNumberOf(id: string, paidAt: Date): string {
  const day = new Date(paidAt.getTime() + 7 * 3_600_000)
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, '');
  return `KA-${day}-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

/** How payment-api knows a purchase: never a sale's reference (a sale's is its bare id). */
export const purchaseOrderRef = (id: string) => `aicredit:${id}`;
