import {
  Alert,
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextField,
} from '@umkmall/ui/primitives'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
import { useConfirm } from '@/components/confirm'
import { ActionRow } from '@/components/action-row'
import { Empty, Page, PageError, PageLoading, Panel, dateTime } from '@/components/page'
import { GENERIC_ERROR, placeErrors } from '@/lib/refusal'
import { required } from '@/lib/validate'
import { PAIR_BUTTON_LABEL } from '@/lib/pairing'
import { PairDialog } from './-pair-dialog'
import { bindThisDevice, loadDevicesPage, revokeDevice, revokeSession, type Result } from './-api'

export const Route = createFileRoute('/staf/perangkat')({
  loader: () => loadDevicesPage(),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: DevicesPage,
})

/** POS-only (U4, no Lakasir counterpart): bind this browser as a cashier device, revoke devices and live sessions. */
function DevicesPage() {
  const { devices, sessions, thisDeviceId } = Route.useLoaderData()
  const router = useRouter()
  const confirm = useConfirm()
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const [nameError, setNameError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [pairOpen, setPairOpen] = useState(false)
  const thisBound = devices.some((d) => d.id === thisDeviceId && !d.revokedAt)

  async function bind(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(undefined)
    const missing = required(name, 'Nama perangkat wajib diisi')
    setNameError(missing)
    if (missing) return
    setBusy(true)
    const res = await bindThisDevice({ data: name.trim() }).catch((): Result => ({ ok: false, error: GENERIC_ERROR, status: 0 }))
    setBusy(false)
    if (!res.ok) {
      const placed = placeErrors(res, ['name'])
      setNameError(placed.byField.name)
      setError(placed.formError)
      return showError(res, 'menghubungkan perangkat')
    }
    setName('')
    notifySuccess('Perangkat terhubung')
    await router.invalidate()
  }

  const ask = (title: string, body: string, label: string, run: () => Promise<Result>, done: string, failing: string) =>
    confirm.ask(
      title,
      async () => {
        const r = await run()
        if (!r.ok) return r
        notifySuccess(done)
        await router.invalidate()
      },
      { body, label, action: failing },
    )

  return (
    <Page title="Perangkat kasir" crumbs={[{ label: 'Perangkat', to: '/staf/perangkat' }, { label: 'Daftar' }]}>
      <PairDialog open={pairOpen} onClose={() => setPairOpen(false)} />
      {/* UMK-2152: the two ways to get a cashier's phone onto the store, each a card named by what it does. */}
      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="flex flex-col gap-4 p-6">
          <div>
            <h2 className="font-semibold text-default-primary" data-guide="bind-this">
              HP ini jadi HP kasir
            </h2>
            <p className="mt-1 text-sm text-default-secondary">
              Pakai ini kalau Anda sedang memegang HP atau tablet yang akan dipakai kasir. Kasir hanya bisa masuk dengan
              PIN di HP yang terhubung.
            </p>
          </div>
          {thisBound ? (
            <Alert variant="success">
              HP ini sudah terhubung. Kasir masuk di halaman{' '}
              <a className="font-semibold underline" href="/kasir/masuk">
                Masuk kasir
              </a>
              .
            </Alert>
          ) : (
            <form noValidate onSubmit={(e) => void bind(e)} className="flex flex-col gap-3">
              <TextField
                label="Nama perangkat"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setNameError(undefined)
                }}
                placeholder="Contoh: Kasir depan"
                maxLength={60}
                required
                error={nameError}
              />
              <ActionRow>
                <Button htmlType="submit" type="primary" color="primary" width="auto" isLoading={busy}>
                  Jadikan HP kasir
                </Button>
              </ActionRow>
            </form>
          )}
          {error && <Alert variant="danger">{error}</Alert>}
        </Panel>

        <Panel className="flex flex-col gap-4 p-6">
          <div>
            <h2 className="font-semibold text-default-primary" data-guide="pair-code">
              Sambungkan HP kasir lain pakai kode
            </h2>
            <p className="mt-1 text-sm text-default-secondary">
              Di HP kasir, buka <b>/kasir/masuk</b>. Layarnya menampilkan kode 6 angka. Tekan tombol di bawah, lalu ketik
              kode itu.
            </p>
          </div>
          <ActionRow>
            <Button type="primary" color="primary" width="auto" onClick={() => setPairOpen(true)}>
              {PAIR_BUTTON_LABEL}
            </Button>
          </ActionRow>
        </Panel>
      </div>

      <Panel>
        <h2 className="border-b border-border-light p-4 font-semibold text-default-primary">Perangkat terhubung</h2>
        {devices.length === 0 ? (
          <Empty title="Belum ada perangkat">
            Pakai salah satu kartu di atas untuk menghubungkan HP atau tablet kasir.
          </Empty>
        ) : (
          <Table density="comfortable" containerClassName="border-0" className="whitespace-nowrap">
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Terhubung</TableHead>
                <TableHead>
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {devices.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">
                    {d.name}
                    {d.id === thisDeviceId && <span className="ml-2 text-default-brand">(perangkat ini)</span>}
                  </TableCell>
                  <TableCell>
                    <Badge color={d.revokedAt ? 'light' : 'success'} size="small">
                      {d.revokedAt ? `Dicabut ${dateTime(d.revokedAt)}` : 'Aktif'}
                    </Badge>
                  </TableCell>
                  <TableCell>{dateTime(d.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    {!d.revokedAt && (
                      <Button
                        type="text"
                        color="danger"
                        size="small"
                        width="auto"
                        onClick={() =>
                          ask(
                            `Cabut ${d.name}?`,
                            'Kasir yang sedang masuk di perangkat ini akan keluar, dan perangkat harus dihubungkan lagi.',
                            'Cabut',
                            () => revokeDevice({ data: d.id }),
                            'Perangkat dicabut',
                            'mencabut perangkat',
                          )
                        }
                      >
                        Cabut
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b border-border-light p-4 font-semibold text-default-primary">Kasir yang sedang masuk</h2>
        {sessions.length === 0 ? (
          <Empty title="Tidak ada sesi kasir">Sesi muncul di sini saat kasir masuk dengan PIN.</Empty>
        ) : (
          <Table density="comfortable" containerClassName="border-0" className="whitespace-nowrap">
            <TableHeader>
              <TableRow>
                <TableHead>Kasir</TableHead>
                <TableHead>Perangkat</TableHead>
                <TableHead>Masuk</TableHead>
                <TableHead>Berakhir</TableHead>
                <TableHead>
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.staff.name}</TableCell>
                  <TableCell>{s.device.name}</TableCell>
                  <TableCell>{dateTime(s.createdAt)}</TableCell>
                  <TableCell>{dateTime(s.expiresAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="text"
                      color="danger"
                      size="small"
                      width="auto"
                      onClick={() =>
                        ask(
                          `Keluarkan ${s.staff.name}?`,
                          'Kasir harus masuk lagi dengan PIN.',
                          'Keluarkan',
                          () => revokeSession({ data: s.id }),
                          'Sesi kasir diakhiri',
                          'mengakhiri sesi kasir',
                        )
                      }
                    >
                      Keluarkan
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
      {confirm.dialog}
    </Page>
  )
}
