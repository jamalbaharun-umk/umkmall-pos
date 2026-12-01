import { Alert } from '@umkmall/ui/primitives'
import { useEffect, useState } from 'react'

/** True while the browser says there is a network. Starts true on the server and until mounted. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine)
    sync()
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
    }
  }, [])
  return online
}

/** The words, kept apart so a test reads them. `what` is "Produk baru", "Pembelian", and so on. */
export const offlineSaveText = (what: string) =>
  `Tidak ada sinyal. ${what} belum bisa disimpan tanpa sinyal dan tidak disimpan di HP. Isian tetap di layar ini; tekan Simpan lagi setelah sinyal kembali.`

/**
 * R9 a6-04: a form that needs signal says so before the owner presses Simpan, instead of a save-style error after.
 * Sales and expenses wait on the device; products and purchases do not, and this says it plainly.
 */
export function OfflineSaveNote({ what }: { what: string }) {
  const online = useOnline()
  if (online) return null
  return (
    <div id={NOTE_ID} tabIndex={-1} className="outline-none">
      <Alert variant="warning" size="small" role="status">
        {offlineSaveText(what)}
      </Alert>
    </div>
  )
}

const NOTE_ID = 'offline-save-note'

/**
 * R10 a6-02: pressing Simpan with no signal sends nothing and raises nothing new: the one note above the buttons is
 * brought into view and focused, so a screen reader reads it again. True when the save must stop here.
 */
export function stopWhenOffline(): boolean {
  if (typeof navigator === 'undefined' || navigator.onLine) return false
  const note = document.getElementById(NOTE_ID)
  note?.scrollIntoView({ block: 'center' })
  note?.focus()
  return true
}
