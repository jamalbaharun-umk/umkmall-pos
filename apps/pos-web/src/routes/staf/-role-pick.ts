import type { Role } from './-api'

/**
 * UMK-2151: a new staff member starts with "Kasir" ticked. The first role the owner adds on top of it that does not
 * let anyone sell (a collector's role) replaces it, so a new collector is collector-only. Adding "Kasir" back, or a
 * role that can sell, keeps both; once the owner has changed anything beyond that first pick, nothing is touched.
 */
export function nextRoleIds(prev: string[], next: string[], defaults: string[], roles: Role[]): string[] {
  const untouched = prev.length === defaults.length && defaults.every((d) => prev.includes(d))
  if (!untouched || defaults.length === 0) return next
  const added = next.filter((id) => !prev.includes(id))
  if (added.length === 0 || !defaults.every((d) => next.includes(d))) return next
  const sells = (id: string) => roles.find((r) => r.id === id)?.permissions.includes('sales.create') ?? false
  return added.some(sells) ? next : next.filter((id) => !defaults.includes(id))
}
