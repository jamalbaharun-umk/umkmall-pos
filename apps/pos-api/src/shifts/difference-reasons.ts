// Why a drawer count differs from the expected cash. A pick-list the cashier chooses from at close; `other` needs a
// note. Codes are stored, the words live in pos-web.
export const DIFFERENCE_REASONS = [
  'wrong_change',
  'miscount',
  'unrecorded_cash_out',
  'unrecorded_cash_in',
  'other',
] as const;
export type DifferenceReason = (typeof DIFFERENCE_REASONS)[number];
