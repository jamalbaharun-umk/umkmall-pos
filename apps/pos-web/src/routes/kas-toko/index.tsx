import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { Alert, Badge, Button, Card, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@umkmall/ui'
import { Empty, formatDate, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { storeKindLabel } from '../kasir/-shift-helpers'
import { CollectorsPanel, ReceiveDepositButton } from './-collectors'
import { storeLine, totalHeld } from './-deposit-helpers'
import { loadStoreCash, type StoreCashEntry } from './-api'
import { correctionLine, targetOfStoreRow, type CorrectionMode, type CorrectionTarget } from '../kasir/-cash-correction'
import { CashCorrectionDialog } from '../kasir/-cash-correction-dialog'

// The store's cash ("kas toko"): cash held outside every shift drawer, e.g. a kasbon instalment taken by staff
// without a shift. The balance is everything in minus everything out over the whole ledger. A collector deposit typed
// wrong is cancelled (its shift still open) or corrected here (UMK-2173).
export const Route = createFileRoute('/kas-toko/')({
  validateSearch: (s: Record<string, unknown>): PageSearch => ({ page: pageOf(s.page), perPage: perPageOf(s.perPage) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadStoreCash({ data: deps }),
  component: StoreCashPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function StoreCashPage() {
  const list = Route.useLoaderData()
  const navigate = useNavigate({ from: '/kas-toko/' })
  const router = useRouter()
  const [undoing, setUndoing] = useState<Undo | null>(null)
  return (
    <Page
      title="Kas toko"
      crumbs={[{ label: 'Laporan' }, { label: 'Kas toko' }]}
      actions={
        <>
          <Button width="auto" type="outline" asChild>
            <Link to="/kas-toko/setoran">Riwayat setoran</Link>
          </Button>
          <ReceiveDepositButton collectors={list.collectors} />
        </>
      }
    >
      <Card variant="outlined" padding="large" className="flex flex-wrap gap-8">
        <div>
          <p className="text-sm text-default-secondary">Saldo kas toko</p>
          <p className="text-2xl font-bold text-default-primary">{rupiah(list.summary.balance)}</p>
        </div>
        <div>
          <p className="text-sm text-default-secondary">Total masuk</p>
          <p className="text-2xl font-bold text-default-primary">{rupiah(list.summary.cashIn)}</p>
        </div>
        <div>
          <p className="text-sm text-default-secondary">Total keluar</p>
          <p className="text-2xl font-bold text-default-primary">{rupiah(list.summary.cashOut)}</p>
        </div>
        <div>
          <p className="text-sm text-default-secondary">Dipegang penagih</p>
          <p className="text-2xl font-bold text-default-primary">{rupiah(totalHeld(list.collectors))}</p>
        </div>
      </Card>
      <Alert variant="info" size="small">
        Ini uang tunai yang dipegang di luar laci kasir, misalnya kasbon tunai dari staf tanpa sesi kasir. Uang itu dihitung
        dipegang penagih sampai setorannya diterima; saat setorannya diterima, uang itu keluar dari kas toko dan masuk ke laci kasir penerima, jadi saldo kas toko berkurang sebesar setoran.
      </Alert>
      <CollectorsPanel collectors={list.collectors} />
      <Card variant="outlined" padding="none" className="overflow-hidden">
        {list.total === 0 ? (
          <Empty kind="receipt"
            title="Belum ada entri kas"
            hint="Kasbon tunai yang dibayar di luar jam kasir akan muncul di sini."
          />
        ) : (
          <>
            <ul className="divide-y divide-default-primary lg:hidden">
              {list.data.map((e) => {
                const line = storeLine(e)
                return (
                  <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <StoreLabel e={e} />
                      <p className="text-xs text-default-secondary">
                        {formatDate(e.createdAt)} · {e.actorName}
                      </p>
                      {(e.correctionOf?.note ?? e.note) && (
                        <p className="text-sm text-default-secondary">{e.correctionOf?.note ?? e.note}</p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <span className="font-semibold whitespace-nowrap tabular-nums">{line.amount}</span>
                      <UndoButton e={e} onPick={setUndoing} />
                    </div>
                  </li>
                )
              })}
            </ul>
            <div className="hidden lg:block">
              <Table density="comfortable">
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Alasan</TableHead>
                    <TableHead>Jenis</TableHead>
                    <TableHead>Dicatat oleh</TableHead>
                    <TableHead>Catatan</TableHead>
                    <TableHead className="text-right">Jumlah</TableHead>
                    <TableHead>
                      <span className="sr-only">Aksi</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data.map((e) => {
                    const line = storeLine(e)
                    return (
                      <TableRow key={e.id}>
                        <TableCell>{formatDate(e.createdAt)}</TableCell>
                        <TableCell>
                          <StoreLabel e={e} />
                        </TableCell>
                        <TableCell>
                          <Badge color={line.color}>{line.label}</Badge>
                        </TableCell>
                        <TableCell>{e.actorName}</TableCell>
                        <TableCell>{e.correctionOf?.note ?? e.note ?? 'Tanpa catatan'}</TableCell>
                        <TableCell className="text-right tabular-nums">{line.amount}</TableCell>
                        <TableCell className="text-right">
                          <UndoButton e={e} onPick={setUndoing} />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
        {list.total > 0 && (
          <ListPager
            page={list.page}
            perPage={list.perPage}
            total={list.total}
            shown={list.data.length}
            noun="catatan"
            onPage={(n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
            onPerPage={(n) => void navigate({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
          />
        )}
      </Card>
      {undoing && (
        <CashCorrectionDialog
          key={undoing.target.id}
          target={undoing.target}
          mode={undoing.mode}
          onClose={() => setUndoing(null)}
          onDone={() => router.invalidate()}
        />
      )}
    </Page>
  )
}

type Undo = { target: CorrectionTarget; mode: CorrectionMode }

function StoreLabel({ e }: { e: StoreCashEntry }) {
  const line = correctionLine(storeLine(e).kind ?? storeKindLabel(e.kind), e)
  return (
    <span className="font-medium text-default-primary">
      {line.label} {line.tag && <Badge color="light">{line.tag}</Badge>}
    </span>
  )
}

/** A deposit line: "Batalkan" while its shift is open, "Koreksi" after; nothing once undone. */
function UndoButton({ e, onPick }: { e: StoreCashEntry; onPick: (u: Undo) => void }) {
  const target = targetOfStoreRow(e)
  if (!target || !e.action) return null
  const mode = e.action
  return (
    <Button
      type="outline"
      color="light"
      width="auto"
      className="min-h-11 whitespace-nowrap"
      aria-label={`${mode === 'cancel' ? 'Batalkan' : 'Koreksi'} setoran penagih ${rupiah(e.amount)}`}
      onClick={() => onPick({ target, mode })}
    >
      {mode === 'cancel' ? 'Batalkan' : 'Koreksi'}
    </Button>
  )
}
