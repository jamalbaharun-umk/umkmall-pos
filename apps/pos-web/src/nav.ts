import type { LucideIcon } from 'lucide-react'
import {
  Cable,
  Plug,
  Printer,
  UtensilsCrossed,
  AlertTriangle,
  Archive,
  Banknote,
  BookOpen,
  Globe,
  Store,
  CalendarDays,
  Clock,
  CookingPot,
  CreditCard,
  Database,
  Factory,
  FileText,
  HeartPulse,
  HandCoins,
  Landmark,
  Layers,
  LayoutDashboard,
  ListChecks,
  ListOrdered,
  MessageCircleQuestion,
  Sparkles,
  MessagesSquare,
  MonitorSmartphone,
  Palette,
  PackagePlus,
  PiggyBank,
  Plus,
  Receipt,
  Settings,
  ScrollText,
  ShoppingCart,
  ShieldCheck,
  TicketPercent,
  Users,
  UsersRound,
  Wallet,
  Zap,
  Lightbulb,
  Scale,
} from 'lucide-react'
import { PAIR_MENU_LABEL } from './lib/pairing'

/**
 * THE navigation of the signed-in app, in Lakasir's order (TenantPanelProvider). One line per screen: a session
 * that adds a screen adds or fixes its line here. An entry shows only when its route exists in the route tree and
 * the actor holds its `permission`, so a line for a screen that is not built yet stays hidden until it is.
 */
