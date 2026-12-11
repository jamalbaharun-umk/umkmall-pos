import { Icon } from '@lapak/ui'
import type { ComponentProps } from 'react'
import type { PaymentMethod } from './-api'

type IconName = ComponentProps<typeof Icon>['name']

/** The glyph and the one line under a method's name, by kind (the store names its methods; the kind says what it does). */
export const METHOD_LOOK: Record<PaymentMethod['kind'], { icon: IconName | null; hint: string }> = {
  // Cash is drawn as "Rp": the library's coin is a colour picture, not a line glyph.
  cash: { icon: null, hint: 'Hitung kembalian' },
  debit: { icon: 'tile-wallet', hint: 'Kartu di mesin EDC' },
  wallet: { icon: 'smartphone', hint: 'Cek uang masuk dulu' },
  online: { icon: 'grid', hint: 'QR atau nomor VA di layar' },
  credit: { icon: 'file-text', hint: 'Bayar nanti' },
}

/**
 * The way to pay, as cards (owner 2026-12-11: like the web-ordering checkout): a purple glyph tile, the method's name
 * and, from `sm`, one line on what it does; the chosen card is tinted purple with a purple ring. Native radios, so arrow
 * keys move the choice and Tab stops once; each radio is named by the method alone. Two to a row at every width, so
 * the keypad below keeps its place on a short phone.
 */
export function MethodCards({
  methods,
  value,
  onChange,
  disabled,
  className = '',
}: {
  methods: PaymentMethod[]
  value: string
  onChange: (id: string) => void
  disabled?: boolean
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label="Metode pembayaran" className={`grid grid-cols-2 gap-2 ${className}`}>
      {methods.map((m) => {
        const look = METHOD_LOOK[m.kind]
        const hintId = `method-hint-${m.id}`
        return (
          <label
            key={m.id}
            data-method-card=""
            className={[
              'flex min-h-13 min-w-0 cursor-pointer items-center gap-2.5 rounded-[12px] border border-default-primary bg-default-primary px-2.5 py-2',
              'transition-colors motion-reduce:transition-none hover:border-default-brand',
              'has-[:checked]:border-default-brand has-[:checked]:bg-[rgb(var(--surface-weak-brand))] has-[:checked]:shadow-[inset_0_0_0_1px_rgb(var(--border-default-brand))]',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[rgb(var(--border-focus-brand))]',
              'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55',
            ].join(' ')}
          >
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[rgb(var(--surface-weak-brand))] text-[rgb(var(--text-active-brand))]"
            >
              {look.icon ? <Icon name={look.icon} size="sm" /> : <span className="text-sm font-bold">Rp</span>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 break-words font-semibold leading-tight text-default-primary">{m.name}</span>
              <span id={hintId} className="hidden truncate text-xs text-default-secondary sm:block">
                {look.hint}
              </span>
            </span>
            <input
              type="radio"
              name="pay-method"
              aria-label={m.name}
              aria-describedby={hintId}
              checked={m.id === value}
              disabled={disabled}
              onChange={() => onChange(m.id)}
              className="size-5 shrink-0 cursor-pointer accent-[rgb(var(--surface-default-brand))] focus-visible:outline-none"
            />
          </label>
        )
      })}
    </div>
  )
}
