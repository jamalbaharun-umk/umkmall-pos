import type { ReactNode } from 'react'

/**
 * The yellow highlight (design 80 "Sorotan"): the one thing on a screen the owner should act on now, such as kasbon
 * due tomorrow or stock running out. Never an advert, a tip or a target that does not exist yet, and at most one per
 * screen, so the yellow keeps meaning "act". Ink on #FFC400 is 11:1. `action` is an optional link or button.
 */
export type HighlightProps = {
  title: string
  children?: ReactNode
  action?: ReactNode
  className?: string
}

export function Highlight({ title, children, action, className }: HighlightProps) {
  return (
    <section
      aria-label={title}
      data-lapak-highlight=""
      className={[
        'flex flex-col gap-ds-4xs rounded-ds-xl bg-[rgb(var(--lapak-accent))] px-ds-sm py-ds-xs',
        'text-ds-paragraph-mobile text-[rgb(var(--lapak-on-accent))]',
        className ?? '',
      ].join(' ')}
    >
      <p className="m-0 font-bold">{title}</p>
      {children ? <div>{children}</div> : null}
      {action ? <div className="mt-ds-4xs">{action}</div> : null}
    </section>
  )
}
