import { Alert } from '@lapak/ui/primitives'
import { useEffect, useRef, useState } from 'react'
import { printPaidSale } from './-native-print'

/**
 * UMK-2385 design 78: inside the Android app a paid sale prints by itself (receipt, drawer for cash, kitchen tickets),
 * and the success dialog says how it went. Outside the app, or with no printer set up, it shows nothing and the
 * cashier prints with the buttons as before. Each sale prints once, however often the dialog renders.
 */
export function AppPrintStatus({ saleId, cash, kitchen }: { saleId?: string; cash: boolean; kitchen: boolean }) {
  const [state, setState] = useState<'idle' | 'printing' | string[]>('idle')
  const done = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!saleId || done.current === saleId) return
    done.current = saleId
    let live = true
    setState('printing')
    void printPaidSale(saleId, { cash, kitchen }).then((problems) => live && setState(problems ?? 'idle'))
    return () => {
      live = false
    }
  }, [saleId])
  if (state === 'idle') return null
  if (state === 'printing')
    return (
      <p className="text-sm text-default-secondary" role="status">
        Mencetak...
      </p>
    )
  if (!state.length)
    return (
      <p className="text-sm font-semibold text-default-success" role="status">
        {kitchen ? 'Struk dan tiket tercetak' : 'Struk tercetak'}
      </p>
    )
  return (
    <Alert variant="warning" className="w-full text-left">
      {state.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      <p>Penjualan tetap tersimpan. Ketuk tombol cetak di bawah untuk mencoba lagi.</p>
    </Alert>
  )
}
