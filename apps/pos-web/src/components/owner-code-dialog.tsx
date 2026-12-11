import { Button, Dialog } from '@lapak/ui/primitives'
import { ActionRow } from '@/components/action-row'
import type { ReturnKey } from '@/lib/sign-in'

/**
 * UMK-2121 with Clerk (plan 2026-12-11-009): the owner's first PIN, a forgotten one and the owner's own lock need a
 * sign-in of a few minutes ago, never the session alone. "Masuk lagi" ends this POS session and the Clerk session
 * (`POST /masuk/ulang`), the owner signs in with Google again, and lands on `returnTo` with 5 minutes to make the PIN.
 */
export function OwnerCodeDialog({
  open,
  title,
  intro,
  onClose,
  returnTo = 'keamanan',
}: {
  open: boolean
  title: string
  intro: string
  onClose: () => void
  returnTo?: ReturnKey
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={title} size="small" centered>
      <form method="post" action="/masuk/ulang" className="flex flex-col gap-4 px-6 pt-2 pb-6">
        <p className="text-sm text-default-secondary">{intro}</p>
        <input type="hidden" name="kembali" value={returnTo} />
        <ActionRow>
          <Button type="outline" color="light" size="small" width="auto" onClick={onClose}>
            Batal
          </Button>
          <Button htmlType="submit" type="primary" color="primary" size="small" width="auto">
            Masuk lagi
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
