// Design 50 (UMK-2149): money going out is confirmed with the amount written large before it is saved, and an amount
// above Rp10.000.000 needs one more tick, so a slip of the finger (one zero too many) is caught before the drawer moves.

/** Above this, the confirm step asks for an extra tick. */
export const BIG_AMOUNT = 10_000_000
/** pos-api's cap on a shift's opening amount (`MAX_OPENING_CASH` in shifts.controller.ts). */
export const MAX_OPENING_CASH = 100_000_000

export const needsExtraCheck = (amount: number) => amount > BIG_AMOUNT
