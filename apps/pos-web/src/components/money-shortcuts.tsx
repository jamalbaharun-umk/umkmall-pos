import { Chip } from '@umkmall/ui/primitives'
import { MONEY_HINT, appendUnit, readMoney } from '@/lib/money-input'
import { rupiah } from '@/components/pos-page'

/**
 * Under a rupiah field (feature 50): "Terbaca: Rp20.000" once the text reads (so a shorthand is never a surprise),
 * the hint while the field is empty, and two chips that add "rb" or "jt" to what was typed.
 */
export function MoneyShortcuts({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const read = readMoney(value)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-default-secondary">
      {read.ok && read.value > 0 ? (
        <span role="status" className="font-semibold text-default-primary">
          Terbaca: {rupiah(read.value)}
        </span>
      ) : (
        <span>{MONEY_HINT}</span>
      )}
      <Chip className="min-h-11 min-w-11" onClick={() => onChange(appendUnit(value, 'rb'))}>rb</Chip>
      <Chip className="min-h-11 min-w-11" onClick={() => onChange(appendUnit(value, 'jt'))}>jt</Chip>
    </div>
  )
}
