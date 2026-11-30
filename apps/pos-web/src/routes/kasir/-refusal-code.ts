// Which pos-api refusal codes the till passes on to its screens. Lower-case codes are the payment flow's (UMK-1991).
// Upper-case validation codes are passed only when a till screen branches on them, so a new pos-api code never reaches
// a caller that did not expect it (PHONE_DUPLICATE, PRODUCT_HAS_STOCK and the rest stay out).

/** The upper-case codes a till screen acts on: `index.tsx` and `-helper-till.tsx`. Add one here with its caller. */
export const TILL_UPPER_CODES = ['DISCOUNT_APPROVAL_REQUIRED', 'INGREDIENT_SHORT'] as const

export function tillCodeOf(code: unknown): string | undefined {
  if (typeof code !== 'string') return undefined
  if (/^[a-z][a-z_]{1,39}$/.test(code)) return code
  return (TILL_UPPER_CODES as readonly string[]).includes(code) ? code : undefined
}
