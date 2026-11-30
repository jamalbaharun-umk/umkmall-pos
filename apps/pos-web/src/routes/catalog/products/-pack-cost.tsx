import { Button, TextField } from '@umkmall/ui/primitives'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { formatMoneyInput, moneyValue } from '@/lib/money-input'
import { costPerUnit, formatRp } from './-helpers'

/**
 * a6-20, a7-16 "Harga dus / isi": goods are often bought by the dus, karung or rak. The owner types what the pack cost
 * and how many base units it holds; one tap puts the cost of one unit into Harga modal.
 */
export function PackCostHelper({ unit, onUse }: { unit: string; onUse: (costPerUnit: number) => void }) {
  const [open, setOpen] = useState(false)
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState('')
  const base = unit.trim() || 'satuan'
  const each = costPerUnit(moneyValue(price), Number(qty))
  if (!open)
    return (
      <Button type="text" color="primary" size="small" width="auto" className="self-start" onClick={() => setOpen(true)}>
        Beli per dus? Hitung dari harga dus
      </Button>
    )
  return (
    <div className="flex flex-col gap-3 rounded-[12px] border border-border-light p-3">
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Harga 1 dus"
          prefix="Rp"
          size="small"
          inputMode="text"
          value={price}
          onChange={(e) => setPrice(formatMoneyInput(e.target.value, price))}
        />
        <TextField
          label={`Isi (${base})`}
          size="small"
          inputMode="numeric"
          value={qty}
          onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))}
        />
      </div>
      <p className="text-sm text-default-secondary">
        {each === null ? `Isi harga dus dan jumlah ${base} di dalamnya.` : `Modal per ${base}: ${formatRp(each)}`}
      </p>
      <ActionRow align="start">
        <Button type="text" color="light" size="small" width="auto" onClick={() => setOpen(false)}>
          Tutup
        </Button>
        <Button
          type="outline"
          color="primary"
          size="small"
          width="auto"
          disabled={each === null}
          onClick={() => {
            if (each === null) return
            onUse(each)
            setOpen(false)
          }}
        >
          Pakai sebagai harga modal
        </Button>
      </ActionRow>
    </div>
  )
}
