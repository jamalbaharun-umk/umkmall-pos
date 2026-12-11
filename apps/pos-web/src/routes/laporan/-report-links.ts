import { REPORTS } from './-reports'

/** Every report page, in the tab row's order, for the phone's dropdown. */
export const REPORT_LINKS: { href: string; label: string }[] = [
  { href: '/laporan', label: 'Semua laporan' },
  ...Object.entries(REPORTS).map(([jenis, r]) => ({ href: `/laporan/${jenis}`, label: r.title })),
  { href: '/laporan/penjualan-pengeluaran?scale=day&metric=both', label: 'Penjualan dan pengeluaran' },
  { href: '/laporan/untung-rugi?period=today', label: 'Untung rugi' },
  { href: '/laporan/kasbon', label: 'Laporan kasbon' },
  { href: '/laporan/asal-pembeli', label: 'Omzet per asal pembeli' },
  { href: '/laporan/hasil-promosi', label: 'Hasil promosi' },
  { href: '/laporan/jenis-pesanan', label: 'Omzet per jenis pesanan' },
  { href: '/kesehatan-usaha', label: 'Kesehatan usaha' },
]

/** The dropdown's value for a path: the report it is, or its parent page (kasbon of one customer → Laporan kasbon). */
export function currentReport(pathname: string): string | undefined {
  const path = pathname.replace(/\/+$/, '') || '/'
  const base = (href: string) => href.split('?')[0]
  return (
    REPORT_LINKS.find((l) => base(l.href) === path)?.href ??
    REPORT_LINKS.find((l) => base(l.href) !== '/laporan' && path.startsWith(`${base(l.href)}/`))?.href
  )
}
