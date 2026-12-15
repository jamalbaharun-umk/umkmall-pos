// G4b "Hitung cicilan" (plan 2026-12-15-004, design 86): the owner's own estimate from a lender's brochure. Pure
// logic, integer rupiah out. Never an offer and never a score: Tokolio does not lend and does not judge.

export const TERMS = [6, 12, 18, 24] as const
export type RateKind = 'flat' | 'efektif'
export type Akad = 'murabahah' | 'ijarah'

/** A rate as typed ("6", "6,5", "6.25"): a number 0-50, `null` while empty, `'bad'` otherwise. */
export function parseRate(text: string): number | null | 'bad' {
  const t = text.trim()
  if (t === '') return null
  if (!/^\d{1,2}([.,]\d{1,2})?$/.test(t)) return 'bad'
  const r = Number(t.replace(',', '.'))
  return r >= 0 && r <= 50 ? r : 'bad'
}

/** The smallest amount the calculator takes: below it the last instalment could come out negative. */
export const MIN_AMOUNT = 100_000
/** The largest: keeps amount x rate x months far inside safe integers. */
export const MAX_RUPIAH = 10_000_000_000

/** Rupiah typed with or without dots: digits only, 0 when there are none, at most MAX_RUPIAH. */
export const parseRupiah = (text: string) =>
  Math.min(Number(text.replace(/\D/g, '').slice(0, 11)) || 0, MAX_RUPIAH)

/** Flat: interest on the amount borrowed for the whole term (the rate in basis points, so 6,5 stays exact). */
export const flatCost = (amount: number, ratePct: number, months: number) =>
  Math.round((amount * Math.round(ratePct * 100) * months) / 120_000)

/** Efektif (annuity): interest on what is still owed, equal instalments. */
export function effectiveCost(amount: number, ratePct: number, months: number): number {
  const r = ratePct / 1200
  if (r <= 0 || amount <= 0) return 0
  return Math.round((amount * r * months) / (1 - (1 + r) ** -months) - amount)
}

/**
 * Instalments rounded up to Rp100, the last one taking the difference: 11 x 883.400 + 882.600 for 10.600.000 over
 * 12 months.
 */
export function instalments(total: number, months: number) {
  const base = Math.ceil(total / months / 100) * 100
  return { base, last: total - base * (months - 1) }
}

/** The yearly rate on what is still owed that a flat loan's cost equals, in whole per cent (by bisection). */
export function effectiveOfFlat(amount: number, cost: number, months: number): number {
  if (amount <= 0 || cost <= 0) return 0
  const pay = (amount + cost) / months
  let lo = 0
  let hi = 1
  for (let i = 0; i < 60; i += 1) {
    const m = (lo + hi) / 2
    const pv = (pay * (1 - (1 + m) ** -months)) / m
    if (pv > amount) lo = m
    else hi = m
  }
  return Math.round(((lo + hi) / 2) * 1200)
}

/** "Cicilan lebih dari seperempat laba bulan lalu": the share in words. */
export function shareWords(share: number): string {
  if (share < 20) return 'kurang dari seperlima'
  if (share < 25) return 'sekitar seperlima'
  if (share < 34) return 'lebih dari seperempat'
  if (share < 50) return 'lebih dari sepertiga'
  return 'separuh atau lebih'
}

export type Estimate = { cost: number; total: number; base: number; last: number; effective: number | null }

/** The whole estimate, or null while a needed figure is missing. */
export function estimate(
  input:
    | { kind: 'konvensional'; amount: number; months: number; rate: number | null | 'bad'; rateKind: RateKind }
    | { kind: 'syariah'; amount: number; months: number; margin: number | null },
): Estimate | null {
  if (input.amount < MIN_AMOUNT) return null
  let cost: number
  let effective: number | null = null
  if (input.kind === 'syariah') {
    if (input.margin === null || input.margin <= 0) return null
    cost = input.margin
  } else {
    if (input.rate === null || input.rate === 'bad') return null
    cost =
      input.rateKind === 'flat'
        ? flatCost(input.amount, input.rate, input.months)
        : effectiveCost(input.amount, input.rate, input.months)
    if (input.rateKind === 'flat') effective = effectiveOfFlat(input.amount, cost, input.months)
  }
  const total = input.amount + cost
  return { cost, total, ...instalments(total, input.months), effective }
}
