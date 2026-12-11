import { useRouter, useRouterState } from '@tanstack/react-router'
import { Button } from '@umkmall/ui/primitives'
import { useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Illustration } from '@/components/illustration'
import { useActorId } from '@/components/shell'
import { deviceStore } from '@/lib/outbox'
import { offlineExtra } from '@/lib/offline-error'
import { saleOutbox } from '@/routes/kasir/-sale-outbox'

/**
 * r8-02: what a screen that needs signal shows when there is none: Indonesian words, a way back to the till and, when
 * sales still wait on this device, the reason "Tutup kasir" is not reachable yet (r8 close guard).
 */
export function OfflineNotice({ onRetry }: { onRetry?: () => void } = {}) {
  const router = useRouter()
  const extra = offlineExtra(useRouterState({ select: (s) => s.location.pathname }))
  const actorId = useActorId()
  const waiting = saleOutbox.read(deviceStore(), actorId).length
  const [still, setStill] = useState(false)
  const reload = () => (onRetry ? onRetry() : void router.invalidate())
  // V3f-05 / g69d-01: pressed with no signal at all, a reload only fails again, takes the menu and header down with it
  // and logs errors; say it is still offline instead. The page reloads by itself on the 'online' event.
  const retry = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return setStill(true)
    setStill(false)
    reload()
  }
  // R10 a8-01: a report (or any page) that needs signal loads again by itself when the signal returns, as the
  // dashboard does; "Coba lagi" stays for a network the browser still calls online.
  const retryRef = useRef(retry)
  retryRef.current = reload
  useEffect(() => {
    const up = () => retryRef.current()
    window.addEventListener('online', up)
    return () => window.removeEventListener('online', up)
  }, [])
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-12 text-center" role="status">
      <Illustration kind="offline" />
      <p className="text-lg font-semibold text-default-primary">Halaman ini butuh sinyal</p>
      <p className="text-sm text-default-secondary">
        Halaman ini dimuat lagi sendiri saat sinyal kembali. Kasir tetap bisa dipakai tanpa sinyal.
      </p>
      {still && (
        <p className="text-sm font-medium text-default-primary" aria-live="polite">
          Masih belum ada sinyal. Halaman dimuat lagi sendiri begitu sinyal kembali.
        </p>
      )}
      {extra && <p className="text-sm text-default-primary">{extra}</p>}
      {waiting > 0 && (
        <p className="text-sm text-default-primary">
          Masih ada {waiting} penjualan belum terkirim di HP ini. Tutup kasir bisa dipakai setelah semua penjualan ini terkirim. Tunggu sinyal, jangan dihapus kalau masih mau dicatat.
        </p>
      )}
      <ActionRow className="sm:justify-center">
        {/* A plain link on purpose: a full page load is served from the offline copy, a client navigation would run the till's loader and fail again. */}
        <Button asChild type="outline" color="light" width="auto">
          <a href="/kasir">Kembali ke kasir</a>
        </Button>
        <Button width="auto" onClick={retry}>
          Coba lagi
        </Button>
      </ActionRow>
    </div>
  )
}
