import { Select, TextField } from '@umkmall/ui'
import type { FieldErrors } from '@/components/pos-page'
import { formatMoneyInput } from '@/lib/money-input'
import { type PackUnit, perBaseText } from './-pack'

export type PackDraft = { cost: string; qty: string; unit: PackUnit }

/**
 * R8 a7: the price of one package as it is bought, its size in a unit the owner picks (kg, ons, liter or the
 * ingredient's own), and the live "= Rp15 per gram" check under it. The size starts empty: nothing is assumed.
 */
export function PackPriceFields({
  draft,
  units,
  baseUnit,
  errors,
  required = true,
  autoFocus,
  onChange,
}: {
  draft: PackDraft
  units: PackUnit[]
  baseUnit: string
  errors: FieldErrors
  required?: boolean
  autoFocus?: boolean
  onChange: (d: PackDraft) => void
}) {
  const check = perBaseText(draft.cost, draft.qty, draft.unit, baseUnit)
  return (
    <div className="flex flex-col gap-3">
      <TextField
        label="Harga kemasan"
        prefix="Rp"
        required={required}
        inputMode="numeric"
        placeholder="15.000"
        value={draft.cost}
        error={errors.cost}
        autoFocus={autoFocus}
        onChange={(e) => onChange({ ...draft, cost: formatMoneyInput(e.target.value, draft.cost) })}
      />
      <div className={units.length > 1 ? 'grid grid-cols-[minmax(0,1fr)_7rem] items-start gap-3' : ''}>
        <TextField
          label={units.length > 1 ? 'Isi kemasan' : `Isi kemasan (${draft.unit.label})`}
          required={required}
          inputMode="decimal"
          placeholder={draft.unit.factor > 1 ? '1' : units.length > 1 ? '1000' : '30'}
          value={draft.qty}
          error={errors.perQty}
          onChange={(e) => onChange({ ...draft, qty: e.target.value })}
        />
        {units.length > 1 && (
          <Select
            label="Satuan"
            options={units.map((u) => ({ value: u.value, label: u.label }))}
            value={draft.unit.value}
            onValueChange={(v) => onChange({ ...draft, unit: units.find((u) => u.value === v) ?? draft.unit })}
          />
        )}
      </div>
      {units.length === 1 && (
        <p className="text-sm text-default-secondary">
          Tulis berapa {draft.unit.label} dalam satu kemasan yang Anda beli, misalnya satu rak telur berisi 30.
        </p>
      )}
      <p className="text-sm font-medium text-default-primary" aria-live="polite">
        {check ?? `Isi harga dan isi kemasan, lalu harga per ${baseUnit.trim() || 'satuan'} tampil di sini.`}
      </p>
    </div>
  )
}
