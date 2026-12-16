// G3a "Bandingkan tokoku" (plan 2026-12-15-003, design 85): the shape of GET /benchmark and the words the screen
// says about each measure. Pure logic, no React and no I/O.

export type MetricKey = 'growthPct' | 'marginPct' | 'basket' | 'stockDays' | 'qrisPct'
export type MetricRow = {
  key: MetricKey
  mine: number | null
  median: number | null
  peers: number
  below: number | null
  above: number | null
  place: number | null
}
export type Region = { province: string; city: string; district: string }
export type Benchmark =
  | { state: 'off'; businessType: string | null; region: null }
  | { state: 'young'; businessType: string | null; region: Region; daysLeft: number }
  | { state: 'waiting'; businessType: string | null; region: Region }
  | { state: 'thin'; businessType: string | null; region: Region; monthTo: string }
  | {
      state: 'ready'
      businessType: string | null
      region: Region
      level: 'district' | 'city' | 'province'
      stores: number
      monthTo: string
      metrics: MetricRow[]
      peak: { mine: number | null; nearby: number | null }
    }

/** Indonesia's 38 provinces, for the region picker. */
export const PROVINCES = [
  'Aceh', 'Sumatera Utara', 'Sumatera Barat', 'Riau', 'Kepulauan Riau', 'Jambi', 'Bengkulu', 'Sumatera Selatan',
  'Kepulauan Bangka Belitung', 'Lampung', 'Banten', 'DKI Jakarta', 'Jawa Barat', 'Jawa Tengah', 'DI Yogyakarta',
  'Jawa Timur', 'Bali', 'Nusa Tenggara Barat', 'Nusa Tenggara Timur', 'Kalimantan Barat', 'Kalimantan Tengah',
  'Kalimantan Selatan', 'Kalimantan Timur', 'Kalimantan Utara', 'Sulawesi Utara', 'Gorontalo', 'Sulawesi Tengah',
  'Sulawesi Barat', 'Sulawesi Selatan', 'Sulawesi Tenggara', 'Maluku', 'Maluku Utara', 'Papua', 'Papua Barat',
  'Papua Barat Daya', 'Papua Selatan', 'Papua Tengah', 'Papua Pegunungan',
] as const

const BUSINESS: Record<string, string> = {
  retail: 'Toko kelontong',
  wholesale: 'Toko grosir',
  fnb: 'Usaha makanan dan minuman',
  fashion: 'Toko pakaian',
  pharmacy: 'Apotek dan toko obat',
  restaurant: 'Warung makan',
  cafe: 'Kafe',
  bakery: 'Toko roti',
  catering: 'Katering',
  other: 'Usaha lain',
}
export const businessLabel = (t: string | null) => (t ? (BUSINESS[t] ?? 'Usaha lain') : 'Usaha')

const title = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase())

/** "Toko kelontong di Kecamatan Tembalang, Kota Semarang", or the city or province when the district is too small. */
export function areaText(b: { businessType: string | null; region: Region }, level: 'district' | 'city' | 'province' = 'district') {
  const r = b.region
  const where =
    level === 'district'
      ? `Kecamatan ${title(r.district)}, ${title(r.city)}`
      : level === 'city'
        ? `${title(r.city)} (kecamatan kurang dari 10 toko)`
        : `Provinsi ${title(r.province)} (kota kurang dari 10 toko)`
  return `${businessLabel(b.businessType)} di ${where}`
}

