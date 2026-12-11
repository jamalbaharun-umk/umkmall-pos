/**
 * The purple cart bar at the bottom of the till on a phone (design 80, picture 6): one full-width 16 px bar, the
 * item count on the left and "Bayar Rp…" on the right. It is two buttons in one bar, like a keypad row, not an action
 * pair: the count shows the order (on a phone the cart sits below the products) and the amount opens payment. Both
 * are at least 52 px tall; white on #6C3BE2 is 6.25:1. A disabled pay keeps the bar and dims only its own half.
 */
export type CartBarProps = {
  /** For example "3 item". */
  items: string
  /** The count's accessible name, for example "Lihat pesanan, 3 item". */
  itemsLabel?: string
  onItems: () => void
  /** For example "Bayar Rp38.000". */
  pay: string
  onPay: () => void
  payDisabled?: boolean
  className?: string
}

const HALF =
  'flex min-h-13 cursor-pointer items-center border-0 bg-transparent px-ds-sm font-bold text-inherit ' +
  'focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[rgb(var(--lapak-on-brand))] ' +
  'disabled:cursor-not-allowed disabled:opacity-55'

export function CartBar({ items, itemsLabel, onItems, pay, onPay, payDisabled, className }: CartBarProps) {
  return (
    <div
      data-lapak-cart-bar=""
      className={[
        'flex items-stretch overflow-hidden rounded-[16px] bg-[rgb(var(--surface-default-brand))] text-ds-body-lg-mobile text-[rgb(var(--lapak-on-brand))]',
        className ?? '',
      ].join(' ')}
    >
      <button type="button" aria-label={itemsLabel} onClick={onItems} className={`${HALF} shrink-0 whitespace-nowrap hover:underline`}>
        {items}
      </button>
      <span aria-hidden="true" className="my-ds-xs w-px shrink-0 bg-[rgb(var(--lapak-on-brand))] opacity-40" />
      <button type="button" onClick={onPay} disabled={payDisabled} className={`${HALF} min-w-0 flex-1 justify-end whitespace-nowrap enabled:hover:underline`}>
        {pay}
      </button>
    </div>
  )
}
