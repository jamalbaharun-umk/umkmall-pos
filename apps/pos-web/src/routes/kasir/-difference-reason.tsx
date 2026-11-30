import { Chip, TextField } from '@umkmall/ui/primitives'

// Why the drawer count differs from the expected cash. The codes are pos-api's (`shifts/difference-reasons.ts`).
export const DIFFERENCE_REASONS = [
  { code: 'wrong_change', label: 'Salah kembalian' },
  { code: 'miscount', label: 'Salah hitung' },
  { code: 'unrecorded_cash_out', label: 'Uang keluar belum dicatat' },
  { code: 'unrecorded_cash_in', label: 'Uang masuk belum dicatat' },
  { code: 'other', label: 'Lainnya' },
] as const

export type ReasonCode = (typeof DIFFERENCE_REASONS)[number]['code']
export type Why = { reason: ReasonCode | null; note: string }
export const NO_REASON: Why = { reason: null, note: '' }

/** The reason is needed only when the count is off; "Lainnya" needs its words. Null when nothing is missing. */
export function reasonProblem(differs: boolean, why: Why): string | null {
  if (!differs) return null
  if (!why.reason) return 'Pilih alasan selisih'
  if (why.reason === 'other' && !why.note.trim()) return 'Tulis alasan selisihnya'
  return null
}

/** What the close sends: nothing when the count is exact. */
export const reasonPayload = (differs: boolean, why: Why) =>
  differs && why.reason
    ? { differenceReason: why.reason, ...(why.reason === 'other' ? { differenceNote: why.note.trim() } : {}) }
    : {}

export function DifferenceReason({ why, onChange, error }: { why: Why; onChange: (w: Why) => void; error?: string | null }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-bold">Kenapa uangnya tidak pas?</legend>
      <div role="group" aria-label="Alasan selisih" className="flex flex-wrap gap-2">
        {DIFFERENCE_REASONS.map((r) => (
          <Chip key={r.code} className="min-h-11" state={why.reason === r.code ? 'active' : 'default'} onClick={() => onChange({ ...why, reason: r.code })}>
            {r.label}
          </Chip>
        ))}
      </div>
      {why.reason === 'other' && (
        <TextField label="Alasan" required value={why.note} maxLength={200} onChange={(e) => onChange({ ...why, note: e.target.value })} />
      )}
      {error && (
        <p role="alert" className="text-sm text-default-error">
          {error}
        </p>
      )}
    </fieldset>
  )
}
