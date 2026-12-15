import { useRef, useState } from 'react'
import { notifySuccess, showError } from './feedback'

// A file fetched through a pos-web session route (the bank PDF, a CSV): saved under the server's file name, then the
// success toast or the shared error dialog. Used by Kesehatan usaha and Modal usaha.

export type Download = { href: string; filename: string; what: string; done: string }

/** Fetches a file through the session route, saves it under the server's file name, then the toast or the error dialog. */
export function useDownload({ href, filename, what, done }: Download) {
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const start = async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const res = await fetch(href).catch(() => null)
      if (!res?.ok) {
        const body = res?.headers.get('content-type')?.includes('application/json')
          ? ((await res.json().catch(() => null)) as { message?: string } | null)
          : null
        showError(
          { status: res?.status ?? 0, error: body?.message },
          { action: `membuat ${what}`, fallback: `${what} belum bisa dibuat.`, retry: () => void start() },
        )
        return
      }
      const named = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1]
      const url = URL.createObjectURL(await res.blob())
      Object.assign(document.createElement('a'), { href: url, download: named ?? filename }).click()
      URL.revokeObjectURL(url)
      notifySuccess(done)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, start }
}
