// Design 79 "Perbaikan": a page whose load failed because the server did not answer (pos-api or UMKMall's sign-in
// down, or too slow) while the device itself is online. The words are api.server.ts's API_DOWN and UMKMALL_DOWN; a
// server function rethrows only the message, so the message is what the screen can read.
const SERVER_DOWN_WORDS = /tidak bisa terhubung ke server kasir|layanan login umkmall sedang tidak bisa dihubungi/i

export const isServerDown = (error: unknown): boolean =>
  error instanceof Error && SERVER_DOWN_WORDS.test(error.message)

/** How often the "Sedang diperbaiki" screen tries the page again by itself. */
export const SERVER_DOWN_RETRY_MS = 30_000