export type NavItem = {
  to: string
  label: string
  icon: LucideIcon
  permission?: string
  /**
   * UMK-2121: a team screen, hidden in solo-owner mode (a store without active staff) and back with the first staff
   * member. `storeCash`: Kas toko stays while the store still holds cash outside the drawer (owner decision 2026-11-28).
   */
  team?: true | 'storeCash'
}
export type NavGroup = { label?: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  {
    items: [
      { to: '/', label: 'Dasbor', icon: LayoutDashboard },
      { to: '/asisten', label: 'Asisten POS', icon: MessageCircleQuestion },
      { to: '/usulan', label: 'Usulan asisten', icon: Lightbulb, permission: 'reports.view' },
      { to: '/kasir', label: 'Kasir', icon: Zap, permission: 'sales.create' },
      { to: '/kasir/riwayat', label: 'Riwayat penjualan', icon: Banknote },
      // UMK-1963: the shift cash ledger and the store's cash outside every drawer.
      { to: '/kasir/shift', label: 'Riwayat kasir', icon: Clock, permission: 'sales.create' },
      { to: '/kasir/kas-laci', label: 'Kas laci', icon: Wallet, permission: 'sales.create' },
      { to: '/kas-toko', label: 'Kas toko', icon: PiggyBank, permission: 'reports.view', team: 'storeCash' },
      { to: '/kas-toko/setoran', label: 'Setoran penagih', icon: HandCoins, permission: 'reports.view', team: true },
      { to: '/pemasok', label: 'Pemasok', icon: ListOrdered, permission: 'purchasing.manage' },
      { to: '/pelanggan', label: 'Pelanggan', icon: UsersRound, permission: 'members.manage' },
      { to: '/metode-pembayaran', label: 'Metode pembayaran', icon: CreditCard, permission: 'catalog.manage' },
      { to: '/piutang', label: 'Kasbon pelanggan', icon: CalendarDays, permission: 'receivables.manage' },
      { to: '/pengeluaran', label: 'Pengeluaran', icon: Receipt, permission: 'expenses.manage' },
    ],
  },
  {
    label: 'Inventori',
    items: [
      { to: '/pembelian', label: 'Pembelian', icon: PackagePlus, permission: 'purchasing.manage' },
      // G1a (design 83): what to buy per supplier, sent by WhatsApp as a draft purchase.
      { to: '/belanja', label: 'Daftar belanja', icon: ShoppingCart, permission: 'purchasing.manage' },
      { to: '/stok-opname', label: 'Hitung stok', icon: Database, permission: 'purchasing.manage' },
      { to: '/catalog/products', label: 'Produk', icon: Archive },
      // UMK-2125 (design 43): the cost of one portion from its recipe.
      { to: '/resep', label: 'Resep', icon: CookingPot, permission: 'catalog.manage' },
      // UMK-2132 (design 45): record a production run, ingredients out and finished product in.
      { to: '/produksi', label: 'Produksi', icon: Factory, permission: 'catalog.manage' },
      { to: '/catalog/categories', label: 'Kategori', icon: Layers },
    ],
  },
  {
    label: 'Pengguna',
    items: [
      { to: '/staf', label: 'Staf', icon: Users, permission: 'staff.manage', team: true },
      { to: '/staf/peran', label: 'Peran', icon: ListChecks, permission: 'staff.manage', team: true },
    ],
  },
  {
    items: [
      { to: '/laporan', label: 'Laporan', icon: FileText, permission: 'reports.view' },
      // UMK-1964: who still owes, how much, who is overdue.
      { to: '/laporan/kasbon', label: 'Laporan kasbon', icon: HandCoins, permission: 'reports.view' },
      // Feature 37: sales against expenses per day, month or year.
      { to: '/laporan/penjualan-pengeluaran', label: 'Penjualan dan pengeluaran', icon: FileText, permission: 'reports.view' },
      // V3-08 (design 68): revenue per buyer source the till recorded.
      { to: '/laporan/asal-pembeli', label: 'Omzet per asal pembeli', icon: FileText, permission: 'reports.view' },
      { to: '/laporan/hasil-promosi', label: 'Hasil promosi', icon: FileText, permission: 'reports.view' },
      // UMK-2385 design 76: revenue per order type and ojol app.
      { to: '/laporan/jenis-pesanan', label: 'Omzet per jenis pesanan', icon: FileText, permission: 'reports.view' },
      // Design 72: seven measures against a written standard, the store's own health report.
      { to: '/kesehatan-usaha', label: 'Kesehatan usaha', icon: HeartPulse, permission: 'reports.view' },
      { to: '/bandingkan', label: 'Bandingkan tokoku', icon: Scale, permission: 'reports.view' },
      // G4a/G4b: loan readiness and calculator; owner only (pos-api answers 403 to anyone else).
      { to: '/modal-usaha', label: 'Modal usaha', icon: Landmark, permission: 'payments.manage' },
    ],
  },
  { items: [{ to: '/voucher', label: 'Voucher', icon: TicketPercent, permission: 'vouchers.manage' }] },
  {
    items: [
      { to: '/pengaturan', label: 'Pengaturan', icon: Settings, permission: 'catalog.manage' },
      // UMK-2385 (design 74): the owner changes it; an admin sees it read-only.
      { to: '/pengaturan/mode-restoran', label: 'Mode restoran', icon: UtensilsCrossed, permission: 'catalog.manage' },
      // UMK-2385 design 77: stations and the categories each one makes.
      { to: '/pengaturan/tiket-dapur', label: 'Tiket dapur', icon: UtensilsCrossed, permission: 'catalog.manage' },
      // UMK-2385 design 78: this device's printers (Android app); open to everyone, the cashier reconnects its printer.
      { to: '/pengaturan/printer', label: 'Printer', icon: Printer },
      // UMK-2152 (design 53): under Pengaturan and not a team screen; a solo owner pairs a cashier's phone here, and
      // the phone's instruction names this entry.
      { to: '/staf/perangkat', label: PAIR_MENU_LABEL, icon: MonitorSmartphone, permission: 'staff.manage' },
      // UMK-1962: each admin's own void PIN; owners hold every permission, so they always see it.
      // UMK-2020: the store's account at a payment gateway; owner only (Admin lacks payments.manage).
      { to: '/pengaturan/pembayaran-online', label: 'Pembayaran Online', icon: Globe, permission: 'payments.manage' },
      // G2b (design 88b): the public catalogue page and its WhatsApp number; owner only (pos-api checks the kind).
      { to: '/pengaturan/katalog-online', label: 'Katalog online', icon: Store, permission: 'payments.manage' },
      // UMK-2041: gateway money that paid no sale, and refused refunds; owner only.
      { to: '/perlu-ditinjau', label: 'Perlu ditinjau', icon: AlertTriangle, permission: 'payments.manage' },
      // UMK-1969: the staff audit log (design 32); owner only (staff.manage is held by no default role but Pemilik).
      { to: '/pengaturan/log-aktivitas', label: 'Log aktivitas', icon: ScrollText, permission: 'staff.manage', team: true },
      // UMK-2171 (design 64): UMKMall's agent, its switch and today's actions; owner only (pos-api checks the kind too).
      { to: '/pengaturan/asisten', label: 'Asisten UMKMall', icon: MessagesSquare, permission: 'payments.manage' },
      { to: '/pengaturan/asisten-pos', label: 'Asisten POS', icon: MessageCircleQuestion, permission: 'payments.manage' },
      { to: '/pengaturan/asisten-otomatis', label: 'Asisten otomatis', icon: Sparkles, permission: 'payments.manage' },
      // A6 (design 82): outside services the preset assistants may use, and what they did with them; owner only.
      { to: '/pengaturan/koneksi', label: 'Koneksi asisten', icon: Plug, permission: 'payments.manage' },
      // Plan 2026-12-13-001: AI apps connected over MCP (Claude, Codex, Hermes); owner only (pos-api checks the kind).
      { to: '/pengaturan/aplikasi-ai', label: 'Aplikasi AI', icon: Cable, permission: 'payments.manage' },
      { to: '/pengaturan/log-asisten', label: 'Log asisten', icon: ScrollText, permission: 'payments.manage' },
      { to: '/pengaturan/keamanan', label: 'Keamanan', icon: ShieldCheck, permission: 'sales.void' },
      // UMK-2134: every person's own guides (coach marks), replay and "Teks besar".
      { to: '/pengaturan/panduan', label: 'Panduan', icon: BookOpen },
      // Design 80 (S5): light, dark or the device's setting, kept per device.
      { to: '/pengaturan/tampilan', label: 'Tampilan', icon: Palette },
    ],
  },
]

