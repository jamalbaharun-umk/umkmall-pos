import { actionLabel, type LogRow } from './-log-helpers'

// Words of "Asisten UMKMall" (UMK-2171, design 64), kept apart from the screen so they are tested.

export const AGENT_CAN = 'Asisten bisa mencatat penjualan dan stok atas perintah Anda. Tidak bisa void atau mengubah harga.'

export const AGENT_OFF_CONFIRM =
  'Asisten langsung berhenti dan tidak bisa mencatat apa pun di toko ini sampai Anda menyalakannya lagi.'

export const todayText = (count: number) => (count === 0 ? 'Belum ada aksi asisten hari ini.' : `Hari ini ${count} aksi`)

/** "14.05" in the store's timezone; the device's own when the timezone is unknown. */
export function clockOf(iso: string, timezone: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  const fmt = (timeZone?: string) =>
    new Intl.DateTimeFormat('id-ID', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  try {
    return fmt(timezone)
  } catch {
    return fmt()
  }
}

/** "Terakhir 14.05 · Catat penjualan #12": the latest action today, with its target when it has a name. */
export function lastText(row: Pick<LogRow, 'occurredAt' | 'event' | 'target'>, timezone: string): string {
  const what = [actionLabel(row.event), row.target?.label].filter(Boolean).join(' ')
  return `Terakhir ${clockOf(row.occurredAt, timezone)} · ${what}`
}
