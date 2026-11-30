import { createFileRoute, Link } from '@tanstack/react-router'
import { Button } from '@umkmall/ui'
import { useState } from 'react'
import { WhatsappReceiptDialog } from '@/components/whatsapp-dialogs'
import { LoadError, Pending, rupiah } from '@/components/pos-page'
import { loadReceipt } from './-api'
import { soldQtyText, soldPriceNote } from './-helpers'
import { hasRounding } from './-money'
import { ActionRow } from '@/components/action-row'
import { useIsHelper } from '@/components/shell'
import { ReceiptMark } from './-receipt-mark'
import { StoreHeader } from './-store-header'
import { receiptFooterText, receiptPaper } from './-store-header-lines'
import { receiptDiscounts, soldDiscountLabel } from './-discount'

// Printable receipt (Lakasir's browser printer): the browser's print dialog, sized for 58/80 mm paper.
export const Route = createFileRoute('/kasir/struk/$id')({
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
  return (
    <main className="min-h-svh bg-default-secondary px-4 py-6 print:bg-white print:p-0">
      <div className="flex flex-col items-center gap-4 print:block">
        <style>{`@media print { @page { size: ${paper.mm}mm auto; margin: 0; } }`}</style>
        <article className={`w-full ${paper.className} rounded-xl bg-white p-4 font-mono text-sm text-black shadow-sm print:max-w-none print:rounded-none print:p-0 print:shadow-none`}>
          <StoreHeader store={r.store} />
          <ReceiptMark receipt={r} />
          <p className="text-center font-semibold">STRUK PENJUALAN</p>
          <p className="mt-2 flex justify-between">
            <span>No. {r.number}</span>
            <span>
              {new Date(r.paidAt ?? r.createdAt).toLocaleString('id-ID', {
                dateStyle: 'short',
                timeStyle: 'short',
              })}
            </span>
          </p>
          <p>Kasir: {r.cashier}</p>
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
          {r.receivableRest !== null && <Line label="Sisa kasbon" value={r.receivableRest} />}
          {r.note && <p className="mt-2">Catatan: {r.note}</p>}
          <hr className="my-2 border-dashed border-black/40" />
          <p className="whitespace-pre-line text-center">{receiptFooterText(r.store)}</p>
        </article>
        <ActionRow stacked className="max-w-[320px] print:hidden">
          <Button width="auto" asChild size="large" type="outline" color="light">
            <Link to="/kasir">Transaksi baru</Link>
          </Button>
          {r.status === 'completed' && !helper && (
            <Button width="auto" size="large" type="outline" color="light" onClick={() => setSharing(true)}>
              Kirim struk WhatsApp
            </Button>
          )}
          <Button width="auto" size="large" onClick={() => window.print()}>
            Cetak struk
          </Button>
        </ActionRow>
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
