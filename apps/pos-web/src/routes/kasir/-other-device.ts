/** a4-09: the cashier is still signed in on another device. A warning on the sign-in toast, never a block. */
export const otherDeviceNote = (name: string | null | undefined): string =>
  name ? ` Anda juga masih masuk di "${name}". Satu laci dipakai dua perangkat bisa membuat uang tidak pas.` : ''
