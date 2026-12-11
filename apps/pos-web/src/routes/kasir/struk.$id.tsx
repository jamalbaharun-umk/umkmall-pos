import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Alert, Button } from '@lapak/ui'
import { useEffect, useRef, useState } from 'react'
import { useHydrated } from '@/lib/use-hydrated'
import { WhatsappReceiptDialog } from '@/components/whatsapp-dialogs'
import { LoadError, Pending, rupiah } from '@/components/pos-page'
import { formatDay } from '@/lib/expiry'
import { loadReceipt } from './-api'
import { soldQtyText, soldPriceNote } from './-helpers'
import { hasRounding } from './-money'
import { ActionRow } from '@/components/action-row'
import { useIsHelper } from '@/components/shell'
import { ReceiptMark } from './-receipt-mark'
import { StoreHeader } from './-store-header'
import { receiptFooterText, receiptPaper } from './-store-header-lines'
import { receiptDiscounts, soldDiscountLabel } from './-discount'
import { receiptMessage, receiptShareLink } from '@/lib/whatsapp'
import { tillFeatures, useTillResto } from './-use-till-resto'
import { lineExtras, receiptOrderType } from './-receipt-order'
import { PRINT_NOW_SCRIPT, PRINT_BUTTON_ID, printOnce } from './-receipt-print'
import { printReceipt, showPrintProblems } from './-native-print'
import { notifySuccess } from '@/lib/feedback'
import { inApp } from '@/lib/native-printer'

