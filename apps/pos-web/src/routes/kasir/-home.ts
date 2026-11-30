/**
 * Where a signed-in actor lands after a PIN sign-in (UMK-2151): the till for whoever may sell, else the first screen
 * their permissions open. A collector (receivables only) used to land on the till's "no permission to sell" error.
 */
export function homeAfterSignIn(permissions: readonly string[] | null): '/kasir' | '/piutang' | '/' {
  // Permissions that could not be read (offline): the till, where the sign-in page started from, says what is wrong.
  if (permissions === null) return '/kasir'
  if (permissions.includes('sales.create')) return '/kasir'
  if (permissions.includes('receivables.manage')) return '/piutang'
  return '/'
}

/** Someone who only collects kasbon: may take instalments but neither sells nor reads reports (design 52's "Penagihan"). */
export const isCollectorOnly = (can: (permission: string) => boolean): boolean =>
  can('receivables.manage') && !can('sales.create') && !can('reports.view')
