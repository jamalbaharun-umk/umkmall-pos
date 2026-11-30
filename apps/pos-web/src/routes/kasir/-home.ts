/**
 * Where a signed-in actor lands after a PIN sign-in (UMK-2151): the till for whoever may sell, else the first screen
 * their permissions open. A collector (receivables only) used to land on the till's "no permission to sell" error.
 */
export function homeAfterSignIn(permissions: readonly string[]): '/kasir' | '/piutang' | '/' {
  if (permissions.includes('sales.create')) return '/kasir'
  if (permissions.includes('receivables.manage')) return '/piutang'
  return '/'
}
