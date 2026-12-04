import type { MemberCredit } from './-api'

// Design 60 (UMK-2166/2167): the kasbon tab of the pay sheet. Pure wording and arithmetic, so the screen stays thin.

type Format = (n: number) => string

/** "Masih berutang Rp75.000, terlambat 5 hari." for a customer who owes; nothing for one who does not. */
export function debtWarning(credit: MemberCredit | null | undefined, rupiah: Format): string | null {
  if (!credit || credit.owed <= 0) return null
  const late = credit.overdueDays > 0 ? `, terlambat ${credit.overdueDays} hari` : ''
  return `Masih berutang ${rupiah(credit.owed)}${late}.`
}

/** What this sale adds to the customer's debt: the total less the down payment, never below 0. */
export const newKasbon = (due: number, downPayment: number) => Math.max(due - (Number.isNaN(downPayment) ? 0 : downPayment), 0)

/**
 * The down payment never pays the whole bill: equal to the total, the cashier is sent to Tunai; above it, it is
 * refused. Empty means no down payment.
 */
export function downPaymentProblem(due: number, downPayment: number): 'pay_cash' | 'invalid' | null {
  if (Number.isNaN(downPayment)) return 'invalid'
  if (downPayment === due) return 'pay_cash'
  if (downPayment > due) return 'invalid'
  return null
}

export const DOWN_PAYMENT_TEXT = {
  pay_cash: 'Bayar di muka sama dengan total. Pakai Tunai saja.',
} as const

/**
 * The refusal for a down payment. g68d-09: no fixed example (a "misalnya 10.000" on a Rp10.000 bill was itself refused);
 * the total it must stay under is named instead.
 */
export const downPaymentText = (problem: 'pay_cash' | 'invalid', due: number, rupiah: Format) =>
  problem === 'pay_cash' ? DOWN_PAYMENT_TEXT.pay_cash : `Bayar di muka harus angka rupiah di bawah total ${rupiah(due)}, atau dikosongkan.`

export const dueText = (days: number) => `Jatuh tempo ${days} hari.`

/** Due days typed by the cashier: a whole number from 1 to 365, else the reason. */
export function dueDaysError(text: string): string | undefined {
  if (!/^\d{1,3}$/.test(text.trim())) return 'Tulis jumlah hari, 1 sampai 365.'
  const n = Number(text.trim())
  return n >= 1 && n <= 365 ? undefined : 'Tulis jumlah hari, 1 sampai 365.'
}

/** "Kasbon maks Rp20.000": the down payment that brings this kasbon down to what is still allowed. */
export const downPaymentForMax = (due: number, maxAllowed: number) => Math.max(due - maxAllowed, 0)
