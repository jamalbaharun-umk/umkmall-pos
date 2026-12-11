import {
  Alert,
  Badge,
  Button,
  Disclosure,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextField,
} from '@umkmall/ui/primitives'
import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { useLocalPager } from '@/components/list-pager'
import { notifySuccess, showError } from '@/lib/feedback'
import { useConfirm } from '@/components/confirm'
import { useSolo } from '@/components/shell'
import { ActionRow } from '@/components/action-row'
import { CardList, MobileCard, WideTable } from '@/components/mobile-cards'
import { Empty, Page, PageError, PageLoading, Panel, dateTime } from '@/components/page'
import { GENERIC_ERROR, placeErrors } from '@/lib/refusal'
import { required } from '@/lib/validate'
import { PAIR_BUTTON_LABEL, PAIR_MENU_LABEL } from '@/lib/pairing'
import { PairDialog } from './-pair-dialog'
import { bindThisDevice, loadDevicesPage, revokeDevice, revokeSession, type Result } from './-api'

/**
 * POS-only (U4, no Lakasir counterpart; design 53, UMK-2152): pair a cashier phone by its code (the one primary
 * action), list and revoke devices and live cashier sessions, and, under "Lainnya", use this computer as a till.
 */

export const Route = createFileRoute('/staf/perangkat')({
  loader: () => loadDevicesPage(),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: DevicesPage,
})

