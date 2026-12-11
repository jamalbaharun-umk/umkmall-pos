import { Alert, Badge, Button, CheckBox, Dialog, SegmentedControl, SelectionCard, Skeleton, Switch, TextField } from '@lapak/ui/primitives'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { useConfirm } from '@/components/confirm'
import { Empty, Page, Panel } from '@/components/page'
import { notifySuccess } from '@/lib/feedback'
import {
  appInfo,
  discover,
  inApp,
  printErrorText,
  printSlip,
  removePrinter,
  savePrinter,
  type FoundPrinter,
  type NativePrinter,
  type PrinterKind,
} from '@/lib/native-printer'
import { showPrintProblems } from '../kasir/-native-print'
import { testSlip } from '../kasir/-slips'
import { emptyPrinter, isNewer, KIND_LABEL, printerErrors, statusText, usedFor, type PrinterForm } from './-printer'
import { loadAppDownload, loadStations, markPrinterReady } from './-restaurant-api'

// UMK-2385 design 78: Pengaturan > Printer. Printers belong to the device: inside the Android app this page lists the
// app's printers, adds one (Sunmi's own, Bluetooth, USB or LAN), sets what it prints and makes a test print. In any
// other browser it offers the app and explains that receipts print through the browser's dialog. Open to every
// signed-in person, since the cashier at the device is the one who reconnects its printer.
export const Route = createFileRoute('/pengaturan/printer')({
  loader: async () => {
    const [download, stations] = await Promise.all([loadAppDownload(), loadStations()])
    return { download, stations: stations.ok ? stations.data.stations.map((s) => ({ id: s.id, name: s.name })) : [] }
  },
  pendingComponent: Loading,
  component: PrinterScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Printer' }]
type Station = { id: string; name: string }

function Loading() {
  return (
    <Page title="Printer" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex max-w-2xl flex-col gap-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </Panel>
    </Page>
  )
}

function PrinterScreen() {
  const { download, stations } = Route.useLoaderData()
  // The bridge exists only in the app's WebView, so the server render shows the loading state until the page runs.
  const [app, setApp] = useState<{ version: string; printers: NativePrinter[] } | null | 'unknown'>('unknown')
  useEffect(() => setApp(inApp() ? appInfo() : null), [])
  const refresh = () => setApp(appInfo())

  if (app === 'unknown') return <Loading />
  return (
    <Page title="Printer" crumbs={crumbs}>
      {app === null ? (
        <BrowserView download={download} />
      ) : (
        <AppView app={app} stations={stations} download={download} onChange={refresh} />
      )}
    </Page>
  )
}

function BrowserView({ download }: { download: { url: string | null; version: string | null } }) {
  return (
    <>
      <Panel className="flex max-w-2xl flex-col gap-3 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-default-primary">Aplikasi POS untuk Android</h2>
        <p className="text-default-secondary">
          Cetak langsung ke printer tanpa jendela cetak. Untuk Sunmi V2, V3, T-series, dan tablet Android dengan printer
          Bluetooth, USB, atau jaringan.
        </p>
        {download.version && <p>Versi {download.version}</p>}
        {download.url ? (
          <ActionRow>
            <Button width="auto" asChild>
              <a href={download.url}>Unduh aplikasi</a>
            </Button>
          </ActionRow>
        ) : (
          <Alert variant="info">Aplikasi belum bisa diunduh. Untuk sementara, cetak lewat jendela cetak browser.</Alert>
        )}
      </Panel>
      <Panel className="flex max-w-2xl flex-col gap-3 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-default-primary">Pasang di perangkat kasir</h2>
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          <li>Buka file yang diunduh.</li>
          <li>
            Izinkan pemasangan dari sumber ini. Android menampilkan peringatan; ini biasa untuk aplikasi di luar Play
            Store.
          </li>
          <li>Ketuk Pasang, lalu Buka, dan masuk seperti biasa.</li>
        </ol>
      </Panel>
      <Panel className="flex max-w-2xl flex-col gap-2 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-default-primary">Tanpa aplikasi</h2>
        <p className="text-default-secondary">
          Struk tetap bisa dicetak lewat jendela cetak browser. Ukuran kertas (58 atau 80 mm) diatur di{' '}
          <Link to="/pengaturan" className="inline-flex min-h-11 items-center font-semibold text-default-brand underline">
            Profil toko
          </Link>
          .
        </p>
      </Panel>
    </>
  )
}

function AppView({
  app,
  stations,
  download,
  onChange,
}: {
  app: { version: string; printers: NativePrinter[] }
  stations: Station[]
  download: { url: string | null; version: string | null }
  onChange: () => void
}) {
  const [editing, setEditing] = useState<{ id?: string; form: PrinterForm } | null>(null)
  const [testing, setTesting] = useState<string | null>(null)
  const confirm = useConfirm()

  const test = async (p: NativePrinter) => {
    setTesting(p.id)
    const res = await printSlip({ printerId: p.id, lines: testSlip('', p.name, p.paper), drawer: p.receipt && p.drawer })
    setTesting(null)
    onChange()
    if (!res.ok) return showPrintProblems('Printer belum menjawab', [printErrorText(p.name, res.error)], () => void test(p))
    notifySuccess(p.receipt && p.drawer ? 'Cetak uji berhasil. Laci kas juga terbuka.' : 'Cetak uji berhasil')
    void markPrinterReady()
  }

  const remove = (p: NativePrinter) =>
    confirm.ask(
      `Hapus ${p.name}?`,
      async () => {
        removePrinter(p.id)
        onChange()
        notifySuccess('Printer dihapus')
      },
      { body: 'Printer ini tidak dipakai lagi di perangkat ini. Anda bisa menambahkannya lagi kapan saja.', action: 'menghapus printer' },
    )

  return (
    <>
      {isNewer(download.version, app.version) && download.url && (
        <Panel className="flex max-w-2xl flex-col gap-3 p-4 md:p-6">
          <h2 className="text-lg font-semibold text-default-primary">Versi baru tersedia: {download.version}</h2>
          <p className="text-default-secondary">
            Aplikasi ini versi {app.version}. Pembaruan butuh sekitar satu menit; penjualan yang belum terkirim tetap aman.
          </p>
          <ActionRow>
            <Button width="auto" asChild>
              <a href={download.url}>Perbarui sekarang</a>
            </Button>
          </ActionRow>
        </Panel>
      )}
      <Panel className="flex max-w-2xl flex-col gap-3 p-4 md:p-6">
        <h2 className="text-lg font-semibold text-default-primary">Printer di perangkat ini</h2>
        {app.printers.length === 0 ? (
          <Empty kind="receipt" title="Belum ada printer">
            Tambahkan printer bawaan Sunmi, Bluetooth, USB, atau jaringan. Struk dan tiket dapur lalu tercetak sendiri setelah
            bayar.
          </Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-default-primary" aria-label="Daftar printer">
            {app.printers.map((p) => {
              const st = statusText(p)
              return (
                <li key={p.id} className="flex flex-col gap-2 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-default-primary">{p.name}</span>
                    <Badge color={st.color}>{st.label}</Badge>
                  </div>
                  <p className="text-sm text-default-secondary">
                    {KIND_LABEL[p.kind]}, {p.paper} mm. {usedFor(p, stations)}
                  </p>
                  <ActionRow>
                    <Button width="auto" type="outline" color="light" onClick={() => remove(p)}>
                      Hapus
                    </Button>
                    <Button
                      width="auto"
                      type="outline"
                      color="light"
                      onClick={() =>
                        setEditing({
                          id: p.id,
                          form: { name: p.name, kind: p.kind, address: p.address, paper: p.paper, receipt: p.receipt, drawer: p.drawer, stations: p.stations },
                        })
                      }
                    >
                      Ubah
                    </Button>
                    <Button width="auto" type="outline" color="primary" isLoading={testing === p.id} onClick={() => void test(p)}>
                      Cetak uji
                    </Button>
                  </ActionRow>
                </li>
              )
            })}
          </ul>
        )}
        <ActionRow>
          <Button width="auto" onClick={() => setEditing({ form: emptyPrinter() })}>
            Tambah printer
          </Button>
        </ActionRow>
      </Panel>
      <p className="max-w-2xl text-sm text-default-secondary">
        Laci kas hanya terbuka saat bayar tunai dan saat cetak uji, supaya tidak ada uang keluar tanpa catatan.
      </p>
      {confirm.dialog}
      <PrinterEditor
        editing={editing}
        stations={stations}
        onClose={() => setEditing(null)}
        onSaved={(p, isNew) => {
          setEditing(null)
          onChange()
          notifySuccess(isNew ? 'Printer ditambahkan. Coba Cetak uji.' : 'Printer disimpan')
          if (isNew) void test(p)
        }}
      />
    </>
  )
}

const KIND_ORDER: PrinterKind[] = ['sunmi', 'bluetooth', 'usb', 'lan']

function PrinterEditor({
  editing,
  stations,
  onClose,
  onSaved,
}: {
  editing: { id?: string; form: PrinterForm } | null
  stations: Station[]
  onClose: () => void
  onSaved: (p: NativePrinter, isNew: boolean) => void
}) {
  const [form, setForm] = useState<PrinterForm>(emptyPrinter())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [found, setFound] = useState<FoundPrinter[]>([])
  const [searched, setSearched] = useState<PrinterKind | null>(null)
  const [askPermission, setAskPermission] = useState(false)
  useEffect(() => {
    if (!editing) return
    setForm(editing.form)
    setErrors({})
    setFound([])
    setSearched(null)
    setAskPermission(false)
  }, [editing])

  const search = (kind: PrinterKind) => {
    setForm((f) => ({ ...f, kind, address: kind === f.kind ? f.address : '' }))
    setSearched(kind)
    if (kind === 'lan') return setFound([])
    const r = discover(kind)
    setFound(r.found)
    setAskPermission(r.needsPermission)
    if (r.found.length === 1) pick(r.found[0])
  }
  const pick = (p: FoundPrinter) =>
    setForm((f) => ({ ...f, kind: p.kind, address: p.address, name: f.name || (p.kind === 'sunmi' ? 'Printer Kasir' : p.name) }))

  const save = () => {
    const e = printerErrors(form)
    setErrors(e)
    if (Object.keys(e).length || !form.kind) return
    const saved = savePrinter({
      id: editing?.id,
      name: form.name.trim(),
      kind: form.kind,
      address: form.address.trim(),
      paper: form.paper,
      receipt: form.receipt,
      drawer: form.receipt && form.drawer,
      stations: form.stations,
    })
    if (!saved)
      return showPrintProblems('Printer belum bisa disimpan', ['Aplikasi tidak menyimpan printer ini.'], save)
    onSaved(saved, !editing?.id)
  }

  return (
    <Dialog
      open={editing !== null}
      onOpenChange={(o) => !o && onClose()}
      centered
      size="medium"
      title={editing?.id ? `Ubah ${editing.form.name}` : 'Printer baru'}
    >
      <form
        noValidate
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        {!editing?.id && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold text-default-primary">Cari printer</legend>
            <SelectionCard
              label="Jenis printer"
              columns={2}
              options={KIND_ORDER.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
              value={form.kind ? [form.kind] : []}
              onValueChange={(v) => {
                const k = v.slice(-1)[0] as PrinterKind | undefined
                if (k) search(k)
              }}
            />
            {errors.kind && (
              <p role="alert" className="text-sm font-semibold text-default-error">
                {errors.kind}
              </p>
            )}
            {askPermission && (
              <Alert variant="warning">
                Izinkan akses Bluetooth di jendela yang muncul, lalu pilih Bluetooth sekali lagi.
              </Alert>
            )}
            {searched && searched !== 'lan' && !askPermission && found.length === 0 && (
              <Alert variant="info">
                {searched === 'sunmi'
                  ? 'Perangkat ini bukan Sunmi atau printernya belum siap.'
                  : searched === 'bluetooth'
                    ? 'Belum ada printer Bluetooth yang dipasangkan. Pasangkan dulu di Pengaturan Android, lalu cari lagi.'
                    : 'Belum ada printer USB yang tersambung. Colok kabelnya, lalu cari lagi.'}
              </Alert>
            )}
            {found.length > 1 && (
              <SelectionCard
                label="Pilih printernya"
                options={found.map((f) => ({ value: f.address, label: f.name, description: f.address }))}
                value={form.address ? [form.address] : []}
                onValueChange={(v) => {
                  const f = found.find((x) => x.address === v.slice(-1)[0])
                  if (f) pick(f)
                }}
              />
            )}
            {form.kind === 'lan' && (
              <TextField
                label="Alamat IP printer"
                placeholder="Contoh: 192.168.1.50"
                inputMode="decimal"
                value={form.address}
                error={errors.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                required
              />
            )}
          </fieldset>
        )}
        <TextField
          label="Nama printer"
          placeholder="Contoh: Printer Kasir"
          maxLength={40}
          value={form.name}
          error={errors.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          required
        />
        <div className="flex flex-col gap-2">
          <span className="font-semibold text-default-primary" id="ukuran-kertas">
            Ukuran kertas
          </span>
          <SegmentedControl
            aria-labelledby="ukuran-kertas"
            options={[
              { value: '58', label: '58 mm' },
              { value: '80', label: '80 mm' },
            ]}
            value={String(form.paper)}
            onChange={(v) => setForm((f) => ({ ...f, paper: v === '80' ? 80 : 58 }))}
          />
        </div>
        <Switch
          label={
            <span className="flex flex-col">
              <span className="font-semibold text-default-primary">Cetak struk</span>
              <span className="text-sm text-default-secondary">Setelah bayar</span>
            </span>
          }
          checked={form.receipt}
          onCheckedChange={(v) => setForm((f) => ({ ...f, receipt: v }))}
        />
        {form.receipt && (
          <Switch
            label={
              <span className="flex flex-col">
                <span className="font-semibold text-default-primary">Buka laci kas</span>
                <span className="text-sm text-default-secondary">Saat bayar tunai</span>
              </span>
            }
            checked={form.drawer}
            onCheckedChange={(v) => setForm((f) => ({ ...f, drawer: v }))}
          />
        )}
        {stations.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-semibold text-default-primary">Cetak tiket dapur</legend>
            {stations.map((s) => (
              <CheckBox
                key={s.id}
                label={`Station ${s.name}`}
                checked={form.stations.includes(s.id)}
                onChange={(e) =>
                  setForm((f) => ({ ...f, stations: e.target.checked ? [...f.stations, s.id] : f.stations.filter((x) => x !== s.id) }))
                }
              />
            ))}
            <p className="text-sm text-default-secondary">Station tanpa printer sendiri mencetak tiketnya di printer struk.</p>
          </fieldset>
        )}
        {errors.use && (
          <p role="alert" className="text-sm font-semibold text-default-error">
            {errors.use}
          </p>
        )}
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit">
            Simpan
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
