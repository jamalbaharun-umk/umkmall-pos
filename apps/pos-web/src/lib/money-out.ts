// Design 50 (UMK-2149): money going out is confirmed with the amount written large before it is saved, and an amount
// above Rp10.000.000 needs one more tick, so a slip of the finger (one zero too many) is caught before the drawer moves.

/** Above this, the confirm step asks for an extra tick. */
export const BIG_AMOUNT = 10_000_000

export const needsExtraCheck = (amount: number) => amount > BIG_AMOUNT

/** F4-08: the most an opening float may be; above it the till refuses (pos-api's `MAX_OPENING_CASH` says the same). */
export const MAX_OPENING_CASH = 100_000_000
export const OPENING_TOO_BIG = 'Uang awal terlalu besar (paling banyak Rp100.000.000). Periksa lagi angkanya.'
