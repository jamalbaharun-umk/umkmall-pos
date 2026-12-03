import { Button, Dialog, Icon } from '@umkmall/ui/primitives'
import { useState } from 'react'
import { BUYER_SOURCE_LABEL, BUYER_SOURCES, rowChosen, ROW_EMPTY, toggleSource, type BuyerSource } from './-buyer-source'

/**
 * V3-08 (design 68): one folded row on the pay screen, shown only while the store asks "Catat asal pembeli". It never
 * blocks paying: the cashier may skip it, and it takes one line so "Bayar" is not pushed down.
 */
export function BuyerSourceRow({
  value,
  onChange,
  disabled,
}: {
  value: BuyerSource | null
  onChange: (s: BuyerSource | null) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {value ? (
        <div className="flex min-h-11 items-center justify-between gap-2 rounded-[12px] border border-default-primary pl-3">
          <button
            type="button"
            className="min-h-11 flex-1 text-left text-sm text-default-primary"
            disabled={disabled}
            onClick={() => setOpen(true)}
          >
            {rowChosen(value)}
          </button>
          <Button
            type="text"
            color="light"
            iconOnly
            width="auto"
            className="h-11 w-11"
            aria-label="Hapus asal pembeli"
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            <Icon name="x" size="md" aria-hidden />
          </Button>
        </div>
      ) : (
        <button
          type="button"
          className="flex min-h-11 w-full items-center justify-between rounded-[12px] border border-default-primary px-3 text-left text-sm text-default-secondary"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <span>{ROW_EMPTY}</span>
          <Icon name="chevron-right" size="md" aria-hidden />
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen} title="Pembeli tahu dari" size="small" centered>
        <div className="flex flex-col gap-2 px-6 pt-2 pb-6">
          <div role="radiogroup" aria-label="Pembeli tahu dari" className="flex flex-col gap-2">
            {BUYER_SOURCES.map((s) => {
              const on = value === s
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={`flex min-h-11 items-center justify-between rounded-[12px] border px-3 text-left text-sm ${
                    on ? 'border-default-brand font-medium text-default-brand' : 'border-default-primary text-default-primary'
                  }`}
                  onClick={() => {
                    onChange(toggleSource(value, s))
                    setOpen(false)
                  }}
                >
                  <span>{BUYER_SOURCE_LABEL[s]}</span>
                  {on && <Icon name="check" size="md" aria-hidden />}
                </button>
              )
            })}
          </div>
          <p className="text-xs text-default-secondary">Pilih satu atau lewati.</p>
          <Button type="outline" color="light" width="auto" onClick={() => setOpen(false)}>
            Lewati
          </Button>
        </div>
      </Dialog>
    </>
  )
}
