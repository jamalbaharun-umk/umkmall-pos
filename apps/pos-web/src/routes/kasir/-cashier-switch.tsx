import { Button } from '@umkmall/ui/primitives'

// UMK-2172 (design 64): a cashier hands the till to the next cashier. A hard POST to /keluar, so the httpOnly session
// cookie is cleared server-side; the shift stays open, and the next cashier picks their name and enters their PIN.

/** "Ganti kasir": signs this cashier out and opens the cashier picker of this device. */
export function SwitchCashierButton({ size = 'compact' }: { size?: 'compact' | 'medium' }) {
  return (
    <form method="post" action="/keluar" className="contents">
      <input type="hidden" name="ke" value="kasir" />
      <Button width="auto" type="text" size={size} htmlType="submit">
        Ganti kasir
      </Button>
    </form>
  )
}

/** "Keluar": signs this cashier out to the sign-in page. */
export function SignOutButton() {
  return (
    <form method="post" action="/keluar" className="contents">
      <Button width="auto" type="text" size="compact" htmlType="submit">
        Keluar
      </Button>
    </form>
  )
}
