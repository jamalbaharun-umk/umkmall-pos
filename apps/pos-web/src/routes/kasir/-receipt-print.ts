// R7-a2-04 / a2-11: the receipt prints before the page's script has loaded. On a slow phone the receipt shows from the
// server long before React is ready, so a tiny inline script gives the print button its handler and, with `print=1`,
// opens the print dialog at once. React sets the same handler after a client-side visit (the script does not run then).

export const PRINT_BUTTON_ID = 'cetak-struk'

/** Marks a printed receipt on `window`, so the inline script and the page's effect never print it twice. */
const PRINTED_FLAG = '__posReceiptPrinted'

/** Prints this receipt unless it was already printed on this page load. */
export function printOnce(id: string, w: Window & { [PRINTED_FLAG]?: string } = window): boolean {
  if (w[PRINTED_FLAG] === id) return false
  w[PRINTED_FLAG] = id
  w.print()
  return true
}

/**
 * Inside the Android app (design 78) the script stands back: the page prints to the app's printers once React runs.
 *
 * The inline script, run where it sits (after the button). It holds no data from the page: the receipt id comes from
 * the address, and only a `print=1` search parameter triggers printing.
 */
export const PRINT_NOW_SCRIPT = `(function(){var b=document.getElementById('${PRINT_BUTTON_ID}');if(b)b.onclick=function(){window.print()};if(window.TokolioPrinter)return;var u=new URL(location.href);if(u.searchParams.get('print')!=='1')return;var id=u.pathname.split('/').pop();u.searchParams.delete('print');history.replaceState(history.state,'',u.pathname+u.search+u.hash);if(window.${PRINTED_FLAG}===id)return;window.${PRINTED_FLAG}=id;window.print()})()`