/** Route ids that render full-screen, without the shell (Lakasir's POS page uses the bare layout too). */
export const BARE_ROUTES = ['/kasir/', '/kasir/masuk', '/kasir/struk/$id', '/kasir/tiket/$id', '/k/$slug/']
/**
 * UMK-2124: the only screens of a helper session ("Mode pembantu"), by path, for the root's redirect before anything
 * loads: the sales-only till (`/kasir`), a receipt (`/kasir/struk/<id>`) and its kitchen tickets (`/kasir/tiket/<id>`).
 */
export const helperMayOpen = (pathname: string) =>
  /^\/kasir\/?$/.test(pathname) || /^\/kasir\/(struk|tiket)\/[^/]+\/?$/.test(pathname)

/** Solo-owner mode as the owner's `/tenant/me` tells it; absent (a cashier, or offline) means "show the team". */
export type SoloNav = { active: boolean; storeCash: boolean }

/** Whether an entry shows in solo-owner mode: team screens hide, Kas toko stays while it holds cash. */
const shownSolo = (i: NavItem, solo?: SoloNav | null) =>
  !solo?.active || !i.team || (i.team === 'storeCash' && solo.storeCash)

/** The groups the actor sees: entries with an existing route and a held permission; empty groups dropped. */
export function visibleNav(
  nav: NavGroup[],
  routeExists: (to: string) => boolean,
  permissions: readonly string[],
  solo?: SoloNav | null,
) {
  return nav
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (i) => routeExists(i.to) && (!i.permission || permissions.includes(i.permission)) && shownSolo(i, solo),
      ),
    }))
    .filter((g) => g.items.length > 0)
}

/** The entry for the current page: the longest `to` that is the path or a parent of it (`/staf/peran` beats `/staf`). */
export function activeNav(nav: NavGroup[], pathname: string): string | undefined {
  return nav
    .flatMap((g) => g.items.map((i) => i.to))
    .filter((to) => pathname === to || (to !== '/' && pathname.startsWith(`${to}/`)))
    .sort((a, b) => b.length - a.length)[0]
}

/**
 * Design 80 (Lapak): the phone's bottom tabs. At most four screens plus "Menu", which opens the full navigation. Those
 * who read reports get the store's view (Dasbor, Kasir, Produk, Laporan); everyone else gets the till's (Dasbor,
 * Kasir, Kasbon, Riwayat). Each tab is an entry of NAV, shown only when the actor sees that entry, so a tab never
 * opens a screen the sidebar hides.
 */
export type PhoneTab = { to: string; label: string; icon: IconKey }
/** Glyph names of the library's Icon (the tab bar draws only those). */
export type IconKey = 'home' | 'bag' | 'grid' | 'file-text' | 'tile-wallet' | 'clock'

const STORE_TABS: PhoneTab[] = [
  { to: '/', label: 'Dasbor', icon: 'home' },
  { to: '/kasir', label: 'Kasir', icon: 'bag' },
  { to: '/catalog/products', label: 'Produk', icon: 'grid' },
  { to: '/laporan', label: 'Laporan', icon: 'file-text' },
]
const TILL_TABS: PhoneTab[] = [
  { to: '/', label: 'Dasbor', icon: 'home' },
  { to: '/kasir', label: 'Kasir', icon: 'bag' },
  { to: '/piutang', label: 'Kasbon', icon: 'tile-wallet' },
  { to: '/kasir/riwayat', label: 'Riwayat', icon: 'clock' },
]
export const MAX_PHONE_TABS = 4

/** The tabs for the groups the actor sees (`visibleNav`'s answer), without "Menu". */
export function phoneTabs(visible: NavGroup[], permissions: readonly string[]): PhoneTab[] {
  const shown = new Set(visible.flatMap((g) => g.items.map((i) => i.to)))
  const list = permissions.includes('reports.view') ? STORE_TABS : TILL_TABS
  return list.filter((t) => shown.has(t.to)).slice(0, MAX_PHONE_TABS)
}

/**
 * Design 80: the round shortcuts under the dashboard's purple field, on a phone. Four at most, in this order, each
 * shown only when its route exists and the actor holds its permission (the same test as the navigation).
 */
export type Shortcut = { to: string; label: string; icon: LucideIcon; permission?: string }
export const SHORTCUTS: Shortcut[] = [
  { to: '/kasir', label: 'Jual', icon: ShoppingCart, permission: 'sales.create' },
  { to: '/catalog/products/baru', label: 'Tambah produk', icon: Plus, permission: 'catalog.manage' },
  { to: '/piutang', label: 'Kasbon', icon: CalendarDays, permission: 'receivables.manage' },
  { to: '/pengeluaran', label: 'Pengeluaran', icon: Receipt, permission: 'expenses.manage' },
  { to: '/kasir/riwayat', label: 'Riwayat', icon: Banknote },
]
export const MAX_SHORTCUTS = 4

export function shortcuts(routeExists: (to: string) => boolean, permissions: readonly string[]): Shortcut[] {
  return SHORTCUTS.filter((s) => routeExists(s.to) && (!s.permission || permissions.includes(s.permission))).slice(
    0,
    MAX_SHORTCUTS,
  )
}
