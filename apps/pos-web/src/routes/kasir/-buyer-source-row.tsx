import { Button, Dialog, Icon } from '@umkmall/ui/primitives'
import { useRef, useState, type KeyboardEvent } from 'react'
import { BUYER_SOURCE_LABEL, BUYER_SOURCES, rowChosen, ROW_EMPTY, toggleSource, type BuyerSource } from './-buyer-source'

/**
 * V3-08 (design 68): one folded row on the pay screen, shown only while the store asks "Catat asal pembeli". It never
 * blocks paying: the cashier may skip it, and it takes one line so "Bayar" is not pushed down.
 */
export function BuyerSourceRow({
  value,
  onChange,
  disabled,
  onChosen,
}: {
  value: BuyerSource | null
  onChange: (s: BuyerSource | null) => void
  disabled?: boolean
  /** g68f-03: after a source is picked, the next keystrokes belong to the amount; the sheet moves focus there. */
  onChosen?: () => void
}) {
  const [open, setOpen] = useState(false)
  const row = useRef<HTMLButtonElement>(null)
  const group = useRef<HTMLDivElement>(null)
  // g68-06: after a choice, focus goes back to the row (whichever form it now has), never to the page body.
  const close = () => {
    setOpen(false)
    window.setTimeout(() => row.current?.focus(), 0)
  }
  // g68-06: a radio group moves with the arrow keys.
  const onKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const radios = Array.from(group.current?.querySelectorAll<HTMLButtonElement>('[role=radio]') ?? [])
    const at = radios.indexOf(document.activeElement as HTMLButtonElement)
    radios[(at + step + radios.length) % radios.length]?.focus()
  }
  const tabStop = value ?? BUYER_SOURCES[0]
  return (
    <>
      {value ? (
        <div className="flex min-h-11 items-center justify-between gap-2 rounded-[12px] border border-default-primary pl-3">
          <button
            ref={row}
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
            onClick={() => {
              onChange(null)
              window.setTimeout(() => row.current?.focus(), 0)
            }}
          >
            <Icon name="x" size="md" aria-hidden />
          </Button>
        </div>
      ) : (
        <button
          ref={row}
          type="button"
          className="flex min-h-11 w-full items-center justify-between rounded-[12px] border border-default-primary px-3 text-left text-sm text-default-secondary"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <span>{ROW_EMPTY}</span>
          <Icon name="chevron-right" size="md" aria-hidden />
        </button>
      )}
      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())} title="Pembeli tahu dari" size="small" centered>
        <div className="flex flex-col gap-2 px-6 pt-2 pb-6">
          <div ref={group} role="radiogroup" aria-label="Pembeli tahu dari" className="flex flex-col gap-2" onKeyDown={onKeys}>
            {BUYER_SOURCES.map((s) => {
              const on = value === s
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={s === tabStop ? 0 : -1}
                  // g68-07: label left, check right, like the row it opens from.
                  className={`flex min-h-11 w-full items-center justify-between! gap-3 rounded-[12px] border px-3 text-left text-sm ${
                    on ? 'border-default-brand font-medium text-default-brand' : 'border-default-primary text-default-primary'
                  }`}
                  onClick={() => {
                    onChange(toggleSource(value, s))
                    if (!onChosen) return close()
                    setOpen(false)
                    window.setTimeout(onChosen, 0)
                  }}
                >
                  <span className="flex-1 text-left">{BUYER_SOURCE_LABEL[s]}</span>
                  {on && <Icon name="check" size="md" aria-hidden />}
                </button>
              )
            })}
          </div>
          <p className="text-xs text-default-secondary">Pilih satu atau lewati.</p>
          {/* g68-08: "Lewati" means no answer, so it clears a source picked before. */}
          <Button
            type="outline"
            color="light"
            width="auto"
            onClick={() => {
              onChange(null)
              close()
            }}
          >
            Lewati
          </Button>
        </div>
      </Dialog>
    </>
  )
}
