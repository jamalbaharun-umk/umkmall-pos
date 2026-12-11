import { DIFFERENCE_REASONS } from '../-difference-reason'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import {
  Badge,
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Text,
} from '@umkmall/ui'
import { Empty, formatDate, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { loadShift } from '../-shift-api'
import { directionLabel, drawerRowText, drawerRows, entryKindLabel, signedAmount, type LedgerEntry } from '../-shift-helpers'
import { correctionLine, rowAction, targetOfRow, type CorrectionMode, type CorrectionTarget } from '../-cash-correction'
import { CashCorrectionDialog } from '../-cash-correction-dialog'

// One shift: the drawer arithmetic and the append-only ledger of cash in and out behind it. A manual entry or deposit typed
// wrong is cancelled here while the shift is open, or corrected through the store cash once it closed (UMK-2173).
export const Route = createFileRoute('/kasir/shift/$id')({
  loader: ({ params }) => loadShift({ data: params.id }),
  component: ShiftPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function ShiftPage() {
  const shift = Route.useLoaderData()
  const router = useRouter()
  const [undoing, setUndoing] = useState<Undo | null>(null)
  const closed = shift.closedAt !== null
  const diff = shift.difference ?? 0
  return (
    <Page
      title={`Sesi kasir ${formatDate(shift.openedAt)}`}
      crumbs={[
        { label: 'Kasir', to: '/kasir' },
        { label: 'Riwayat kasir', to: '/kasir/shift' },
        { label: 'Detail' },
      ]}
      actions={
        <Button asChild type="outline" color="light" width="auto">
          <Link to="/kasir/shift">Kembali</Link>
        </Button>
      }
    >
      <Card variant="outlined" padding="large" className="space-y-6">
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <Text as="h2" variant="h5" weight="bold">
              Uang di laci
            </Text>
            {closed ? <Badge color="light">Ditutup {formatDate(shift.closedAt!)}</Badge> : <Badge color="success">Masih buka</Badge>}
          </div>
          <dl className="max-w-md space-y-1 text-sm">
            {drawerRows(shift).map((r) => (
              <div
                key={r.key}
                className={`flex justify-between gap-3 ${r.strong ? 'pt-1 text-base font-bold' : 'text-default-secondary'}`}
              >
                <dt>
                  {r.label}
                  {r.note && <span className="block text-xs">{r.note}</span>}
                </dt>
                <dd>{drawerRowText(r, rupiah)}</dd>
              </div>
            ))}
            {closed && (
              <>
                <div className="flex justify-between text-default-secondary">
                  <dt>Uang di laci</dt>
                  <dd>{rupiah(shift.countedCash ?? 0)}</dd>
                </div>
                <div
                  className={`flex justify-between pt-1 text-base font-bold ${diff === 0 ? 'text-default-success' : 'text-default-error'}`}
                >
                  <dt>{diff === 0 ? 'Pas' : diff < 0 ? 'Kurang' : 'Lebih'}</dt>
                  <dd>{rupiah(Math.abs(diff))}</dd>
                </div>
                {shift.differenceReason && (
                  <div className="flex justify-between gap-3 text-sm">
                    <dt>Alasan selisih</dt>
                    <dd className="text-right">
                      {DIFFERENCE_REASONS.find((r) => r.code === shift.differenceReason)?.label ?? 'Lainnya'}
                      {shift.differenceNote ? `: ${shift.differenceNote}` : ''}
                    </dd>
                  </div>
                )}
              </>
            )}
          </dl>
        </section>

        <section className="space-y-2">
          <Text as="h2" variant="h5" weight="bold">
            Kas masuk dan keluar
          </Text>
          {shift.cashEntries.length === 0 ? (
            <Empty kind="receipt" title="Belum ada entri kas" hint="Kasbon tunai, pengeluaran dari laci, dan uang kembali karena struk dibatalkan tercatat di sini." />
          ) : (
            <>
              <ul className="divide-y divide-default-primary md:hidden">
                {shift.cashEntries.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <EntryLabel e={e} />
                      <p className="text-xs text-default-secondary">{formatDate(e.createdAt)}</p>
                      {entryNote(e) && <p className="text-sm text-default-secondary">{entryNote(e)}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <span className="font-semibold whitespace-nowrap tabular-nums">{signedAmount(e, rupiah)}</span>
                      <UndoButton e={e} open={!closed} onPick={setUndoing} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block">
                <Table density="comfortable">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Waktu</TableHead>
                      <TableHead>Alasan</TableHead>
                      <TableHead>Jenis</TableHead>
                      <TableHead>Catatan</TableHead>
                      <TableHead className="text-right">Jumlah</TableHead>
                      <TableHead>
                        <span className="sr-only">Aksi</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shift.cashEntries.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell>{formatDate(e.createdAt)}</TableCell>
                        <TableCell>
                          <EntryLabel e={e} />
                        </TableCell>
                        <TableCell>
                          <Badge color={e.direction === 'in' ? 'success' : 'warning'}>{directionLabel(e.direction)}</Badge>
                        </TableCell>
                        <TableCell>{entryNote(e) ?? 'Tanpa catatan'}</TableCell>
                        <TableCell className="text-right tabular-nums">{signedAmount(e, rupiah)}</TableCell>
                        <TableCell className="text-right">
                          <UndoButton e={e} open={!closed} onPick={setUndoing} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </section>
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

/** The entry's reason ("Setor ke bank", not "Kas lain"), a reversal's "(salah ketik, dikoreksi)", a corrected entry's tag. */
function EntryLabel({ e }: { e: LedgerEntry }) {
  const line = correctionLine(e.reasonLabel ?? entryKindLabel(e.kind), e)
  return (
    <span className="font-medium text-default-primary">
      {line.label} {line.tag && <Badge color="light">{line.tag}</Badge>}
      {line.detail && <span className="block text-xs font-normal text-default-secondary">{line.detail}</span>}
    </span>
  )
}

/** The entry's own note, or for a reversal the note written with its correction. */
const entryNote = (e: LedgerEntry) => e.correctionOf?.note ?? e.note

/** "Batalkan" while the shift is open, "Koreksi" after it closed; nothing once the entry was undone. */
function UndoButton({ e, open, onPick }: { e: LedgerEntry; open: boolean; onPick: (u: Undo) => void }) {
  const mode = rowAction(e, open)
  const target = targetOfRow(e)
  if (!mode || !target) return null
  return (
    <Button
      type="outline"
      color="light"
      width="auto"
      className="min-h-11 whitespace-nowrap"
      aria-label={`${mode === 'cancel' ? 'Batalkan' : 'Koreksi'} ${target.label} ${rupiah(target.amount)}`}
      onClick={() => onPick({ target, mode })}
    >
      {mode === 'cancel' ? 'Batalkan' : 'Koreksi'}
    </Button>
  )
}
