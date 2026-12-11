import { describe, expect, it } from 'vitest'
import { MAX_PHONE_TABS, NAV, SHORTCUTS, activeNav, helperMayOpen, phoneTabs, shortcuts, visibleNav } from './nav'
import { PAIR_MENU_LABEL } from './lib/pairing'

describe('nav config', () => {
  const all = (to: string) => NAV.flatMap((g) => g.items).some((i) => i.to === to)

  it('hides entries whose route does not exist yet', () => {
    const built = new Set(['/', '/catalog/products'])
    const groups = visibleNav(NAV, (to) => built.has(to), ['catalog.manage'])
    expect(groups.flatMap((g) => g.items.map((i) => i.to))).toEqual(['/', '/catalog/products'])
    expect(groups.map((g) => g.label)).toEqual([undefined, 'Inventori'])
  })

  it('hides entries the actor has no permission for', () => {
    const items = visibleNav(NAV, all, ['sales.create']).flatMap((g) => g.items.map((i) => i.to))
    expect(items).toContain('/kasir')
    expect(items).not.toContain('/staf')
    expect(items).not.toContain('/pembelian')
  })

  it('marks the most specific entry active', () => {
    expect(activeNav(NAV, '/staf/peran')).toBe('/staf/peran')
    expect(activeNav(NAV, '/staf/123')).toBe('/staf')
    expect(activeNav(NAV, '/kasir/riwayat')).toBe('/kasir/riwayat')
    expect(activeNav(NAV, '/catalog/products/abc/ubah')).toBe('/catalog/products')
    expect(activeNav(NAV, '/')).toBe('/')
  })
})

describe('Pengeluaran entry (UMK-1984)', () => {
  it('shows only with expenses.manage', () => {
    const shown = (perms: string[]) =>
      visibleNav(NAV, () => true, perms).flatMap((g) => g.items.map((i) => i.to)).includes('/pengeluaran')
    expect(shown(['reports.view', 'sales.create'])).toBe(false)
    expect(shown(['expenses.manage'])).toBe(true)
  })
})

describe('U7 entries (QA sweep U7)', () => {
  it('a cashier with only sales.create sees none of the U7 screens; the owner sees all four', () => {
    const u7 = ['/pelanggan', '/metode-pembayaran', '/piutang', '/voucher']
    const shown = (perms: string[]) =>
      visibleNav(NAV, () => true, perms).flatMap((g) => g.items.map((i) => i.to)).filter((to) => u7.includes(to))
    expect(shown(['sales.create'])).toEqual([])
    expect(shown(['sales.create', 'members.manage', 'catalog.manage', 'receivables.manage', 'vouchers.manage']).sort()).toEqual(
      [...u7].sort(),
    )
  })
})

describe('Cash drawer and deposit entries (UMK-1924 U3)', () => {
  const shown = (perms: string[]) => visibleNav(NAV, () => true, perms).flatMap((g) => g.items.map((i) => i.to))
  it('Kas laci needs sales.create; Setoran penagih needs reports.view', () => {
    expect(shown(['sales.create'])).toContain('/kasir/kas-laci')
    expect(shown(['sales.create'])).not.toContain('/kas-toko/setoran')
    expect(shown(['reports.view'])).toContain('/kas-toko/setoran')
    expect(shown(['reports.view'])).not.toContain('/kasir/kas-laci')
  })
  it('the deposit history does not light up the store cash entry', () => {
    expect(activeNav(NAV, '/kas-toko/setoran')).toBe('/kas-toko/setoran')
    expect(activeNav(NAV, '/kas-toko')).toBe('/kas-toko')
  })
})

describe('Keamanan entry (UMK-1962)', () => {
  const shown = (perms: string[]) =>
    visibleNav(NAV, () => true, perms).flatMap((g) => g.items.map((i) => i.to)).includes('/pengaturan/keamanan')
  it('shows only with sales.void', () => {
    expect(shown(['sales.create', 'catalog.manage'])).toBe(false)
    expect(shown(['sales.void'])).toBe(true)
  })
  it('is the active entry of its own page, not Pengaturan', () => {
    expect(activeNav(NAV, '/pengaturan/keamanan')).toBe('/pengaturan/keamanan')
    expect(activeNav(NAV, '/pengaturan')).toBe('/pengaturan')
  })
})

describe('Pembayaran Online entry (UMK-2020)', () => {
  const shown = (perms: string[]) =>
    visibleNav(NAV, () => true, perms).flatMap((g) => g.items.map((i) => i.to)).includes('/pengaturan/pembayaran-online')
  it('shows only with payments.manage, which only the owner holds by default', () => {
    expect(shown(['catalog.manage', 'staff.manage', 'sales.create'])).toBe(false)
    expect(shown(['payments.manage'])).toBe(true)
  })
  it('highlights itself, not Pengaturan', () => {
    expect(activeNav(NAV, '/pengaturan/pembayaran-online')).toBe('/pengaturan/pembayaran-online')
  })
})

