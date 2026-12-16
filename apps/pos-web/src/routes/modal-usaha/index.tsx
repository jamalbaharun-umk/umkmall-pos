import { createFileRoute } from '@tanstack/react-router'
import { Button, Card, CheckBox, TextField } from '@lapak/ui'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { ErrorText, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { useDownload } from '@/lib/use-download'
import { loadFinancing } from './-api'
import { type Akad, estimate, MIN_AMOUNT, parseRate, parseRupiah, type RateKind, shareWords, TERMS } from './-calc'

// G4a/G4b "Modal usaha" (plan 2026-12-15-004, design 86): the owner's page to get ready for a loan from a bank or an
// OJK-licensed lender. Tokolio does not lend, does not judge and sends nothing: no offers anywhere else in the POS.
export const Route = createFileRoute('/modal-usaha/')({
  loader: () => loadFinancing(),
  component: FinancingPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

const DOCS = ['NIB (Nomor Induk Berusaha)', 'KTP pemilik', 'Rekening atas nama usaha atau pemilik', 'Rapor usaha dari Tokolio']
/** The ticks stay on this device only: no identity document or its number is ever stored by Tokolio. */
const DOCS_KEY = 'pos.modal-usaha.docs'

const RULES = [
  'Tidak menagih ke toko dan tidak menghubungi kontak di HP.',
  'Tidak menghubungi karyawan toko.',
  'Data tidak diteruskan ke pihak lain, termasuk kantor pajak.',
  'Kalau pengajuan ditolak, alasannya ditulis.',
  'Boleh melunasi lebih cepat tanpa denda.',
  'Cicilan dibayar sendiri oleh pemilik, tidak dipotong otomatis dari QRIS atau penjualan.',
  'Ada orang atau kantor yang bisa dihubungi untuk bertanya.',
]

function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-sm text-default-secondary">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Button
            key={String(o.value)}
            width="auto"
            type={o.value === value ? 'primary' : 'outline'}
            color={o.value === value ? 'primary' : 'light'}
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

function FinancingPage() {
  const f = Route.useLoaderData()
  return (
    <Page crumbs={[{ label: 'Modal usaha' }]} title="Modal usaha">
      <p className="-mt-2 text-sm text-default-secondary">
        Siapkan berkas untuk mengajukan modal ke bank atau lembaga berizin OJK. Tokolio tidak meminjamkan uang dan tidak
        menilai kelayakan.
      </p>
      <DocsCard months={f.recordedMonths} />
      <Calculator profit={f.lastMonthProfit} lastMonth={f.lastMonth} />
      <ConsentCard />
      <p className="text-sm text-default-secondary">
        Halaman ini hanya untuk pemilik. Tidak ada tawaran pinjaman di kasir, di dasbor kasir, atau di notifikasi.
      </p>
    </Page>
  )
}

function DocsCard({ months }: { months: number }) {
  const [ticks, setTicks] = useState<boolean[]>(() => DOCS.map(() => false))
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DOCS_KEY) ?? '[]') as unknown
      if (Array.isArray(saved)) setTicks(DOCS.map((_, i) => saved[i] === true))
    } catch {
      // A broken saved value starts the list unticked.
    }
  }, [])
  const flip = (i: number, on: boolean) =>
    setTicks((t) => {
      const next = t.map((v, k) => (k === i ? on : v))
      localStorage.setItem(DOCS_KEY, JSON.stringify(next))
      return next
    })
  const pdf = useDownload({
    href: '/kesehatan-usaha/pdf?months=12',
    filename: 'rapor-usaha.pdf',
    what: 'Rapor usaha',
    done: 'Rapor usaha sudah diunduh',
  })
  return (
    <Card variant="outlined">
      <section aria-label="Berkas pengajuan" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold text-default-primary">Berkas pengajuan</h2>
        <p className="text-sm text-default-secondary">Centang yang sudah ada. Tokolio tidak menyimpan KTP atau dokumen identitas.</p>
        <ul className="flex flex-col gap-2">
          {DOCS.map((d, i) => (
            <li key={d}>
              <CheckBox label={d} checked={ticks[i]} onChange={(e) => flip(i, e.target.checked)} />
            </li>
          ))}
        </ul>
        <p className="text-sm text-default-secondary">
          Belum punya NIB? Membuatnya gratis di{' '}
          <a href="https://oss.go.id" target="_blank" rel="noopener noreferrer" className="font-semibold text-default-brand underline">
            oss.go.id
          </a>
          .
        </p>
        <div className="rounded-xl bg-default-secondary p-3">
          <p className="font-semibold text-default-primary">
            {months > 0 ? `Rapor usaha: data ${months} bulan tersedia` : 'Rapor usaha: belum ada bulan penuh yang tercatat'}
          </p>
          <p className="text-sm text-default-secondary">
            Bank biasanya meminta 6 sampai 12 bulan. Rapor tetap bisa diunduh, dan lamanya data tertulis di dalamnya.
          </p>
        </div>
        <ActionRow>
          <Button width="auto" isLoading={pdf.busy} onClick={() => void pdf.start()}>
            Unduh Rapor usaha (PDF)
          </Button>
        </ActionRow>
      </section>
    </Card>
  )
}

