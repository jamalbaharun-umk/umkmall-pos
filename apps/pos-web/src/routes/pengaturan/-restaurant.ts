// UMK-2385 design 74: the pure rules of Pengaturan > Mode restoran, Mulai's business question and the dashboard card.

export type RestaurantSettings = {
  enabled: boolean
  menuOptions: boolean
  lineNotes: boolean
  orderTypes: boolean
  bundles: boolean
  kitchenTickets: boolean
  queueNumbers: boolean
  dineIn: boolean
  takeaway: boolean
  ojol: boolean
  defaultOrderType: OrderType
}
export type OrderType = 'dine_in' | 'takeaway' | 'ojol'
export type FeatureKey = 'menuOptions' | 'lineNotes' | 'orderTypes' | 'bundles' | 'kitchenTickets' | 'queueNumbers'

/** The switches under "Mode restoran", in the design's order, with the one-line hint under each. */
export const FEATURES: { key: FeatureKey; label: string; hint: string }[] = [
  { key: 'menuOptions', label: 'Pilihan menu', hint: 'Level pedas, topping, gula' },
  { key: 'lineNotes', label: 'Catatan per item', hint: 'Contoh: tanpa bawang' },
  { key: 'orderTypes', label: 'Jenis pesanan', hint: 'Makan di sini, bungkus, ojol' },
  { key: 'bundles', label: 'Paket', hint: 'Beberapa menu satu harga' },
  { key: 'kitchenTickets', label: 'Tiket dapur', hint: 'Cetak pesanan untuk dapur' },
  { key: 'queueNumbers', label: 'Nomor antrean', hint: 'Nomor besar di struk' },
]

export const ORDER_TYPES: { key: OrderType; flag: 'dineIn' | 'takeaway' | 'ojol'; label: string; hint: string }[] = [
  { key: 'dine_in', flag: 'dineIn', label: 'Makan di sini', hint: 'Nomor meja boleh diisi' },
  { key: 'takeaway', flag: 'takeaway', label: 'Bungkus', hint: 'Tercetak besar di tiket' },
  { key: 'ojol', flag: 'ojol', label: 'Ojol', hint: 'GoFood, GrabFood, ShopeeFood' },
]

/** The success toast after one switch changed. */
export function switchToast(label: string, on: boolean): string {
  return `${label} ${on ? 'menyala' : 'mati'}`
}

/** Turning off the last order type is refused by pos-api; the screen says so before asking. */
export function lastOrderTypeOff(s: RestaurantSettings, flag: 'dineIn' | 'takeaway' | 'ojol'): boolean {
  return ORDER_TYPES.filter((t) => t.flag !== flag).every((t) => !s[t.flag])
}

/** Mulai's six answers (design 74, screen 1) and the stored business type of each. */
export const BUSINESS_KINDS = [
  { value: 'retail', label: 'Toko atau warung kelontong' },
  { value: 'restaurant', label: 'Rumah makan atau warung makan' },
  { value: 'cafe', label: 'Kafe atau kedai kopi' },
  { value: 'bakery', label: 'Bakery atau jajanan' },
  { value: 'catering', label: 'Katering' },
  { value: 'other', label: 'Jasa atau usaha lain' },
] as const

export const FOOD_KINDS: readonly string[] = ['fnb', 'restaurant', 'cafe', 'bakery', 'catering']

/** The features Mulai's second screen lists as turned on. */
export const MODE_FEATURE_NAMES = ['Pilihan menu', 'Catatan per item', 'Jenis pesanan', 'Paket', 'Tiket dapur', 'Nomor antrean']

export type SetupStep = { key: string; label: string; done: boolean; to: string }
export type RestaurantSetup = { visible: boolean; complete: boolean; doneCount: number; steps: SetupStep[] }

/** "3 dari 5 langkah belum selesai". */
export function stepsLeftText(s: RestaurantSetup): string {
  const left = s.steps.length - s.doneCount
  return `${left} dari ${s.steps.length} langkah belum selesai`
}

/** The card's link: the first open step ("Mulai dari pilihan menu"). */
export function firstOpenStep(s: RestaurantSetup): SetupStep | null {
  return s.steps.find((x) => !x.done) ?? null
}

const START_WORDS: Record<string, string> = {
  menu_options: 'Mulai dari pilihan menu',
  order_types: 'Mulai dari jenis pesanan',
  printer: 'Mulai dari printer',
  kitchen_tickets: 'Mulai dari tiket dapur',
  bundle: 'Mulai dari paket',
}
export const startWords = (step: SetupStep): string => START_WORDS[step.key] ?? `Buka ${step.label.toLowerCase()}`
