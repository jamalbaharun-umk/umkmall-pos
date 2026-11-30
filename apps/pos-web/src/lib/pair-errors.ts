import { describeError, type ErrorDescription, type FailureLike } from './describe-error'
import { lockMinutes } from './pairing'

const asFailure = (failure: unknown) => (failure && typeof failure === 'object' ? failure : {}) as FailureLike

/** Design 53: a lock always says "Coba lagi dalam N menit", whole minutes, at least 1. */
const tryAgainIn = (retryAfter: unknown) => {
  const minutes = lockMinutes(retryAfter)
  return minutes ? `Coba lagi dalam ${minutes} menit.` : 'Coba lagi dalam beberapa menit.'
}

/**
 * Error text for the owner's "Pasang perangkat kasir" (UMK-2022, design 53). pos-api answers one text for a wrong, a
 * used and an expired code (422, per field); a lock after wrong codes is 429 with `retryAfter`. The rest is the shared
 * mapping.
 */
export function describePairError(failure: unknown, fallback: string): ErrorDescription {
  const f = asFailure(failure)
  if (f.status === 422)
    return {
      what: 'Kode 6 angka yang Anda ketik tidak cocok, sudah dipakai, atau sudah kedaluwarsa.',
      todo: 'Tekan Kode baru di HP kasir, lalu ketik kode yang baru.',
      code: 'PAIRING_CODE_INVALID',
      primary: 'none',
    }
  if (f.status === 429)
    return {
      what: 'Terlalu banyak kode salah, jadi pemasangan perangkat dikunci sementara.',
      todo: tryAgainIn(f.retryAfter),
      code: 'PAIRING_LOCKED',
      primary: 'none',
    }
  if (f.status === 403)
    return {
      what: 'Akun Anda tidak boleh memasang perangkat kasir.',
      todo: 'Minta pemilik toko memasangnya, atau masuk dengan akun pemilik.',
      code: '403',
      primary: 'none',
    }
  return describeError(failure, fallback)
}

/**
 * The banner behind the dialog when no code could be asked for. A 429 is no connection problem, so it says the same
 * wait as the dialog instead of "Periksa sambungan" (Mac QA 2026-11-30).
 */
export function codeRequestBanner(failure: unknown): string {
  const f = asFailure(failure)
  if (f.status === 429) return `Terlalu banyak permintaan kode dari jaringan ini. ${tryAgainIn(f.retryAfter)}`
  return 'Kode pasang belum bisa dibuat. Periksa sambungan, lalu coba lagi.'
}

/**
 * Whether a failed code request also opens the error dialog. A 429 does not: the banner already says the wait, and the
 * same sentence twice (banner and dialog) read as two problems (persona review 2026-11-30).
 */
export const codeRequestNeedsDialog = (failure: unknown) => asFailure(failure).status !== 429

/** The cashier phone asking for a code: too many requests from this network answer 429 with `retryAfter`. */
export function describeCodeRequestError(failure: unknown, fallback: string): ErrorDescription {
  const f = asFailure(failure)
  if (f.status === 429)
    return {
      what: 'Terlalu banyak permintaan kode dari jaringan ini.',
      todo: tryAgainIn(f.retryAfter),
      code: 'PAIRING_RATE_LIMITED',
      primary: 'none',
    }
  return describeError(failure, fallback)
}
