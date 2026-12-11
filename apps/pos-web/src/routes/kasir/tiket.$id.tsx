import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Alert, Badge, Button } from '@lapak/ui'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Empty } from '@/components/page'
import { formatDate, LoadError, Pending } from '@/components/pos-page'
import { loadKitchenTickets, markTicketPrinted } from './-api'
import { entryLines, printedState, printKind, toMark, type KitchenTicket } from './-kitchen-ticket'
import { printOnce } from './-receipt-print'
import { printTickets, showPrintProblems } from './-native-print'
import { notifySuccess } from '@/lib/feedback'
import { inApp } from '@/lib/native-printer'

// UMK-2385 design 77 screens 4 to 6: a sale's kitchen tickets, one per station, without prices. The browser prints
// them all at once (each on its own slip); the device then reports each as printed, so the screen shows "Tercetak".
// A failed print never touches the sale: the cashier prints again or skips. The Android app (design 78) prints each
// station on its own printer.
export const Route = createFileRoute('/kasir/tiket/$id')({
  validateSearch: (s: Record<string, unknown>): { print?: 1 } => (s.print === 1 || s.print === '1' ? { print: 1 } : {}),
  loader: ({ params }) => loadKitchenTickets({ data: params.id }),
  component: TicketsPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function TicketsPage() {
  const first = Route.useLoaderData()
  const { id } = Route.useParams()
  const { print } = Route.useSearch()
  const navigate = useNavigate()
  const [tickets, setTickets] = useState<KitchenTicket[]>(first.ok ? first.data.tickets : [])
  const [failed, setFailed] = useState(false)

  // Design 78: inside the Android app each ticket goes to its station's printer and only a printed one is reported.
  const printInApp = async (): Promise<boolean> => {
    const out = await printTickets(id, tickets)
    if (out === null) return false
    const now = new Date().toISOString()
    setFailed(out.some((o) => o.printed && !o.reported))
    setTickets((ts) =>
      ts.map((t) => {
        const o = out.find((x) => x.stationId === t.stationId)
        if (!o?.reported) return t
        return printKind(t) === 'void' ? { ...t, voidPrintedAt: now, needsVoidTicket: false } : { ...t, printedAt: now }
      }),
    )
    const problems = out.flatMap((o) => (o.problem ? [o.problem] : []))
    if (problems.length) showPrintProblems('Tiket dapur belum tercetak', problems, () => void printAll())
    else notifySuccess('Tiket dapur tercetak')
    return true
  }

  const printAll = async () => {
    if (inApp() && (await printInApp())) return
    if (!printOnce(`tiket:${id}:${Date.now()}`)) return
    const marks = toMark(tickets)
    const done = await Promise.all(marks.map((m) => markTicketPrinted({ data: { saleId: id, ...m } }).catch(() => false)))
    setFailed(done.some((ok) => !ok))
    const now = new Date().toISOString()
    setTickets((ts) =>
      ts.map((t) => {
        const i = marks.findIndex((m) => m.stationId === t.stationId)
        if (i < 0 || !done[i]) return t
        return marks[i].kind === 'void' ? { ...t, voidPrintedAt: now, needsVoidTicket: false } : { ...t, printedAt: now }
      }),
    )
  }

  useEffect(() => {
    if (!print || !first.ok || !tickets.length) return
    void navigate({ to: '/kasir/tiket/$id', params: { id }, search: {}, replace: true })
    void printAll()
  }, [print])

  if (!first.ok)
    return (
      <main className="p-4">
        <Alert variant="danger">{first.error || 'Tiket dapur belum bisa dimuat. Muat ulang halaman ini.'}</Alert>
      </main>
    )

  const printable = tickets.filter((t) => printKind(t) !== null)
  return (
    <main className="min-h-svh bg-default-secondary px-4 py-6 print:min-h-0 print:bg-white print:p-0">
      <div className="mx-auto flex max-w-[320px] flex-col gap-4 print:block print:max-w-none">
        <style>{`@media print { @page { size: 58mm auto; margin: 0; } }`}</style>
        <h1 className="text-lg font-bold print:hidden">Tiket dapur</h1>
        {printable.length === 0 ? (
          <div className="print:hidden">
            <Empty kind="receipt" title="Tidak ada tiket untuk dapur">
              Menu di penjualan ini tidak masuk station mana pun. Atur station di Pengaturan, Tiket dapur.
            </Empty>
          </div>
        ) : (
          <>
            <ul className="flex flex-col gap-1 rounded-xl bg-white p-3 text-sm print:hidden" aria-label="Status tiket">
              {printable.map((t) => (
                <li key={t.stationId} className="flex items-center justify-between gap-2">
                  <span>Tiket {t.stationName}</span>
                  <Badge color={printedState(t) ? 'success' : 'danger'}>{printedState(t) ? 'Tercetak' : 'Belum tercetak'}</Badge>
                </li>
              ))}
            </ul>
            {failed && (
              <Alert variant="warning" className="print:hidden">
                Status cetak belum terkirim. Penjualan tetap sah; cetak ulang bila dapur belum menerima tiket.
              </Alert>
            )}
            {printable.map((t) => (
              <Ticket key={t.stationId} t={t} />
            ))}
          </>
        )}
        <ActionRow stacked className="print:hidden">
          <Button width="auto" asChild size="large" type="outline" color="light">
            <Link to="/kasir">{printable.length ? 'Lewati' : 'Kembali ke kasir'}</Link>
          </Button>
          {printable.length > 0 && (
            <Button width="auto" size="large" onClick={() => void printAll()}>
              {printable.some((t) => printedState(t)) ? 'Cetak ulang tiket' : 'Cetak tiket'}
            </Button>
          )}
        </ActionRow>
      </div>
    </main>
  )
}

function Ticket({ t }: { t: KitchenTicket }) {
  const cancelled = printKind(t) === 'void'
  return (
    <article
      aria-label={`Tiket ${t.stationName}`}
      className="break-after-page rounded-xl bg-white p-4 font-mono text-sm text-black shadow-sm print:rounded-none print:p-0 print:shadow-none"
    >
      <p className="text-center font-bold">{t.stationName.toUpperCase()}</p>
      {cancelled && <p className="text-center text-2xl font-bold">BATAL</p>}
      {t.queueLabel && <p className="text-center text-4xl font-bold leading-tight">{t.queueLabel}</p>}
      {t.orderLabel && <p className="text-center font-bold">{t.orderLabel.toUpperCase()}</p>}
      {t.tableLabel && <p className="text-center font-bold">{t.tableLabel}</p>}
      {t.ojolRef && <p className="text-center">Kode pesanan: {t.ojolRef}</p>}
      <hr className="my-2 border-dashed border-black/40" />
      {t.entries.map((e, i) => (
        <div key={i}>
          {entryLines(e).map((line, j) => (
            <p key={j} className="whitespace-pre-wrap">
              {line}
            </p>
          ))}
        </div>
      ))}
      <hr className="my-2 border-dashed border-black/40" />
      <p className="text-center text-xs">
        {formatDate(t.createdAt)} | Kasir {t.cashier}
        {t.receiptNumber != null && ` | No. ${t.receiptNumber}`}
      </p>
    </article>
  )
}