// Printable receipt (Lakasir's browser printer): the browser's print dialog, sized for 58/80 mm paper.
export const Route = createFileRoute('/kasir/struk/$id')({
  // a2-11: "Cetak struk" in the till's success dialog opens this page with `print=1`: the print dialog opens by itself,
  // so the cashier does not meet a second "Cetak struk" button.
  validateSearch: (s: Record<string, unknown>): { print?: 1 } => (s.print === 1 || s.print === '1' ? { print: 1 } : {}),
  loader: ({ params }) => loadReceipt({ data: params.id }),
  component: ReceiptPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function ReceiptPage() {
  const r = Route.useLoaderData()
  const { id } = Route.useParams()
  const [sharing, setSharing] = useState(false)
  // UMK-2124: a helper prints the receipt; sending it on WhatsApp stays with the owner and staff.
  const helper = useIsHelper()
  const paper = receiptPaper(r.store)
  // F2-01: on a slow phone the receipt text shows long before a tap works; the buttons wait for hydration.
  const hydrated = useHydrated()
  const { print } = Route.useSearch()
  const navigate = useNavigate()
  const button = useRef<HTMLButtonElement>(null)
  // R7-a2-04: the print button works before hydration (PRINT_NOW_SCRIPT gives it its handler as the page arrives);
  // after hydration React replaces that `onclick` with a no-op, so the button also has a React `onClick` (R9 a2-01). `print=1` (a2-11) prints once,
  // whether the script or this effect gets there first.
  useEffect(() => {
    if (!print) return
    // Dropped from the address first, so a reload or Back does not print again.
    void navigate({ to: '/kasir/struk/$id', params: { id }, search: {}, replace: true })
    if (inApp()) void printHere()
    else printOnce(id)
  }, [print])
  // Design 78: inside the Android app the receipt goes to the receipt printers (a reprint never opens the drawer);
  // a device with no printer set up, and every other browser, use the print dialog.
  const printHere = async () => {
    const problems = await printReceipt(r, { drawer: false })
    if (problems === null) return window.print()
    if (problems.length) showPrintProblems('Struk belum tercetak', problems, () => void printHere())
    else notifySuccess('Struk tercetak')
  }
  // Screen 7: on an Android phone's browser the receipt still prints through the dialog; the app is offered beside it.
  const [offerApp, setOfferApp] = useState(false)
  useEffect(() => setOfferApp(!inApp() && /Android/i.test(navigator.userAgent)), [])
  // UMK-2385 design 77: the receipt reprints the kitchen tickets while Mode restoran prints them.
  const hasKitchen = tillFeatures(useTillResto()).kitchen
  const shareHref = receiptShareLink(receiptMessage(r, r.store, r.paidAt ?? r.createdAt), r.memberPhone)
  return (
    // print:min-h-0: a full-screen min-height pushed a second, blank page out of the printer (a2-11).
    <main className="min-h-svh bg-default-secondary px-4 py-6 print:min-h-0 print:bg-white print:p-0">
      <div className="flex flex-col items-center gap-4 print:block">
        <style>{`@media print { @page { size: ${paper.mm}mm auto; margin: 0; } }`}</style>
        <article className={`w-full ${paper.className} rounded-xl bg-white p-4 font-mono text-sm text-black shadow-sm print:max-w-none print:rounded-none print:p-0 print:shadow-none`}>
          <StoreHeader store={r.store} sale={{ number: r.number, cashier: r.cashier, at: r.paidAt ?? r.createdAt }} />
          {r.queueLabel && <p className="mt-2 text-center text-3xl font-bold">{r.queueLabel}</p>}
          {receiptOrderType(r) && <p className="text-center font-semibold">{receiptOrderType(r)}</p>}
          {r.tableLabel && <p className="text-center">Meja/nama: {r.tableLabel}</p>}
          {r.ojolRef && <p className="text-center">Kode pesanan: {r.ojolRef}</p>}
          <ReceiptMark receipt={r} />
          {r.memberName && <p>Pelanggan: {r.memberName}</p>}
          <hr className="my-2 border-dashed border-black/40" />
          <ul className="space-y-1">
            {r.lines.map((l, i) => (
              <li key={i}>
                <p>{l.name}</p>
                <p className="flex justify-between">
                  <span>{soldQtyText(l)}</span>
                  <span>{rupiah(l.lineTotal)}</span>
                </p>
                {lineExtras(l).map((x, j) => (
                  <p key={j} className="flex justify-between pl-2 text-xs">
                    <span>{x.text}</span>
                    {x.price !== undefined && <span>{rupiah(x.price)}</span>}
                  </p>
                ))}
                {soldPriceNote(l) && <p className="text-xs">{soldPriceNote(l)}</p>}
                {soldDiscountLabel(l) && <Line label={soldDiscountLabel(l)!} value={-(l.discount ?? 0)} />}
              </li>
            ))}
          </ul>
          <hr className="my-2 border-dashed border-black/40" />
          <Line label="Subtotal" value={r.subtotal} />
          {receiptDiscounts(r).lines > 0 && <Line label="Diskon baris" value={-receiptDiscounts(r).lines} />}
          {receiptDiscounts(r).order > 0 && <Line label="Diskon" value={-receiptDiscounts(r).order} />}
          {r.voucherDiscount > 0 && <Line label="Diskon voucher" value={-r.voucherDiscount} />}
          {r.tax > 0 && <Line label={`Pajak ${r.taxBps / 100}%`} value={r.tax} />}
          <p className="flex justify-between font-semibold">
            <span>Total</span>
            <span>{rupiah(r.total)}</span>
          </p>
          {hasRounding(r) && <Line label="Pembulatan" value={r.rounding} />}
          {hasRounding(r) && <Line label="Harus dibayar" value={r.amountDue} />}
          <Line label={r.receivableRest !== null ? 'Bayar di muka' : r.paymentMethod} value={r.paid} />
          <Line label="Kembalian" value={r.change} />
          {r.edcApprovalCode && <p>Kode EDC: {r.edcApprovalCode}</p>}
          {r.receivableRest !== null && <Line label="Sisa kasbon" value={r.receivableRest} />}
          {r.receivableRest !== null && r.receivableDueDate && <p>Jatuh tempo {formatDay(r.receivableDueDate)}</p>}
          {r.note && <p className="mt-2">Catatan: {r.note}</p>}
          <hr className="my-2 border-dashed border-black/40" />
          <p className="whitespace-pre-line text-center">{receiptFooterText(r.store)}</p>
        </article>
        {offerApp && (
          <div className="flex max-w-[320px] flex-col gap-2 print:hidden">
            <Alert variant="info">Aplikasi POS belum dipasang, struk dicetak lewat jendela cetak browser.</Alert>
            <Link to="/pengaturan/printer" className="inline-flex min-h-11 items-center font-semibold text-default-brand underline">
              Pasang aplikasi
            </Link>
          </div>
        )}
        <ActionRow stacked className="max-w-[320px] print:hidden">
          <Button width="auto" asChild size="large" type="outline" color="light">
            <Link to="/kasir">Transaksi baru</Link>
          </Button>
          {r.status === 'completed' && !helper && (
            // A plain link before hydration (R7-a2-04); once the page is live it opens the dialog with the number field.
            <Button width="auto" size="large" type="outline" color="light" asChild>
              <a
                href={shareHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (!hydrated) return
                  e.preventDefault()
                  setSharing(true)
                }}
              >
                Kirim struk WhatsApp
              </a>
            </Button>
          )}
          {r.status !== 'awaiting_payment' && r.status !== 'cancelled' && hasKitchen && (
            <Button width="auto" size="large" type="outline" color="light" asChild>
              <Link to="/kasir/tiket/$id" params={{ id }}>
                Tiket dapur
              </Link>
            </Button>
          )}
          <Button ref={button} id={PRINT_BUTTON_ID} width="auto" size="large" onClick={() => void printHere()}>
            Cetak struk
          </Button>
        </ActionRow>
        <script dangerouslySetInnerHTML={{ __html: PRINT_NOW_SCRIPT }} />
        {sharing && <WhatsappReceiptDialog saleId={id} onClose={() => setSharing(false)} />}
      </div>
    </main>
  )
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <p className="flex justify-between">
      <span>{label}</span>
      <span>{value < 0 ? `−${rupiah(-value)}` : rupiah(value)}</span>
    </p>
  )
}
