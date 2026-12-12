// Pure helpers for signing in and out, kept apart from the server-only cookie code so they can be unit tested.

/** The actor kind inside the session token, read without verifying (pos-api verifies); only used to route a refusal. */
export function sessionKind(token: string): 'owner' | 'cashier' | 'helper' | undefined {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { kind?: unknown }
    return claims.kind === 'cashier' || claims.kind === 'owner' || claims.kind === 'helper' ? claims.kind : undefined
  } catch {
    return undefined
  }
}

/**
 * The local "Masuk (pengembangan)" sign-in: shown and served only where pos-api would also accept it, an explicit
 * development or test NODE_ENV (an unset one refuses) with POS_DEV_USER_ID set.
 */
export function devSignInUser(env: Record<string, string | undefined> = process.env): string | undefined {
  return ['development', 'test'].includes(env.NODE_ENV ?? '') && env.POS_DEV_USER_ID ? env.POS_DEV_USER_ID : undefined
}

/** Why the last sign-in failed, from the status `/masuk*` put in `?gagal=`. */
export function failureText(status: number): string {
  if (status === 0 || status >= 500) return 'Server kasir sedang tidak bisa dihubungi. Coba lagi sebentar lagi.'
  if (status === 401) return 'Sesi Anda sudah berakhir. Masuk lagi.'
  if (status === 422) return 'Data masuk tidak lengkap. Coba lagi.'
  return 'Gagal masuk. Coba lagi sebentar lagi.'
}

/**
 * Where a sign-in may land instead of the POS home (UMK-2054). The cookie holds only a key of this list, never a
 * path, so a sign-in cannot be sent anywhere else. `keamanan`: the owner asked to sign in again to reset their PIN.
 */
export const RETURN_PATHS = {
  keamanan: '/pengaturan/keamanan?lupa=1',
  // UMK-2124: the owner ends a handover whose helper device is gone (needs a fresh sign-in), back on the till.
  pembantu: '/kasir?pembantu=akhiri',
  // UMK-2124: an owner session that cannot park this device's Clerk session signs in again, back on the till.
  kasir: '/kasir',
  // Plan 2026-12-13-001: an AI app asked to connect while the owner was signed out; back to its consent page.
  hubungkan: '/hubungkan',
} as const

/** The landing key `/masuk/ulang` was sent (a form field); anything unknown is Keamanan's, as before. */
export const returnKeyOf = (value: unknown): ReturnKey =>
  typeof value === 'string' && Object.hasOwn(RETURN_PATHS, value) ? (value as ReturnKey) : 'keamanan'
export type ReturnKey = keyof typeof RETURN_PATHS

/** The landing path of a sign-in for the cookie's value: the listed path, or the POS home's "signed in" toast. */
export function landingPath(key: string | undefined): string {
  return key !== undefined && Object.hasOwn(RETURN_PATHS, key) ? RETURN_PATHS[key as ReturnKey] : '/?masuk=1'
}

export const seeOther = (location: string) => new Response(null, { status: 303, headers: { location } })

/**
 * Where `/keluar` lands. `masuk`: the cashier screen's "Masuk sebagai pemilik toko" (the sign-in, no toast). `kasir`:
 * the till's "Ganti kasir" (UMK-2172): the cashier picker of this device, where the next cashier enters their PIN; the
 * shift stays open. Anything else: the sign-in with the sign-out toast.
 */
export function afterSignOut(ke: unknown): string {
  if (ke === 'masuk') return '/'
  if (ke === 'kasir') return '/kasir/masuk'
  return '/?keluar=1'
}