type Words = { name: string; lo: string; hi: string; fewer: string; more: string; higherIsFaster?: boolean }
const WORDS: Record<MetricKey, Words> = {
  growthPct: {
    name: 'Penjualan 3 bulan terakhir',
    lo: 'tumbuh lebih lambat',
    hi: 'tumbuh lebih cepat',
    fewer: 'penjualannya tumbuh lebih lambat',
    more: 'penjualannya tumbuh lebih cepat',
  },
  marginPct: {
    name: 'Untung dari jualan (sebelum biaya)',
    lo: 'untung lebih kecil',
    hi: 'untung lebih besar',
    fewer: 'untungnya lebih kecil',
    more: 'untungnya lebih besar',
  },
  basket: {
    name: 'Rata-rata belanja sekali bayar',
    lo: 'lebih kecil',
    hi: 'lebih besar',
    fewer: 'belanja sekali bayarnya lebih kecil',
    more: 'belanja sekali bayarnya lebih besar',
  },
  stockDays: {
    name: 'Stok habis terjual tiap berapa hari',
    lo: 'lebih lambat habis',
    hi: 'lebih cepat habis',
    // Fewer days is faster: the bar is turned around.
    fewer: 'stoknya lebih lambat habis terjual',
    more: 'stoknya lebih cepat habis terjual',
    higherIsFaster: true,
  },
  qrisPct: {
    name: 'Pembayaran QRIS',
    lo: 'lebih sedikit QRIS',
    hi: 'lebih banyak QRIS',
    fewer: 'lebih sedikit memakai QRIS',
    more: 'lebih banyak memakai QRIS',
  },
}

const idr = (n: number) => `Rp${n.toLocaleString('id-ID')}`
const signed = (n: number) => (n >= 0 ? `naik ${n}%` : `turun ${Math.abs(n)}%`)

export type RowView = { key: MetricKey; name: string; lo: string; hi: string; place: number | null; sentence: string; text: string }

/** One measure in words: where the dot sits (0 left, 100 right), a sentence about the others, and the store's own figure. */
export function rowView(m: MetricRow): RowView {
  const w = WORDS[m.key]
  if (m.place === null || m.mine === null || m.below === null || m.above === null)
    return { key: m.key, name: w.name, lo: w.lo, hi: w.hi, place: null, sentence: 'Belum cukup data untuk dibandingkan.', text: '' }
  // stockDays: more days is slower, so the store's "below" others are the faster ones.
  const place = w.higherIsFaster ? 100 - m.place : m.place
  const slower = w.higherIsFaster ? m.above : m.below
  const faster = w.higherIsFaster ? m.below : m.above
  const sentence =
    place >= 40 && place <= 60
      ? `Mirip toko sejenis: sekitar ${slower} dari ${m.peers} toko lain ${w.fewer}.`
      : place > 60
        ? `Dari ${m.peers} toko lain, sekitar ${slower} ${w.fewer}.`
        : `Dari ${m.peers} toko lain, sekitar ${faster} ${w.more}.`
  const half = m.median
  // Mac QA 2026-12-16 F2: "tiap 1417 hari" reads as noise; past a year say so in words.
  const everyDays = (d: number) => (d > 365 ? 'dalam lebih dari setahun' : `tiap ${d} hari`)
  const text = {
    growthPct: `Penjualan ${signed(m.mine)}${half === null ? '' : `, separuh toko sejenis ${half >= m.mine ? 'di atas' : 'di bawah'} ${half}%`}.`,
    marginPct: `Untung ${m.mine}% dari harga jual${half === null ? '' : `, separuh toko sejenis ${half >= m.mine ? 'di atas' : 'di bawah'} ${half}%`}.`,
    basket: `${idr(m.mine)} sekali bayar.`,
    stockDays: `Stok di sini habis terjual ${everyDays(m.mine)}${half === null ? '' : `, toko sejenis di tengah ${everyDays(half)}`}.`,
    qrisPct: `${m.mine}% pembayaran lewat QRIS${half === null ? '' : `, toko sejenis di tengah ${half}%`}.`,
  }[m.key]
  return { key: m.key, name: w.name, lo: w.lo, hi: w.hi, place, sentence, text }
}

/** "17.00 sampai 19.00". */
export const hours = (h: number) => `${String(h).padStart(2, '0')}.00 sampai ${String(h + 2).padStart(2, '0')}.00`

/** "November 2026" from the snapshot's month, `YYYY-MM-01`. */
export const monthText = (monthTo: string) =>
  new Date(`${monthTo}T00:00:00Z`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
