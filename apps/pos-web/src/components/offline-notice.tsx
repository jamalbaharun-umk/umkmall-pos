import { useRouter, useRouterState } from '@tanstack/react-router'
import { Button } from '@umkmall/ui/primitives'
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
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center" role="status">
      <p className="text-lg font-semibold text-default-primary">Halaman ini butuh sinyal</p>
      <p className="text-sm text-default-secondary">Sambungkan ke internet, lalu coba lagi. Kasir tetap bisa dipakai tanpa sinyal.</p>
      {extra && <p className="text-sm text-default-primary">{extra}</p>}
      {waiting > 0 && (
        <p className="text-sm text-default-primary">
          Masih ada {waiting} penjualan belum terkirim di HP ini. Tutup kasir bisa dipakai setelah semua penjualan ini terkirim. Tunggu sinyal, jangan dihapus kalau masih mau dicatat.
        </p>
      )}
      <ActionRow className="sm:justify-center">
        <Button type="outline" color="light" width="auto" onClick={() => (onRetry ? onRetry() : void router.invalidate())}>
          Coba lagi
        </Button>
        {/* A plain link on purpose: a full page load is served from the offline copy, a client navigation would run the till's loader and fail again. */}
        <Button asChild width="auto">
          <a href="/kasir">Kembali ke kasir</a>
        </Button>
      </ActionRow>
    </div>
  )
}
