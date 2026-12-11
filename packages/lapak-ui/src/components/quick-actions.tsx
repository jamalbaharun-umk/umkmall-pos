import type { ElementType, ReactNode } from 'react'

/**
 * Round shortcuts under the home field (design 80, pictures 5 and 5b): a glyph on a purple tint over a short label,
 * four to a row. The caller builds the list from `nav.ts`, filtered by the actor's permissions, so a cashier never
 * sees a shortcut to a screen they cannot open. Each item is a link (at least 64 px tall, a 44 px glyph tile).
 * Routing is the caller's: pass its link component, like the library's `TabBarItem`.
 */
export type QuickAction = { to: string; label: string; icon: ReactNode }

export type QuickActionsProps = {
  /** The navigation landmark's name, for example "Jalan pintas". */
  label: string
  items: QuickAction[]
  /** Renders each item; receives `href`, `className` and the children. Defaults to a plain anchor. */
  linkComponent?: ElementType
  className?: string
}

export function QuickActions({ label, items, linkComponent: Link = 'a', className }: QuickActionsProps) {
  if (items.length === 0) return null
  return (
    <nav aria-label={label} data-lapak-quick-actions="" className={className}>
      <ul className="m-0 grid list-none grid-cols-4 gap-ds-2xs p-0">
        {items.map((item) => (
          <li key={item.to} className="min-w-0">
            <Link
              href={item.to}
              className={[
                'flex min-h-16 cursor-pointer flex-col items-center gap-ds-4xs rounded-ds-lg text-center no-underline',
                'text-ds-body-lg-mobile text-[rgb(var(--text-default-primary))]',
                'hover:text-[rgb(var(--text-default-brand))] active:opacity-80',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--border-focus-brand))]',
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className="flex size-11 items-center justify-center rounded-ds-lg bg-[rgb(var(--surface-weak-brand))] text-[rgb(var(--text-active-brand))]"
              >
                {item.icon}
              </span>
              <span className="max-w-full break-words">{item.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