const TERM_OPTIONS = TERMS.map((m) => ({ value: m, label: `${m} bulan` }))
const KIND_OPTIONS = [
  { value: 'konvensional', label: 'Konvensional' },
  { value: 'syariah', label: 'Syariah' },
] as const
const RATE_KINDS = [
  { value: 'flat', label: 'Flat' },
  { value: 'efektif', label: 'Efektif (menurun)' },
] as const
const AKADS: { value: Akad; name: string; desc: string }[] = [
  { value: 'murabahah', name: 'Murabahah', desc: 'Lembaga membeli barang, lalu menjualnya ke toko dengan harga yang disepakati.' },
  { value: 'ijarah', name: 'Ijarah multijasa', desc: 'Lembaga memberi jasa, toko membayar upah (ujrah) yang disepakati.' },
]

const thousands = (n: number) => (n > 0 ? n.toLocaleString('id-ID') : '')

function Calculator({ profit, lastMonth }: { profit: number; lastMonth: string }) {
  const [kind, setKind] = useState<'konvensional' | 'syariah'>('konvensional')
  const [amountText, setAmountText] = useState('10.000.000')
  const [months, setMonths] = useState<number>(12)
  const [rateText, setRateText] = useState('')
  const [rateKind, setRateKind] = useState<RateKind>('flat')
  const [akad, setAkad] = useState<Akad>('murabahah')
  const [marginText, setMarginText] = useState('')
  const amount = parseRupiah(amountText)
  const rate = parseRate(rateText)
  const margin = marginText.trim() === '' ? null : parseRupiah(marginText)
  const est =
    kind === 'syariah'
      ? estimate({ kind, amount, months, margin })
      : estimate({ kind, amount, months, rate, rateKind })
  const marginWord = akad === 'murabahah' ? 'Margin' : 'Ujrah'
  const share = est && profit > 0 ? Math.round((est.base * 100) / profit) : null
  const monthName = new Date(`${lastMonth}-01T00:00:00Z`).toLocaleDateString('id-ID', { month: 'long', timeZone: 'UTC' })

  return (
    <Card variant="outlined">
      <section aria-label="Hitung cicilan" className="flex flex-col gap-4">
        <h2 className="text-lg font-bold text-default-primary">Hitung cicilan</h2>
        <Choice label="Jenis pembiayaan" options={KIND_OPTIONS} value={kind} onChange={setKind} />
        {kind === 'syariah' && (
          <div role="radiogroup" aria-label="Akad" className="flex flex-col gap-2">
            <span className="text-sm text-default-secondary">Akad</span>
            {AKADS.map((a) => (
              <label key={a.value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-default-primary p-3">
                <input
                  type="radio"
                  name="akad"
                  className="mt-1 size-5"
                  checked={akad === a.value}
                  onChange={() => setAkad(a.value)}
                />
                <span className="flex flex-col">
                  <span className="font-semibold text-default-primary">{a.name}</span>
                  <span className="text-sm text-default-secondary">{a.desc}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        <TextField
          label={kind === 'syariah' && akad === 'murabahah' ? 'Harga barang yang dibeli lembaga' : 'Jumlah yang diajukan'}
          inputMode="numeric"
          value={amountText}
          onChange={(e) => setAmountText(thousands(parseRupiah(e.target.value)))}
        />
        <Choice label="Lama" options={TERM_OPTIONS} value={months} onChange={setMonths} />
        {kind === 'konvensional' ? (
          <>
            <TextField
              label="Bunga setahun dari lembaga (%)"
              inputMode="decimal"
              placeholder="Contoh: 6 atau 6,5"
              value={rateText}
              onChange={(e) => setRateText(e.target.value)}
              error={rate === 'bad' ? 'Isi bunga dengan angka antara 0 dan 50, misalnya 6 atau 6,5.' : undefined}
            />
            <Choice label="Cara hitung bunga di brosur" options={RATE_KINDS} value={rateKind} onChange={setRateKind} />
            <p className="text-sm text-default-secondary">
              {rateKind === 'efektif'
                ? 'Efektif berarti bunga dihitung dari sisa pinjaman, jadi bunganya mengecil tiap bulan.'
                : est?.effective
                  ? `Flat berarti bunga dihitung dari jumlah awal, bukan dari sisa pinjaman. Bunga flat ${rateText.trim()}% setahun setara sekitar ${est.effective}% setahun bila dihitung dari sisa.`
                  : 'Flat berarti bunga dihitung dari jumlah awal. Efektif berarti dihitung dari sisa pinjaman. Angka flat terlihat lebih kecil untuk biaya yang sama.'}
            </p>
          </>
        ) : (
          <TextField
            label={`${marginWord} dari lembaga (rupiah)`}
            inputMode="numeric"
            placeholder="Dari penawaran lembaga"
            value={marginText}
            onChange={(e) => setMarginText(thousands(parseRupiah(e.target.value)))}
          />
        )}
        {amount < MIN_AMOUNT && <ErrorText tone="warning">Isi jumlah paling sedikit Rp100.000.</ErrorText>}
        {est ? (
          <div className="flex flex-col gap-2 rounded-xl bg-default-secondary p-3">
            <Line label={kind === 'syariah' ? 'Total harga yang dibayar' : 'Total yang dibayar'} value={rupiah(est.total)} />
            <Line label={kind === 'syariah' ? marginWord : 'Biaya pinjaman (bunga)'} value={rupiah(est.cost)} />
            <Line label="Cicilan per bulan" value={rupiah(est.base)} strong />
            {months > 1 && est.last !== est.base && (
              <p className="text-sm text-default-secondary">
                {months - 1} kali {rupiah(est.base)}, cicilan terakhir {rupiah(est.last)}.
              </p>
            )}
            <p className="text-sm text-default-primary">
              {share !== null
                ? `Cicilan ${shareWords(share)} laba ${monthName} (${share}% dari ${rupiah(profit)}).`
                : profit < 0
                  ? `Bulan ${monthName} toko rugi ${rupiah(-profit)}, jadi cicilan harus dibayar dari luar laba toko. Pikirkan baik-baik sebelum meminjam.`
                  : `Laba ${monthName} belum ada, jadi cicilan belum bisa dibandingkan dengan laba.`}
            </p>
          </div>
        ) : (
          amount >= MIN_AMOUNT && (
            <p className="text-sm text-default-secondary">
              {kind === 'syariah'
                ? 'Isi margin atau ujrah dari penawaran lembaga untuk melihat total.'
                : 'Isi bunga dari brosur lembaga untuk melihat total.'}
            </p>
          )
        )}
        <p className="text-sm text-default-secondary">
          Angka ini hitungan sendiri, bukan tawaran. Tanyakan biaya admin, asuransi dan denda ke lembaganya.
        </p>
      </section>
    </Card>
  )
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-default-secondary">{label}</span>
      <span className={`text-right tabular-nums text-default-primary ${strong ? 'text-lg font-bold' : 'font-semibold'}`}>{value}</span>
    </div>
  )
}

function ConsentCard() {
  const [demo, setDemo] = useState(false)
  return (
    <Card variant="outlined">
      <section aria-label="Izin berbagi data" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold text-default-primary">Izin berbagi data</h2>
        <p className="text-sm text-default-secondary">
          Belum ada lembaga mitra, jadi belum ada data yang bisa dibagikan. Saat ada, pemilik yang memilih: data apa, untuk
          siapa, berapa lama. Bisa dicabut kapan saja.
        </p>
        <p className="text-sm text-default-primary">Tokolio hanya bekerja sama dengan lembaga berizin OJK yang setuju pada aturan ini:</p>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-default-primary">
          {RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="text-sm text-default-secondary">
          Izin lembaga bisa dicek sendiri di{' '}
          <a href="https://ojk.go.id" target="_blank" rel="noopener noreferrer" className="font-semibold text-default-brand underline">
            ojk.go.id
          </a>
          .
        </p>
        <ActionRow>
          <Button type="outline" color="light" width="auto" aria-expanded={demo} onClick={() => setDemo((d) => !d)}>
            {demo ? 'Sembunyikan contoh tampilan' : 'Lihat contoh tampilan izin'}
          </Button>
        </ActionRow>
        {demo && (
          <div className="flex flex-col gap-1 rounded-xl border border-dashed border-default-primary p-3 text-sm">
            <p className="font-semibold text-default-primary">Contoh tampilan, bukan lembaga sungguhan. Tidak ada data yang dikirim.</p>
            <p className="text-default-primary">[Nama lembaga], izin OJK [nomor izin], [konvensional atau syariah]</p>
            <p className="text-default-secondary">Data: ringkasan penjualan, laba dan stok per bulan. Bukan data pelanggan.</p>
            <p className="text-default-secondary">Tujuan: menilai pengajuan modal. Berlaku 90 hari.</p>
            <p className="text-default-secondary">Di sini nanti ada tombol izin. Tombol itu baru muncul saat ada lembaga mitra sungguhan.</p>
          </div>
        )}
      </section>
    </Card>
  )
}
