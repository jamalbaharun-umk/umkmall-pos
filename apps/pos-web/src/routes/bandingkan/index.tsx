import { createFileRoute, getRouteApi, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { Button, Card, Select, TextField } from '@lapak/ui'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { act, Empty, LoadError, Page, Pending, useConfirm } from '@/components/pos-page'
import type { Me } from '@/components/shell'
import { notifySuccess } from '@/lib/feedback'
import { joinBenchmark, leaveBenchmark, loadBenchmark, loadPeers, type Peers } from './-api'
import { areaText, type Benchmark, businessLabel, hours, monthText, PROVINCES, type Region, rowView } from './-benchmark'

// G3a "Bandingkan tokoku" (plan 2026-12-15-003, design 85): an opt-in comparison with stores of the same kind
// nearby. Ratios and positions only, never another store's rupiah or name.
export const Route = createFileRoute('/bandingkan/')({
  loader: () => loadBenchmark(),
  component: BenchmarkPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

const root = getRouteApi('__root__')
const PROVINCE_OPTIONS = PROVINCES.map((p) => ({ value: p, label: p }))

function BenchmarkPage() {
  const data = Route.useLoaderData()
  const me = root.useLoaderData() as Me | null
  const owner = me?.actor.kind === 'owner'
  return (
    <Page crumbs={[{ label: 'Bandingkan tokoku' }]} title="Dibanding toko sejenis">
      {data.state === 'off' ? <JoinCard businessType={data.businessType} owner={owner} /> : <Joined data={data} owner={owner} />}
    </Page>
  )
}

const PROMISES = [
  'Hanya rasio dan posisi, tidak pernah omzet dalam rupiah.',
  'Paling sedikit 10 toko lain dalam satu hitungan. Kalau kurang, wilayah naik ke kota, lalu provinsi.',
  'Posisi dibulatkan, jadi satu toko yang ikut atau berhenti sulit ditebak dari angkanya.',
  'Tanpa data pelanggan, tanpa lokasi lebih kecil dari kecamatan.',
  'Tidak dibagikan ke kantor pajak atau minimarket.',
  'Tidak dijual atau diberikan ke brand, distributor atau lembaga pinjaman. Program brand nanti minta izin terpisah.',
  'Bisa berhenti kapan saja di halaman ini.',
]

function JoinCard({ businessType, owner }: { businessType: string | null; owner: boolean }) {
  const router = useRouter()
  const go = useNavigate()
  const [region, setRegion] = useState<Region>({ province: '', city: '', district: '' })
  const [peers, setPeers] = useState<Peers | null>(null)
  const [busy, setBusy] = useState(false)
  const filled = region.province !== '' && region.city.trim().length >= 2 && region.district.trim().length >= 2

  useEffect(() => {
    if (!filled) return setPeers(null)
    let live = true
    const t = setTimeout(() => {
      void loadPeers({ data: region }).then((p) => live && setPeers(p))
    }, 500)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [filled, region])

  if (!businessType)
    return (
      <Card variant="outlined">
        <Empty
          kind="shop"
          title="Isi jenis usaha dulu"
          hint="Perbandingan hanya dengan toko sejenis. Isi jenis usaha di Pengaturan, Profil toko."
          action={
            <Button asChild width="auto">
              <Link to="/pengaturan">Buka Profil toko</Link>
            </Button>
          }
        />
      </Card>
    )

  return (
    <Card variant="outlined">
      <section aria-label="Ikut perbandingan" className="flex flex-col gap-4">
        <h2 className="text-lg font-bold text-default-primary">Ikut perbandingan?</h2>
        <p className="text-sm text-default-secondary">
          Lihat posisi toko ini dibanding {businessLabel(businessType).toLowerCase()} lain di sekitar. Sebagai gantinya, angka toko
          ini ikut dihitung, tanpa nama.
        </p>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-default-primary">
          {PROMISES.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        {owner ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Provinsi"
                options={PROVINCE_OPTIONS}
                value={region.province}
                onValueChange={(v) => setRegion((r) => ({ ...r, province: v }))}
                placeholder="Pilih provinsi"
              />
              <TextField
                label="Kota atau kabupaten"
                placeholder="Contoh: Kota Semarang"
                maxLength={60}
                value={region.city}
                onChange={(e) => setRegion((r) => ({ ...r, city: e.target.value }))}
              />
              <TextField
                label="Kecamatan"
                placeholder="Contoh: Tembalang"
                maxLength={60}
                value={region.district}
                onChange={(e) => setRegion((r) => ({ ...r, district: e.target.value }))}
              />
            </div>
            {filled && peers && (
              <p className="text-sm font-semibold text-default-primary">
                {peers.count !== null
                  ? `Ada ${peers.count} toko sejenis di ${peers.level === 'district' ? 'kecamatan' : peers.level === 'city' ? 'kota' : 'provinsi'} ini yang sudah ikut.`
                  : 'Belum ada 10 toko sejenis di wilayah ini. Anda tetap bisa ikut, hasilnya muncul saat tokonya cukup.'}
              </p>
            )}
            <ActionRow>
              <Button type="outline" color="light" width="auto" onClick={() => void go({ to: '/' })}>
                Nanti saja
              </Button>
              <Button
                width="auto"
                disabled={!filled}
                isLoading={busy}
                onClick={async () => {
                  setBusy(true)
                  const r = await act(() => joinBenchmark({ data: region }), 'Toko ini ikut perbandingan', 'ikut perbandingan')
                  setBusy(false)
                  if (r.ok) void router.invalidate()
                }}
              >
                Bandingkan tokoku
              </Button>
            </ActionRow>
          </>
        ) : (
          <p className="text-sm text-default-secondary">Hanya pemilik toko yang bisa memutuskan ikut perbandingan.</p>
        )}
      </section>
    </Card>
  )
}

function Joined({ data, owner }: { data: Exclude<Benchmark, { state: 'off' }>; owner: boolean }) {
  const router = useRouter()
  const { ask, dialog } = useConfirm()
  const leave = () =>
    ask(
      'Berhenti ikut perbandingan?',
      async () => {
        const r = await leaveBenchmark()
        if (!r.ok) return r
        notifySuccess('Sudah berhenti. Angka toko ini dihapus dari hitungan.')
        void router.invalidate()
      },
      {
        body: 'Angka toko ini tidak dihitung lagi dan dihapus dari hitungan bersama. Hasil perbandingan juga tidak tampil lagi.',
        label: 'Berhenti',
        action: 'berhenti ikut perbandingan',
      },
    )

  return (
    <>
      <p className="-mt-2 text-sm text-default-secondary">{areaText(data, data.state === 'ready' ? data.level : 'district')}</p>
      {data.state === 'waiting' && (
        <Card variant="outlined">
          <Empty
            kind="sync"
            title="Sudah ikut. Hasil pertama muncul besok pagi."
            hint="Angka dihitung ulang setiap malam. Tidak perlu membuka halaman ini setiap hari."
          />
        </Card>
      )}
      {data.state === 'young' && (
        <Card variant="outlined">
          <Empty
            kind="receipt"
            title="Datanya belum cukup"
            hint={`Perbandingan butuh 3 bulan penjualan tercatat. Catat penjualan ${Math.ceil(data.daysLeft / 7)} minggu lagi, lalu hasilnya muncul sendiri.`}
          />
        </Card>
      )}
      {data.state === 'thin' && (
        <Card variant="outlined">
          <Empty
            kind="people"
            title="Belum ada 10 toko sejenis di provinsi ini"
            hint="Hasil muncul sendiri begitu cukup toko sejenis yang ikut. Angka toko ini sudah dihitung setiap malam."
          />
        </Card>
      )}
      {data.state === 'ready' && <Results data={data} />}
      {dialog}
      {owner && (
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={leave}>
            Berhenti ikut
          </Button>
        </ActionRow>
      )}
    </>
  )
}

const LINKS: Partial<Record<string, { to: '/usulan' | '/belanja'; label: string }>> = {
  marginPct: { to: '/usulan', label: 'Lihat usulan harga' },
  stockDays: { to: '/belanja', label: 'Buka daftar belanja' },
}

function Results({ data }: { data: Extract<Benchmark, { state: 'ready' }> }) {
  const others = data.stores - 1
  return (
    <>
      <p className="text-sm text-default-secondary">
        Dibanding {others} toko lain, data sampai {monthText(data.monthTo)}, dihitung ulang tiap malam.
      </p>
      <ul className="flex flex-col gap-3">
        {data.metrics.map((m) => {
          const v = rowView(m)
          const link = LINKS[m.key]
          return (
            <li key={m.key}>
              <Card variant="outlined">
                <section aria-label={v.name} className="flex flex-col gap-2">
                  <h2 className="font-bold text-default-primary">{v.name}</h2>
                  <p className="text-sm text-default-primary">{v.sentence}</p>
                  {v.place !== null && (
                    <div className="flex flex-col gap-1" aria-hidden>
                      <div className="relative h-3 rounded-full border border-default-primary bg-default-secondary">
                        <span
                          className="absolute -top-1 size-5 rounded-full border-[3px] border-default-primary bg-default-brand"
                          style={{ left: `calc(${v.place}% - 10px)` }}
                        />
                      </div>
                      <div className="flex justify-between gap-2 text-xs text-default-secondary">
                        <span>{v.lo}</span>
                        <span>tengah</span>
                        <span className="text-right">{v.hi}</span>
                      </div>
                    </div>
                  )}
                  {v.text && <p className="text-sm text-default-secondary">{v.text}</p>}
                  {link && (
                    <Link to={link.to} className="text-sm font-semibold text-default-brand underline">
                      {link.label}
                    </Link>
                  )}
                </section>
              </Card>
            </li>
          )
        })}
      </ul>
      {data.peak.nearby !== null && (
        <Card variant="outlined">
          <section aria-label="Jam ramai di sekitar" className="flex flex-col gap-2">
            <h2 className="font-bold text-default-primary">Jam ramai di sekitar</h2>
            <p className="text-sm text-default-primary">
              Toko sejenis paling sering ramai pukul {hours(data.peak.nearby)}.
              {data.peak.mine !== null && ` Toko ini paling ramai pukul ${hours(data.peak.mine)}.`}
            </p>
          </section>
        </Card>
      )}
    </>
  )
}
