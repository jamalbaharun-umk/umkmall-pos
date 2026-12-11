import { useEffect, useState } from 'react'
import { NO_MENU_OPTIONS } from './-menu-options'
import { loadTillResto, type TillResto } from './-till-resto-api'

// UMK-2385: the till's copy of Mode restoran and the menu choices. Kept on the device (it is small) so a till that
// opens without signal still asks for the same choices; refreshed every time the till opens with signal.

const KEY = 'pos.kasir.resto'
export const RESTO_OFF: TillResto = {
  settings: {
    enabled: false,
    menuOptions: true,
    lineNotes: true,
    orderTypes: true,
    bundles: true,
    kitchenTickets: true,
    queueNumbers: true,
    dineIn: true,
    takeaway: true,
    ojol: true,
    defaultOrderType: 'dine_in',
  },
  menu: NO_MENU_OPTIONS,
}

function readKept(): TillResto | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as TillResto | null
    return v && typeof v.settings?.enabled === 'boolean' && Array.isArray(v.menu?.groups) ? v : null
  } catch {
    return null
  }
}

export function useTillResto(): TillResto {
  const [resto, setResto] = useState<TillResto>(RESTO_OFF)
  useEffect(() => {
    const kept = readKept()
    if (kept) setResto(kept)
    let live = true
    loadTillResto()
      .then((r) => {
        if (!live || !r) return
        setResto(r)
        try {
          localStorage.setItem(KEY, JSON.stringify(r))
        } catch {
          // storage full or blocked: the till asks pos-api again next time
        }
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return resto
}

/** The switches as the till uses them: a feature counts only while the mode itself is on. */
export const tillFeatures = (r: TillResto) => ({
  options: r.settings.enabled && r.settings.menuOptions,
  notes: r.settings.enabled && r.settings.lineNotes,
  // UMK-2385 design 77: the success dialog offers "Cetak tiket dapur".
  kitchen: r.settings.enabled && r.settings.kitchenTickets,
  // Design 77: pakets show at the till only while Paket is on; their data stays.
  bundles: r.settings.enabled && r.settings.bundles,
})
