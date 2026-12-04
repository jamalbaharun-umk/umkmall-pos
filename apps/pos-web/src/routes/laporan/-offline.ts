import { looksOffline } from '../../lib/offline-error'

/** The failure a report loader answers when the browser could not reach the server at all (no signal). */
export const REPORT_OFFLINE = 'Tidak ada sinyal.'

type Failure = { ok: false; status: number; error: string; errors?: Record<string, string> }

/**
 * g69d: a report's loader with no signal throws the browser's "Failed to fetch", which the router prints to the
 * console as an error. Answered as a plain failure instead, the page shows the signal screen with nothing thrown.
 */
export function offlineSafe<R>(call: Promise<R>, online: () => boolean = () => (typeof navigator === 'undefined' ? true : navigator.onLine)): Promise<R | Failure> {
  return call.catch((e: unknown) => {
    if (looksOffline(e, online())) return { ok: false as const, status: 0, error: REPORT_OFFLINE }
    throw e
  })
}
