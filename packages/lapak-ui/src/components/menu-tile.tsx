import type { ReactNode } from 'react'

/**
 * A product card at the till (design 80, picture 6): a rounded 16 px card (an explicit 16 px: the library sets `--radius-2xl` without a unit, so `rounded-2xl` draws square) with the name first and the price in bold
 * purple, so the cashier reads "what" then "how much". The soft shadow marks it as something to tap; no other card on
 * the till has one. `details` holds the small lines under the price (category, stock); `count` is how many are in the
 * cart already. A dimmed tile (sold out) still answers a tap, so the caller can explain; a `blocked` one also greys
 * its plus and tells assistive tech it is unavailable.
 */
export type MenuTileProps = {
  name: string
  price: string
  /** After the price, quieter, for example "/ kg". */
  priceNote?: string
  details?: ReactNode
  count?: number
  dimmed?: boolean
  blocked?: boolean
  /** The button's accessible name, for example "Tambah Es Kopi Susu". */
  label: string
  onClick: () => void
  /** The cart count's badge; the caller passes the library Badge so the tile stays free of it. */
  countBadge?: (count: number) => ReactNode
}

export function MenuTile({ name, price, priceNote, details, count = 0, dimmed, blocked, label, onClick, countBadge }: MenuTileProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={blocked || undefined}
      onClick={onClick}
      data-lapak-menu-tile=""
      className={[
        'flex h-full min-h-32 w-full cursor-pointer flex-col gap-ds-4xs rounded-[16px] border p-ds-xs text-left shadow-[var(--lapak-shadow-tap)] transition',
        'border-[rgb(var(--border-default-primary))] bg-[rgb(var(--surface-default-primary))]',
        'hover:border-[rgb(var(--border-default-brand))] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--border-focus-brand))]',
        dimmed ? 'opacity-55' : '',
      ].join(' ')}
    >
      <span className="line-clamp-2 font-semibold text-[rgb(var(--text-default-primary))]">{name}</span>
      <span className="font-bold text-[rgb(var(--text-default-brand))]">
        {price}
        {priceNote ? <span className="font-normal text-[rgb(var(--text-default-secondary))]"> {priceNote}</span> : null}
      </span>
      {details}
      <span className="mt-auto flex items-center justify-between pt-ds-2xs">
        <span
          aria-hidden="true"
          className={[
            'inline-flex size-8 items-center justify-center rounded-lg',
            blocked
              ? 'bg-[rgb(var(--surface-default-secondary))] text-[rgb(var(--text-default-secondary))]'
              : 'bg-[rgb(var(--surface-default-brand))] text-[rgb(var(--lapak-on-brand))]',
          ].join(' ')}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </span>
        {count > 0 && countBadge ? countBadge(count) : null}
      </span>
    </button>
  )
}
