import type { ReactNode } from 'react'

/**
 * The purple field at the top of a home screen (design 80, pictures 5, 5b and 11): one label, the one number the
 * screen is about, and an optional note in a deep-purple pill. It is the screen's single focal point, so a screen has
 * at most one. White on #6C3BE2 is 6.25:1 and on the pill #3B1D9B 12:1. `value` comes formatted ("Rp1.250.000").
 *
 * `bleed` is the phone shape: square top corners and 24 px bottom corners, to sit under the page header edge to edge.
 */
export type HeroProps = {
  label: string
  value: string
  note?: ReactNode
  /** A glyph before the note, drawn in the note's colour. */
  noteIcon?: ReactNode
  /** One more quiet line under the note, such as yesterday's figure. */
  detail?: ReactNode
  bleed?: boolean
  className?: string
}

export function Hero({ label, value, note, noteIcon, detail, bleed = false, className }: HeroProps) {
  return (
    <section
      aria-label={label}
      data-lapak-hero=""
      className={[
        'flex flex-col items-start gap-ds-4xs bg-[rgb(var(--surface-default-brand))] px-ds-md pb-ds-lg pt-ds-sm',
        'text-[rgb(var(--lapak-on-brand))]',
        bleed ? 'rounded-b-ds-2xl' : 'rounded-ds-xl',
        className ?? '',
      ].join(' ')}
    >
      <p className="m-0 text-ds-paragraph-mobile">{label}</p>
      <p className="m-0 text-ds-h1-mobile font-extrabold tabular-nums">{value}</p>
      {note ? (
        <p className="m-0 mt-ds-4xs inline-flex min-h-7 items-center gap-ds-3xs rounded-ds-lg bg-[rgb(var(--lapak-pill))] px-ds-xs text-[rgb(var(--lapak-on-pill))] text-ds-paragraph-mobile font-semibold">
          {noteIcon ? (
            <span aria-hidden="true" className="inline-flex">
              {noteIcon}
            </span>
          ) : null}
          {note}
        </p>
      ) : null}
      {detail ? <p className="m-0 mt-ds-4xs text-ds-body-lg-mobile">{detail}</p> : null}
    </section>
  )
}
