import { Button, Dialog } from '@umkmall/ui'
import { useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { clearOfflineCaches } from '@/lib/scoped-store'

// UMK-2172 (design 64): a cashier hands the till to the next cashier ("Ganti kasir") or signs out ("Keluar"). A hard
// POST to /keluar, so the httpOnly session cookie is cleared server-side; the shift stays open. An unpaid cart is never
// dropped silently: the cashier is asked to hold it first (UMK-2155 hold), and leaves only once it is held.

// a2-09: "Minta persetujuan" is "Ganti kasir" for a discount: the cart is held, an admin or the owner signs in on this
// till with their own PIN, opens the held cart and gives the discount (owner ruling: asked in person, no phone request).
type Leave = 'kasir' | 'keluar' | 'persetujuan'
const WORDS: Record<Leave, { label: string; confirm: string; title: string; ask: string }> = {
  kasir: {
    label: 'Ganti kasir',
    confirm: 'Tahan dan ganti kasir',
    title: 'Keranjang belum dibayar',
    ask: 'Tahan keranjang dulu? Keranjang yang ditahan bisa dibuka lagi nanti.',
  },
  keluar: {
    label: 'Keluar',
    confirm: 'Tahan dan keluar',
    title: 'Keranjang belum dibayar',
    ask: 'Tahan keranjang dulu? Keranjang yang ditahan bisa dibuka lagi nanti.',
  },
  persetujuan: {
    label: 'Minta persetujuan diskon',
    confirm: 'Tahan, admin masuk',
    title: 'Minta admin atau pemilik',
    ask: 'Keranjang ditahan dulu. Admin atau pemilik masuk di HP ini dengan PIN-nya, membuka Keranjang ditahan, lalu memberi diskon dan menerima pembayaran.',
  },
}

export function LeaveTillButton({
  leave,
  hasCart = false,
  onHold,
  size = 'compact',
}: {
  leave: Leave
  hasCart?: boolean
  /** Holds the cart; true once it is held (a failure shows its own error dialog). */
  onHold?: () => Promise<boolean>
  size?: 'compact' | 'medium'
}) {
  const form = useRef<HTMLFormElement>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const words = WORDS[leave]

  async function holdAndLeave() {
    if (busy || !onHold) return
    setBusy(true)
    const held = await onHold()
    setBusy(false)
    if (!held) return setAsking(false)
    form.current?.requestSubmit()
  }

  return (
    <>
      <form
        ref={form}
        method="post"
        action="/keluar"
        className="contents"
        onSubmit={(e) => {
          if (hasCart && !busy && !asking) {
            e.preventDefault()
            setAsking(true)
            return
          }
          clearOfflineCaches()
        }}
      >
        {leave !== 'keluar' && <input type="hidden" name="ke" value="kasir" />}
        <Button width="auto" type="text" size={size} className="min-h-11" htmlType="submit">
          {words.label}
        </Button>
      </form>
      <Dialog open={asking} onOpenChange={(o) => !o && !busy && setAsking(false)} title={words.title} size="small" centered>
        <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
          <p className="text-sm text-default-secondary">{words.ask}</p>
          <ActionRow>
            <Button width="auto" type="outline" color="light" size="small" disabled={busy} onClick={() => setAsking(false)}>
              Kembali
            </Button>
            <Button width="auto" size="small" isLoading={busy} onClick={() => void holdAndLeave()}>
              {words.confirm}
            </Button>
          </ActionRow>
        </div>
      </Dialog>
    </>
  )
}
