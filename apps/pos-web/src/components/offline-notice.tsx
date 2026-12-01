import { useRouter, useRouterState } from '@tanstack/react-router'
import { Button } from '@umkmall/ui/primitives'
import { useEffect, useRef } from 'react'
import { ActionRow } from '@/components/action-row'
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
  const retry = () => (onRetry ? onRetry() : void router.invalidate())
  // R10 a8-01: a report (or any page) that needs signal loads again by itself when the signal returns, as the
  // dashboard does; "Coba lagi" stays for a network the browser still calls online.
  const retryRef = useRef(retry)
  retryRef.current = retry
  useEffect(() => {
    const up = () => retryRef.current()
    window.addEventListener('online', up)
    return () => window.removeEventListener('online', up)
  }, [])
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center" role="status">
      <p className="text-lg font-semibold text-default-primary">Halaman ini butuh sinyal</p>
      <p className="text-sm text-default-secondary">
        Halaman ini dimuat lagi sendiri saat sinyal kembali. Kasir tetap bisa dipakai tanpa sinyal.
      </p>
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
