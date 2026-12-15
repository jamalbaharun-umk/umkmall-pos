import { Alert, Button, CheckBox, Skeleton, Switch, TextField } from '@lapak/ui/primitives'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Page, Panel } from '@/components/page'
import { useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { phoneText } from '../k/-wa'
import { loadCatalogSettings, saveCatalogSettings, type CatalogSettings } from './-katalog-api'
import { catalogUrl, qrSvg, shareText, shownUrl } from './-katalog'

// G2b "Katalog online" (plan 2026-12-15-006, design 88b): the owner opens a public page of the store's "Siap tampil"
// products; buyers send orders by WhatsApp and the till accepts them under "Pesanan masuk".
export const Route = createFileRoute('/pengaturan/katalog-online')({
  loader: () => loadCatalogSettings(),
  pendingComponent: Loading,
  component: CatalogSettingsScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Katalog online' }]

function Loading() {
  return (
    <Page title="Katalog online" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex max-w-xl flex-col gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      </Panel>
    </Page>
  )
}

function Label({ title, hint }: { title: string; hint: string }) {
  return (
    <span className="flex flex-col">
      <span className="font-semibold text-default-primary">{title}</span>
      <span className="text-sm text-default-secondary">{hint}</span>
    </span>
  )
}

function CatalogSettingsScreen() {
  const first = Route.useLoaderData()
  const router = useRouter()
  const isOwner = useIsOwner()
  const [s, setS] = useState<CatalogSettings | null>(first.ok ? first.data : null)
  const [phone, setPhone] = useState(s?.waPhone ? phoneText(s.waPhone) : '')
  const [phoneError, setPhoneError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])

  if (!isOwner)
    return (
      <Page title="Katalog online" crumbs={crumbs}>
        <Alert variant="info">Hanya pemilik yang mengubah Katalog online.</Alert>
      </Page>
    )
  if (!s)
    return (
      <Page title="Katalog online" crumbs={crumbs}>
        <Alert variant="danger">
          {(!first.ok && first.error) || 'Pengaturan Katalog online belum bisa dimuat. Muat ulang halaman ini.'}
        </Alert>
      </Page>
    )

  const save = async (patch: Partial<CatalogSettings>, toast: string) => {
    setBusy(true)
    setPhoneError(undefined)
    const r = await saveCatalogSettings({
      data: {
        enabled: patch.enabled ?? s.enabled,
        waPhone: phone.trim() || null,
        delivery: patch.delivery ?? s.delivery,
        showOutOfStock: patch.showOutOfStock ?? s.showOutOfStock,
      },
    }).catch(() => ({ ok: false as const, error: '', status: 0, errors: undefined }))
    setBusy(false)
    if (!r.ok) {
      if (r.errors?.waPhone) return setPhoneError(r.errors.waPhone)
      showError(
        { status: r.status, error: r.error || 'Pilihan kembali ke keadaan semula.' },
        { action: 'menyimpan Katalog online', title: 'Pengaturan belum tersimpan', fallback: 'Pilihan kembali ke keadaan semula.' },
      )
      return
    }
    setS(r.data)
    if (r.data.waPhone) setPhone(phoneText(r.data.waPhone))
    notifySuccess(toast)
    void router.invalidate()
  }

  const url = s.slug && origin ? catalogUrl(origin, s.slug) : null
  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      notifySuccess('Alamat katalog disalin')
    } catch {
      showError({ status: 0, error: 'Alamat belum bisa disalin.' }, { action: 'menyalin alamat', fallback: 'Salin alamatnya dari layar.' })
    }
  }
  const downloadQr = () => {
    if (!url || !s.slug) return
    const blob = new Blob([qrSvg(url)], { type: 'image/svg+xml' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `katalog-${s.slug}.svg`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <Page title="Katalog online" crumbs={crumbs}>
      <Panel className="flex flex-col gap-5 p-4 md:p-6">
        <p className="max-w-xl text-default-primary">
          Pembeli melihat barang Anda dan memesan lewat WhatsApp. Hanya pemilik yang mengubahnya.
        </p>
        <div className="flex max-w-xl flex-col gap-4">
          <Switch
            label={<Label title="Buka katalog" hint={s.enabled ? 'Katalog terbuka untuk pembeli' : 'Katalog tertutup'} />}
            checked={s.enabled}
            loading={busy}
            disabled={busy}
            onCheckedChange={(v) => void save({ enabled: v }, v ? 'Katalog dibuka' : 'Katalog ditutup')}
          />
          <p className="text-sm text-default-secondary">
            Yang tampil: produk bertanda Siap tampil di Etalase (sekarang {s.readyProducts} produk), dengan nama, foto, harga
            jual dan tanda Habis. Tidak pernah tampil: harga beli, jumlah stok, pelanggan, omzet.
          </p>
          <Alert variant="info">
            Yang menjadi publik saat katalog dibuka: nama toko, alamat toko dan nomor WhatsApp di bawah. Siapa pun yang punya alamat
            katalog bisa melihatnya.
          </Alert>
          {s.readyProducts === 0 && (
            <Alert variant="warning">Belum ada produk Siap tampil. Tandai produk di Produk, Tampilkan di Etalase.</Alert>
          )}
          <TextField
            label="Nomor WhatsApp toko untuk pesanan"
            type="tel"
            inputMode="tel"
            value={phone}
            error={phoneError}
            onChange={(e) => {
              setPhone(e.target.value.slice(0, 30))
              setPhoneError(undefined)
            }}
          />
          <Switch
            label={<Label title="Bisa diantar" hint="Pembeli boleh memilih Diantar. Ongkos dikabari di WhatsApp." />}
            checked={s.delivery}
            disabled={busy}
            onCheckedChange={(v) => void save({ delivery: v }, v ? 'Pesanan diantar dibuka' : 'Pesanan diantar ditutup')}
          />
          <CheckBox
            label="Tampilkan tanda Habis"
            checked={s.showOutOfStock}
            disabled={busy}
            onChange={(e) =>
              void save({ showOutOfStock: e.target.checked }, e.target.checked ? 'Tanda Habis ditampilkan' : 'Barang habis disembunyikan')
            }
          />
          <p className="-mt-2 text-sm text-default-secondary">Bila tidak dicentang, barang yang habis tidak tampil di katalog.</p>
          <ActionRow align="start">
            <Button type="primary" color="primary" width="auto" isLoading={busy} onClick={() => void save({}, 'Pengaturan katalog disimpan')}>
              Simpan nomor
            </Button>
          </ActionRow>
        </div>

        {url && (
          <section className="flex max-w-xl flex-col gap-3" aria-labelledby="alamat-katalog">
            <h2 id="alamat-katalog" className="text-lg font-semibold text-default-primary">
              Alamat katalog
            </h2>
            <p className="break-all rounded-[12px] bg-weak-brand p-3 font-medium text-default-primary">{shownUrl(url)}</p>
            <ActionRow align="start">
              <Button type="outline" color="primary" width="auto" onClick={downloadQr}>
                Unduh kode QR untuk ditempel
              </Button>
              <Button type="outline" color="primary" width="auto" onClick={() => void copy()}>
                Salin alamat
              </Button>
              <Button
                type="primary"
                color="primary"
                width="auto"
                onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(shareText(url))}`, '_blank', 'noopener')}
              >
                Bagikan ke WhatsApp
              </Button>
            </ActionRow>
          </section>
        )}
        <p className="max-w-xl text-sm text-default-secondary">
          Pesanan masuk ke Kasir sebagai Belum dicek, dan Dasbor menampilkan tandanya. Stok dan harga baru dipakai saat Bayar
          ditekan. Kasbon hanya untuk pelanggan yang sudah ada di daftar Pelanggan.
        </p>
      </Panel>
    </Page>
  )
}