function DevicesPage() {
  const { devices, sessions, thisDeviceId } = Route.useLoaderData()
  const devicePage = useLocalPager(devices, 'perangkat')
  const sessionPage = useLocalPager(sessions, 'sesi')
  const router = useRouter()
  const confirm = useConfirm()
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const [nameError, setNameError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [pairOpen, setPairOpen] = useState(false)
  const solo = useSolo()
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
      return showError(res, 'memakai komputer ini sebagai kasir')
    }
    setName('')
    notifySuccess('Komputer ini dipakai sebagai kasir')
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
  const askRevokeDevice = (d: (typeof devices)[number]) =>
    ask(
      `Cabut ${d.name}?`,
      'Kasir yang sedang masuk di perangkat ini akan keluar, dan perangkat harus dihubungkan lagi.',
      'Cabut',
      () => revokeDevice({ data: d.id }),
      'Perangkat dicabut',
      'mencabut perangkat',
    )
  const askEndSession = (s: (typeof sessions)[number]) =>
    ask(
      `Keluarkan ${s.staff.name}?`,
      'Kasir harus masuk lagi dengan PIN.',
      'Keluarkan',
      () => revokeSession({ data: s.id }),
      'Sesi kasir diakhiri',
      'mengakhiri sesi kasir',
    )

  return (
    <Page
      title={PAIR_MENU_LABEL}
      crumbs={[{ label: 'Pengaturan', to: '/pengaturan' }, { label: PAIR_MENU_LABEL }]}
      actions={
        // Design 53: the one primary action, named as the cashier phone's instruction names it. With no device yet
        // it sits in the empty state instead, so the screen never shows it twice.
        devices.length > 0 && (
          <Button type="primary" color="primary" size="medium" width="auto" data-guide="pair-code" onClick={() => setPairOpen(true)}>
            {PAIR_BUTTON_LABEL}
          </Button>
        )
      }
    >
      <PairDialog open={pairOpen} onClose={() => setPairOpen(false)} />
      {/* P0895: what pairing is, before the list. */}
      <p className="mb-4 text-sm text-default-secondary">
        Memasangkan berarti menghubungkan HP kasir ke toko ini. Di HP kasir tampil kode 6 angka; masukkan kode itu di sini.
        Setelah itu kasir masuk di HP tersebut dengan PIN-nya.
      </p>
      {solo && (
        // F1-04: a cashier signs in on the phone with a PIN, so a store without staff has nobody to pick there.
        <Alert variant="info">
          <div className="flex flex-col gap-3">
            <p className="font-semibold">Toko belum punya staf</p>
            <p>
              Jualan sendiri? Di HP yang sudah terpasang, tekan <b>Masuk sebagai pemilik</b>. Mau ada kasir? Tambah staf
              dulu, lalu kasir masuk di HP itu dengan PIN.
            </p>
            <Button asChild type="outline" color="primary" size="small" width="auto" className="self-start">
              <Link to="/staf/baru">Tambah staf</Link>
            </Button>
          </div>
        </Alert>
      )}
      <Panel>
        <div className="border-b border-border-light p-4">
          <h2 className="font-semibold text-default-primary">Perangkat terpasang</h2>
          {/* F1-05: which phone does what, in order. */}
          <ol className="mt-1 list-decimal pl-5 text-sm text-default-secondary">
            <li>
              Di HP kasir, buka alamat <b>/kasir/masuk</b>. HP itu menampilkan kode 6 angka.
            </li>
            <li>Di sini, tekan {PAIR_BUTTON_LABEL}, lalu ketik kode itu.</li>
          </ol>
        </div>
        {devices.length === 0 ? (
          <Empty kind="sync"
            title="Belum ada perangkat kasir"
            action={
              <Button type="primary" color="primary" size="medium" width="auto" data-guide="pair-code" onClick={() => setPairOpen(true)}>
                {PAIR_BUTTON_LABEL}
              </Button>
            }
          >
            Kasir masuk dengan PIN hanya di HP atau tablet yang sudah dipasang.
          </Empty>
        ) : (
          <>
          <CardList label="Perangkat kasir">
            {devicePage.shown.map((d) => (
              <MobileCard
                key={d.id}
                title={d.id === thisDeviceId ? `${d.name} (perangkat ini)` : d.name}
                facts={[{ label: 'Terhubung', value: dateTime(d.createdAt) }]}
                status={
                  <Badge color={d.revokedAt ? 'light' : 'success'}>
                    {d.revokedAt ? `Dicabut ${dateTime(d.revokedAt)}` : 'Aktif'}
                  </Badge>
                }
                actions={
                  !d.revokedAt && (
                    <Button type="outline" color="danger" width="auto" onClick={() => askRevokeDevice(d)}>
                      Cabut
                    </Button>
                  )
                }
              />
            ))}
          </CardList>
          <WideTable>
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
              {devicePage.shown.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">
                    {d.name}
                    {d.id === thisDeviceId && <span className="ml-2 text-default-brand">(perangkat ini)</span>}
                  </TableCell>
                  <TableCell>
                    <Badge color={d.revokedAt ? 'light' : 'success'}>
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
                          askRevokeDevice(d)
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
          </WideTable>
          {devicePage.pager}
          </>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b border-border-light p-4 font-semibold text-default-primary">Kasir yang sedang masuk</h2>
        {sessions.length === 0 ? (
          <Empty kind="people" title="Tidak ada sesi kasir">Sesi muncul di sini saat kasir masuk dengan PIN.</Empty>
        ) : (
          <>
          <CardList label="Kasir yang sedang masuk">
            {sessionPage.shown.map((s) => (
              <MobileCard
                key={s.id}
                title={s.staff.name}
                subtitle={s.device.name}
                facts={[
                  { label: 'Masuk', value: dateTime(s.createdAt) },
                  { label: 'Berakhir', value: dateTime(s.expiresAt) },
                ]}
                actions={
                  <Button type="outline" color="danger" width="auto" onClick={() => askEndSession(s)}>
                    Keluarkan
                  </Button>
                }
              />
            ))}
          </CardList>
          <WideTable>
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
              {sessionPage.shown.map((s) => (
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
                        askEndSession(s)
                      }
                    >
                      Keluarkan
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </WideTable>
          {sessionPage.pager}
          </>
        )}
      </Panel>

      {/* Design 53: the second way is folded under "Lainnya", so the screen has one primary path. */}
      <Disclosure title="Lainnya" data-guide="bind-this" defaultOpen={thisBound}>
        <div className="flex flex-col gap-3">
          <div>
            <h2 className="font-semibold text-default-primary">Pakai komputer ini sebagai kasir</h2>
            <p className="mt-1 text-sm text-default-secondary">
              Hanya untuk komputer yang tidak punya HP kasir. Kasir lalu masuk dengan PIN di komputer ini.
            </p>
          </div>
          {thisBound ? (
            <Alert variant="success">
              Komputer ini sudah dipakai sebagai kasir. Kasir masuk di halaman{' '}
              <a className="font-semibold underline" href="/kasir/masuk">
                Masuk kasir
              </a>
              .
            </Alert>
          ) : (
            <form noValidate onSubmit={(e) => void bind(e)} className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="md:w-96">
                <TextField
                  label="Nama perangkat"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    setNameError(undefined)
                  }}
                  placeholder="Contoh: Komputer kasir depan"
                  maxLength={60}
                  required
                  error={nameError}
                />
              </div>
              <ActionRow align="start" className="md:w-auto">
                <Button htmlType="submit" type="outline" color="primary" width="auto" isLoading={busy}>
                  Pakai sebagai kasir
                </Button>
              </ActionRow>
            </form>
          )}
          {error && <Alert variant="danger">{error}</Alert>}
        </div>
      </Disclosure>
      {confirm.dialog}
    </Page>
  )
}
