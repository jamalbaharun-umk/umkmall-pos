import type { WriteOffReason } from '../../-api'

// a6-07 "Kurangi stok": the reasons and the form's own check, in pos-api's words.

export const WRITE_OFF_REASONS: { value: WriteOffReason; label: string }[] = [
  { value: 'damaged', label: 'Rusak' },
  { value: 'expired', label: 'Kedaluwarsa' },
  { value: 'lost', label: 'Hilang' },
  { value: 'own_use', label: 'Dipakai sendiri' },
]

export function writeOffErrors(f: { qty: string; reason: string }, onHand: number): Record<string, string> {
  const e: Record<string, string> = {}
  const text = f.qty.trim()
  const n = Number(text)
  if (text === '') e.qty = 'Isi jumlah yang dikurangi'
  else if (!/^\d+$/.test(text) || n <= 0) e.qty = 'Jumlah harus bilangan bulat lebih dari 0'
  else if (n > onHand) e.qty = `Stok hanya ${onHand}`
  if (!f.reason) e.reason = 'Pilih alasannya'
  return e
}
