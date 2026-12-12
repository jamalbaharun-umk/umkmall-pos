import { createFileRoute, Link } from '@tanstack/react-router'
import { Alert, Badge, Button, Dialog } from '@lapak/ui'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { gatewayLabel } from '../kasir/-online'
import { listResource, type PaymentKind, type PaymentMethod } from '../pelanggan/-api'
import { LoadError, Pending, ResourcePage } from '../pelanggan/-ui'
import { loadSettings } from '../pengaturan/-api'
import { PaymentMethodsSummary } from '../ringkasan/-panels'

// Lakasir PaymentMethodResource. Exactly one kind per method; "Kasbon" (credit) sales create a receivable.
const KINDS: { value: PaymentKind; label: string }[] = [
  { value: 'cash', label: 'Tunai' },
  { value: 'debit', label: 'Debit' },
  { value: 'credit', label: 'Kasbon (kredit)' },
  // a3-08: named by what the customer scans, so the store's printed QRIS and the gateway's are not confused.
  { value: 'wallet', label: 'QRIS toko (statis)' },
  // UMK-1991: paid through the payment gateway; the customer gets a QR or a VA number and the till waits for the payment.
  { value: 'online', label: 'QRIS dinamis / nomor bayar (Pembayaran Online)' },
]
const GATEWAY_METHODS = [
  { value: 'singapay_qris', label: gatewayLabel('singapay_qris') },
  { value: 'singapay_va', label: gatewayLabel('singapay_va') },
  { value: 'fake_qris', label: gatewayLabel('fake_qris') },
  { value: 'fake_va', label: gatewayLabel('fake_va') },
  // UMK-2043: the customer pays on the gateway's own page, by link or by scanning the link's QR.
  { value: 'fake_checkout', label: gatewayLabel('fake_checkout') },
]
const kindLabel = (m: PaymentMethod) =>
  m.kind === 'online' ? gatewayLabel(m.gatewayMethod) : (KINDS.find((x) => x.value === m.kind)?.label ?? m.kind)

export const Route = createFileRoute('/metode-pembayaran/')({
  loader: async () => {
    const [rows, settings] = await Promise.all([
      listResource({ data: { resource: 'payment-methods' } }) as unknown as Promise<PaymentMethod[]>,
      // Not every role may read the profile: unknown then, and no "Belum ada gambar QR" note is shown.
      loadSettings().catch(() => null),
    ])
    return { rows, qrisConfigured: settings?.profile?.qrisConfigured ?? true }
  },
  pendingComponent: Pending,
  errorComponent: LoadError,
  component: MethodsPage,
})

function MethodsPage() {
  // F3-02: a new store-QRIS method needs the store's QRIS picture before the till can show it.
  const [askQris, setAskQris] = useState(false)
  const { rows, qrisConfigured } = Route.useLoaderData()
  return (
    <>
    <ResourcePage<PaymentMethod>
      onCreated={(v) => v.kind === 'wallet' && setAskQris(true)}
      title="Metode pembayaran"
      summary={<PaymentMethodsSummary />}
      crumbs={[{ label: 'Metode pembayaran' }, { label: 'Daftar' }]}
      singular="metode pembayaran"
      resource="payment-methods"
      rows={rows}
      emptyHint="Tunai selalu tersedia. Tambahkan debit, QRIS toko, kasbon atau pembayaran online."
      toolbar={
        <Alert variant="info" size="small">
          Metode online (QRIS dinamis, nomor bayar) ditambahkan sendiri saat dinyalakan di Pembayaran Online. Yang
          bernama "uji coba" hanya untuk pengembangan: tidak ada uang sungguhan yang masuk, dan tidak tersedia di toko
          yang sudah berjalan.
        </Alert>
      }
      // Tunai is the store's fixed cash method.
      canManage={(m) => m.name !== 'Tunai'}
      columns={[
        { label: 'Nama', cell: (m) => m.name },
        {
          label: 'Jenis',
          cell: (m) => (
            <span className="flex flex-wrap items-center gap-2">
              <Badge color={m.kind === 'credit' ? 'warning' : 'primary'}>{kindLabel(m)}</Badge>
              {m.kind === 'wallet' && !qrisConfigured && (
                <span className="text-sm text-default-secondary">
                  Belum ada gambar QR.{' '}
                  <Link to="/pengaturan" search={{ tab: 'pembayaran' }} className="inline-flex min-h-11 items-center font-semibold underline">
                    Unggah
                  </Link>
                </span>
              )}
            </span>
          ),
        },
      ]}
      fields={[
        { name: 'name', label: 'Nama', placeholder: 'Contoh: QRIS BCA', max: 60 },
        {
          name: 'kind',
          label: 'Jenis',
          options: KINDS,
          hint: 'Setelah disimpan, unggah gambar QR toko. Metode ini baru muncul di kasir setelah gambarnya ada.',
          hintWhen: (v) => v.kind === 'wallet',
        },
        {
          name: 'gatewayMethod',
          label: 'Metode layanan pembayaran',
          options: GATEWAY_METHODS,
          showWhen: (v) => v.kind === 'online',
        },
      ]}
    />
    <Dialog open={askQris} onOpenChange={(o) => !o && setAskQris(false)} title="Unggah QRIS toko?" size="small" centered>
      <div className="flex flex-col gap-4 px-6 pb-6">
        <p className="text-sm text-default-secondary">
          Kasir menampilkan gambar QRIS toko saat pelanggan memilih metode ini. Foto atau unggah QRIS yang dicetak dari
          bank atau e-wallet Anda.
        </p>
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={() => setAskQris(false)}>
            Nanti
          </Button>
          <Button width="auto" asChild>
            <Link to="/pengaturan" search={{ tab: 'pembayaran' }}>
              Unggah QRIS
            </Link>
          </Button>
        </ActionRow>
      </div>
    </Dialog>
    </>
  )
}