describe('solo-owner mode (UMK-2121)', () => {
  const all = () => true
  const owner = ['staff.manage', 'reports.view', 'catalog.manage', 'sales.create', 'sales.void']
  const shown = (solo?: { active: boolean; storeCash: boolean } | null) =>
    visibleNav(NAV, all, owner, solo).flatMap((g) => g.items.map((i) => i.to))
  const TEAM = ['/staf', '/staf/peran', '/kas-toko/setoran', '/pengaturan/log-aktivitas']

  it('hides the team screens while the store has no staff', () => {
    const solo = shown({ active: true, storeCash: false })
    expect(solo.filter((to) => TEAM.includes(to))).toEqual([])
    expect(solo).not.toContain('/kas-toko')
    expect(solo).toContain('/kasir')
    expect(solo).toContain('/pengaturan/keamanan')
  })

  it('keeps Perangkat, where the pairing screen sends a solo owner (UMK-2152)', () => {
    expect(shown({ active: true, storeCash: false })).toContain('/staf/perangkat')
    const entry = NAV.flatMap((g) => g.items).find((i) => i.to === '/staf/perangkat')
    expect(entry?.label).toBe(PAIR_MENU_LABEL)
    // Design 53: under Pengaturan, where the phone's instruction says it is.
    const group = NAV.find((g) => g.items.some((i) => i.to === '/staf/perangkat'))
    expect(group?.items.some((i) => i.to === '/pengaturan')).toBe(true)
  })

  it('keeps Kas toko while it still holds cash', () => {
    expect(shown({ active: true, storeCash: true })).toContain('/kas-toko')
  })

  it('shows every team screen again with the first staff member, or when the mode is unknown', () => {
    for (const s of [{ active: false, storeCash: false }, null, undefined])
      expect(TEAM.every((to) => shown(s).includes(to))).toBe(true)
  })
})

describe('Resep entry (UMK-2125)', () => {
  it('shows only with catalog.manage, under Inventori', () => {
    const find = (perms: string[]) =>
      visibleNav(NAV, () => true, perms).find((g) => g.items.some((i) => i.to === '/resep'))
    expect(find(['sales.create'])).toBeUndefined()
    expect(find(['catalog.manage'])?.label).toBe('Inventori')
    expect(activeNav(NAV, '/resep/abc')).toBe('/resep')
  })

  it('lets a helper session open only the till, a receipt and its kitchen tickets (UMK-2124, UMK-2385)', () => {
    for (const ok of ['/kasir', '/kasir/', '/kasir/struk/abc', '/kasir/struk/abc/', '/kasir/tiket/abc']) expect(helperMayOpen(ok)).toBe(true)
    for (const no of ['/', '/kasir/riwayat', '/kasir/tutup', '/kasir/struk', '/kasir/tiket', '/kasir/struk/a/b', '/catalog/products', '/kasirx'])
      expect(helperMayOpen(no)).toBe(false)
  })
})

describe('phone tabs and shortcuts (design 80)', () => {
  const all = () => true
  const OWNER = ['reports.view', 'sales.create', 'catalog.manage', 'receivables.manage', 'expenses.manage']
  const CASHIER = ['sales.create', 'receivables.manage', 'members.add']
  const tabs = (perms: string[], exists: (to: string) => boolean = all) =>
    phoneTabs(visibleNav(NAV, exists, perms), perms).map((t) => t.label)

  it('a reader of reports gets the store view, a cashier the till view', () => {
    expect(tabs(OWNER)).toEqual(['Dasbor', 'Kasir', 'Produk', 'Laporan'])
    expect(tabs(CASHIER)).toEqual(['Dasbor', 'Kasir', 'Kasbon', 'Riwayat'])
  })

  it('a tab appears only when its entry is in the visible navigation', () => {
    expect(tabs(['receivables.manage'])).toEqual(['Dasbor', 'Kasbon', 'Riwayat'])
    expect(tabs(OWNER, (to) => to !== '/laporan')).toEqual(['Dasbor', 'Kasir', 'Produk'])
  })

  it('never more than four screens (the fifth tab is Menu)', () => {
    for (const perms of [OWNER, CASHIER, []]) expect(tabs(perms).length).toBeLessThanOrEqual(MAX_PHONE_TABS)
  })

  it('every tab points at a NAV entry, so the sidebar shows the same screens', () => {
    const entries = new Set(NAV.flatMap((g) => g.items.map((i) => i.to)))
    for (const t of phoneTabs(visibleNav(NAV, all, OWNER), OWNER).concat(phoneTabs(visibleNav(NAV, all, CASHIER), CASHIER)))
      expect(entries.has(t.to), t.to).toBe(true)
  })

  it('shortcuts follow permissions and existing routes, four at most', () => {
    const labels = (perms: string[], exists: (to: string) => boolean = all) => shortcuts(exists, perms).map((s) => s.label)
    expect(labels(OWNER)).toEqual(['Jual', 'Tambah produk', 'Kasbon', 'Pengeluaran'])
    expect(labels(CASHIER)).toEqual(['Jual', 'Kasbon', 'Riwayat'])
    expect(labels([])).toEqual(['Riwayat'])
    expect(labels(OWNER, (to) => to !== '/catalog/products/baru')).toEqual(['Jual', 'Kasbon', 'Pengeluaran', 'Riwayat'])
    expect(SHORTCUTS.every((s) => s.label.length <= 14)).toBe(true)
  })
})
