/** a4-09: the cashier is still signed in on another device. A warning on the sign-in toast, never a block. */
export const otherDeviceNote = (name: string | null | undefined): string =>
  name ? ` Anda juga masih masuk di "${name}". Satu laci dipakai dua perangkat bisa membuat uang tidak pas.` : ''

// R9 a4-09: the toast above lasts a few seconds, and the till that opens next shows nothing about it. The name is kept for
// this tab (session storage) and shown as a banner on the till and on "Buka kasir" until the cashier taps "Mengerti".
const KEY = 'pos.other-device.v1'
type Mem = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function keepOtherDevice(store: Mem | null, name: string | null | undefined) {
  try {
    if (name) store?.setItem(KEY, name)
  } catch {
    // no storage: only the toast warns
  }
}

export function keptOtherDevice(store: Mem | null): string | null {
  try {
    return store?.getItem(KEY) || null
  } catch {
    return null
  }
}

export function dismissOtherDevice(store: Mem | null) {
  try {
    store?.removeItem(KEY)
  } catch {
    // nothing to remove
  }
}

export const otherDeviceBanner = (name: string): string =>
  `Anda juga masih masuk di "${name}". Satu laci dipakai dua perangkat bisa membuat uang tidak pas. Keluar dulu di perangkat itu.`
