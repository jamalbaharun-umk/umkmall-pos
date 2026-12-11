// Buying credits (plan 2026-12-11-006, unit A4): what the owner can buy, and the tax lines of its receipt. Integers
// only: prices are whole rupiah, PPN included.

export type CreditPackage = {
  code: string;
  /** Integer rupiah, PPN included: what the QRIS bill is for. */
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

/** PPN in per cent. The price includes it. */
export const PPN_PER_CENT = 11;

/**
 * The tax lines of a total that includes PPN: DPP = total / 1.11, rounded to the nearest rupiah (half up), and
 * PPN = total - DPP, so the two always add up to what was paid. Integer math only.
 */
export function taxOf(total: number): { dpp: number; ppn: number } {
  if (!Number.isSafeInteger(total) || total < 0)
    throw new Error('A total is a whole number of rupiah');
  const divisor = 100 + PPN_PER_CENT;
  // round(total * 100 / divisor), half up, without leaving the integers.
  const dpp = Math.floor((total * 200 + divisor) / (2 * divisor));
  return { dpp, ppn: total - dpp };
}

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
