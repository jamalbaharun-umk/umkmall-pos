// UMK-2385 design 78: printing a sale inside the Android app. The receipt goes to every receipt printer (the drawer
// opens only on a cash sale's first print, never on a reprint); each kitchen ticket goes to its station's printers and
// is reported printed once one of them printed it. A failed print never touches the sale.
import { showError } from '../../lib/feedback'
import { appInfo, printErrorText, printSlip, receiptPrinters, stationPrinters, type NativePrinter } from '../../lib/native-printer'
import { loadKitchenTickets, loadReceipt, markTicketPrinted } from './-api'
import { printKind, type KitchenTicket } from './-kitchen-ticket'
import { receiptSlip, ticketSlip, type SlipReceipt } from './-slips'

/** The printers of this device, or null outside the app (the page then uses the browser's print dialog). */
export function appPrinters(): NativePrinter[] | null {
  return appInfo()?.printers ?? null
}

/** Prints the receipt; null when the device has no receipt printer. Answers the words of each failed printer. */
export async function printReceipt(r: SlipReceipt, opts: { drawer: boolean }): Promise<string[] | null> {
  const targets = receiptPrinters(appPrinters() ?? [])
  if (!targets.length) return null
  const results = await Promise.all(
    targets.map((p) => printSlip({ printerId: p.id, lines: receiptSlip(r, p.paper), drawer: opts.drawer && p.drawer })),
  )
  return results.flatMap((res, i) => (res.ok ? [] : [printErrorText(targets[i].name, res.error)]))
}

export type TicketOutcome = { stationId: string; printed: boolean; reported: boolean; problem?: string }

/** Prints each ticket that is due on its station's printers and reports the printed ones to pos-api. */
export async function printTickets(saleId: string, tickets: KitchenTicket[]): Promise<TicketOutcome[] | null> {
  const printers = appPrinters() ?? []
  if (!receiptPrinters(printers).length && !printers.some((p) => p.stations.length)) return null
  return Promise.all(
    tickets.flatMap((t) => {
      const kind = printKind(t)
      if (!kind) return []
      return [
        (async (): Promise<TicketOutcome> => {
          const targets = stationPrinters(printers, t.stationId)
          if (!targets.length) return { stationId: t.stationId, printed: false, reported: false, problem: `Tiket ${t.stationName} belum punya printer.` }
          const results = await Promise.all(targets.map((p) => printSlip({ printerId: p.id, lines: ticketSlip(t, p.paper) })))
          const i = results.findIndex((r) => !r.ok)
          const printed = results.some((r) => r.ok)
          const failed = results[i]
          const problem = failed && !failed.ok ? printErrorText(targets[i].name, failed.error) : undefined
          const reported = printed && (await markTicketPrinted({ data: { saleId, stationId: t.stationId, kind } }).catch(() => false))
          return { stationId: t.stationId, printed, reported, problem }
        })(),
      ]
    }),
  )
}

/**
 * Right after a sale is paid in the app: the receipt (drawer for cash) and, with Mode restoran's tickets on, the
 * kitchen tickets. Answers what the cashier needs to know: null when nothing was printed here (no app or no printer),
 * else the problems (empty when all printed).
 */
export async function printPaidSale(saleId: string, opts: { cash: boolean; kitchen: boolean }): Promise<string[] | null> {
  if (!appPrinters()?.length) return null
  const receipt = await loadReceipt({ data: saleId }).catch(() => null)
  const problems: string[] = []
  if (!receipt) problems.push('Struk belum bisa dimuat untuk dicetak. Ketuk Cetak struk untuk mencoba lagi.')
  else problems.push(...((await printReceipt(receipt, { drawer: opts.cash })) ?? []))
  if (opts.kitchen) {
    const res = await loadKitchenTickets({ data: saleId }).catch(() => null)
    if (res?.ok && res.data.enabled) {
      const out = (await printTickets(saleId, res.data.tickets)) ?? []
      problems.push(...out.flatMap((o) => (o.problem ? [o.problem] : [])))
    }
  }
  return problems
}

/** The error dialog for a print that did not go out: which printer and why, that the sale is kept, and "Coba lagi". */
export function showPrintProblems(title: string, problems: string[], retry: () => void) {
  showError(null, { action: 'mencetak', title, retry }, () => ({
    what: problems.join(' '),
    todo: 'Penjualan tetap tersimpan. Perbaiki printernya, lalu coba lagi.',
    code: 'PRINTER',
    primary: 'retry',
  }))
}
