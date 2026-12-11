// UMK-2385 design 78: the receipt and the kitchen tickets as thermal slips for the Android app, line for line what
// the printed page shows (struk.$id.tsx, tiket.$id.tsx). Pure: laid out by lib/slip.ts for the printer's paper.
import { rupiah } from '../../lib/rupiah'
import { receiptDateTime, receiptFooterText, saleLine, storeLines, type ReceiptStore } from '../../lib/receipt-header'
import { blank, pair, paperChars, rule, text, type Paper, type SlipLine } from '../../lib/slip'
import type { Receipt } from './-api'
import { receiptDiscounts, soldDiscountLabel } from './-discount'
import { soldPriceNote, soldQtyText } from './-helpers'
import { entryLines, printKind, type KitchenTicket } from './-kitchen-ticket'
import { receiptMarkTitle } from './-receipt-mark'
import { lineExtras, receiptOrderType } from './-receipt-order'
import { reasonLabel } from './-void-helpers'

const money = (n: number) => (n < 0 ? `-${rupiah(-n)}` : rupiah(n))

export type SlipReceipt = Receipt & { paidAt?: string | null; store: ReceiptStore | null }

/** The receipt as the struk page prints it: header, queue and order type, lines with their extras, totals, footer. */
export function receiptSlip(r: SlipReceipt, paper: Paper): SlipLine[] {
  const w = paperChars(paper)
  const out: SlipLine[] = []
  const { name, address, phone } = storeLines(r.store)
  if (name) out.push(...text(name, w, { a: 'c', b: true }))
  if (address) out.push(...text(address, w, { a: 'c' }))
  if (phone) out.push(...text(`Telp. ${phone}`, w, { a: 'c' }))
  out.push(...text(receiptDateTime(r.paidAt ?? r.createdAt), w, { a: 'c' }))
  out.push(...text(saleLine(r.number, r.cashier), w, { a: 'c' }))
  if (r.queueLabel) out.push(...text(r.queueLabel, w, { a: 'c', b: true, s: 2 }))
  const type = receiptOrderType(r)
  if (type) out.push(...text(type, w, { a: 'c', b: true }))
  if (r.tableLabel) out.push(...text(`Meja/nama: ${r.tableLabel}`, w, { a: 'c' }))
  if (r.ojolRef) out.push(...text(`Kode pesanan: ${r.ojolRef}`, w, { a: 'c' }))
  const mark = receiptMarkTitle(r)
  if (mark) {
    out.push(rule(w), ...text(mark, w, { a: 'c', b: true }), ...text('Struk ini tidak berlaku', w, { a: 'c' }))
    if (r.voidReasonCode) out.push(...text(`Alasan: ${reasonLabel(r.voidReasonCode)}`, w, { a: 'c' }))
  }
  if (r.memberName) out.push(...text(`Pelanggan: ${r.memberName}`, w))
  out.push(rule(w))
  for (const l of r.lines) {
    out.push(...text(l.name, w))
    out.push(...pair(soldQtyText(l), money(l.lineTotal), w))
    for (const x of lineExtras(l))
      out.push(...(x.price !== undefined ? pair(`  ${x.text}`, money(x.price), w) : indent(text(x.text, w - 2))))
    const note = soldPriceNote(l)
    if (note) out.push(...text(note, w))
    const off = soldDiscountLabel(l)
    if (off) out.push(...pair(off, money(-(l.discount ?? 0)), w))
  }
  out.push(rule(w))
  out.push(...pair('Subtotal', money(r.subtotal), w))
  const d = receiptDiscounts(r)
  if (d.lines > 0) out.push(...pair('Diskon baris', money(-d.lines), w))
  if (d.order > 0) out.push(...pair('Diskon', money(-d.order), w))
  if (r.voucherDiscount > 0) out.push(...pair('Diskon voucher', money(-r.voucherDiscount), w))
  if (r.tax > 0) out.push(...pair(`Pajak ${r.taxBps / 100}%`, money(r.tax), w))
  out.push(...pair('Total', money(r.total), w, true))
  if (r.rounding !== 0) out.push(...pair('Pembulatan', money(r.rounding), w), ...pair('Harus dibayar', money(r.amountDue), w))
  out.push(...pair(r.receivableRest !== null ? 'Bayar di muka' : r.paymentMethod, money(r.paid), w))
  out.push(...pair('Kembalian', money(r.change), w))
  if (r.edcApprovalCode) out.push(...text(`Kode EDC: ${r.edcApprovalCode}`, w))
  if (r.receivableRest !== null) out.push(...pair('Sisa kasbon', money(r.receivableRest), w))
  if (r.note) out.push(blank, ...text(`Catatan: ${r.note}`, w))
  out.push(rule(w))
  for (const line of receiptFooterText(r.store).split('\n')) out.push(...text(line, w, { a: 'c' }))
  return out
}

const indent = (lines: SlipLine[]) => lines.map((l) => ({ ...l, t: `  ${l.t}` }))

/** One kitchen ticket as tiket.$id.tsx prints it: station, BATAL, queue, order type, table, entries, time; no price. */
export function ticketSlip(t: KitchenTicket, paper: Paper): SlipLine[] {
  const w = paperChars(paper)
  const out: SlipLine[] = [...text(t.stationName.toUpperCase(), w, { a: 'c', b: true })]
  if (printKind(t) === 'void') out.push(...text('BATAL', w, { a: 'c', b: true, s: 2 }))
  if (t.queueLabel) out.push(...text(t.queueLabel, w, { a: 'c', b: true, s: 2 }))
  if (t.orderLabel) out.push(...text(t.orderLabel.toUpperCase(), w, { a: 'c', b: true }))
  if (t.tableLabel) out.push(...text(t.tableLabel, w, { a: 'c', b: true }))
  if (t.ojolRef) out.push(...text(`Kode pesanan: ${t.ojolRef}`, w, { a: 'c' }))
  out.push(rule(w))
  for (const e of t.entries) {
    const [head, ...rest] = entryLines(e)
    out.push(...text(head, w, { b: true }))
    for (const line of rest) out.push(...indent(text(line, w - 2)))
  }
  out.push(rule(w))
  const tail = `${receiptDateTime(t.createdAt)} | Kasir ${t.cashier}${t.receiptNumber != null ? ` | No. ${t.receiptNumber}` : ''}`
  out.push(...text(tail, w, { a: 'c' }))
  return out
}

/** "Cetak uji": the store's name, the printer's name and paper, and a ruler the owner can check the width against. */
export function testSlip(storeName: string, printerName: string, paper: Paper): SlipLine[] {
  const w = paperChars(paper)
  return [
    ...text(storeName || 'Cetak uji', w, { a: 'c', b: true }),
    ...text('Cetak uji berhasil', w, { a: 'c', b: true }),
    rule(w),
    ...pair('Printer', printerName, w),
    ...pair('Kertas', `${paper} mm`, w),
    { t: '1234567890'.repeat(5).slice(0, w) },
    rule(w),
  ]
}
