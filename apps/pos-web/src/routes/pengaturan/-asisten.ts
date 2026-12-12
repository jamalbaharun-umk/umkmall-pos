import { actionLabel, type LogRow } from './-log-helpers'

// Words of "Asisten UMKMall" (UMK-2171, design 64), kept apart from the screen so they are tested.

// V3-06 (design 67): two switches. The lists follow what the agent's tools do today (src/agent/tools.ts in pos-api).
export const READ_TITLE = 'Membaca data toko'
// Owner 2026-12-03 (g67-03): Membaca alone also sees overdue kasbon in the business alerts (count, rest and due date,
// no customer name), so the line says so.
export const READ_TEXT = 'Laporan, stok, produk, dan kasbon jatuh tempo (tanpa nama pelanggan)'
export const WRITE_TITLE = 'Mencatat dan membuat'
export const WRITE_CAN = [
  'Catat penjualan, stok masuk, dan bayar kasbon',
  'Buka sesi kasir',
  'Tambah produk, kategori, resep, dan foto produk',
  'Melihat dan menambah pelanggan, melihat kasbon',
  'Tambah pemasok',
  'Buat voucher baru, diskon paling besar 30%, dengan pratinjau dulu',
]
export const NEVER = [
  'Membatalkan struk',
  'Mengubah harga',
  'Menghapus data',
  'Mengubah voucher yang ada',
  'Mengambil uang laci',
]
// g67-11: true for a new store and for one that turned both off.
export const NEW_STORE_HINT = 'Semua saklar mati. Asisten tidak bisa membaca atau mencatat sampai Anda menyalakannya.'
export const PIN_TEXT =
  'Masukkan 6 angka PIN pemilik untuk mengizinkan asisten mencatat. Salah 5 kali berturut-turut, PIN terkunci 5 menit.'
export const WRITE_OFF_TOAST = 'Asisten berhenti mencatat. Aksi yang sedang berjalan ditolak.'
export const READ_OFF_TOAST = 'Asisten berhenti membaca dan mencatat. Aplikasi AI yang terhubung ikut diputus.'
export const WRITE_ON_TOAST = 'Asisten diizinkan mencatat'
export const READ_ON_TOAST = 'Asisten diizinkan membaca'

/** The line under the switches: what goes with what, so a switch that moves the other one never surprises. */
export function linkText(read: boolean, write: boolean): string {
  if (write)
    return 'Mematikan satu saklar langsung berlaku. Mematikan Membaca ikut mematikan Mencatat dan memutus semua aplikasi AI.'
  if (read) return 'Menyalakan Mencatat butuh PIN pemilik setiap kali. Mematikan Membaca memutus semua aplikasi AI.'
  return NEW_STORE_HINT
}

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
