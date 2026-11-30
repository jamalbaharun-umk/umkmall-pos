import { Chip } from '@umkmall/ui/primitives'
import { MONEY_HINT, appendUnit } from '@/lib/money-input'

/** Under a rupiah field (feature 50): the hint and two chips that add "rb" or "jt" to what was typed. */
export function MoneyShortcuts({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-default-secondary">
      <span>{MONEY_HINT}</span>
      <Chip onClick={() => onChange(appendUnit(value, 'rb'))}>rb</Chip>
      <Chip onClick={() => onChange(appendUnit(value, 'jt'))}>jt</Chip>
    </div>
  )
}
