import { Link } from '@tanstack/react-router'
import { Card } from '@umkmall/ui'
import { Icon } from '@umkmall/ui/primitives'
import type { ReactNode } from 'react'

// UMK-2159/2160, design 58: a wide table is a list of cards on a phone. The two or three values a decision needs sit
// on the card without scrolling sideways; the buttons that matter stay visible. Desktop keeps the table
// (`WideTable`), with the same rows.

/** The table, from `lg` up: at tablet width the sidebar leaves a table too little room (it ran under the buttons at 800 px). */
export function WideTable({ children }: { children: ReactNode }) {
  return <div className="hidden lg:block">{children}</div>
}

/** The cards, below `lg`. */
export function CardList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex flex-col gap-3 p-3 lg:hidden">
      {children}
    </ul>
  )
}

export type Fact = { label: string; value: ReactNode }

/** One row as a card: a title, up to a few labelled values, an optional status line and the actions. */
export function MobileCard({
  title,
  subtitle,
  to,
  facts,
  status,
  actions,
}: {
  title: ReactNode
  subtitle?: ReactNode
  /** Makes the title a link to the row's own page. */
  to?: { to: string; params?: Record<string, string> }
  facts: Fact[]
  status?: ReactNode
  actions?: ReactNode
}) {
  const head = <span className="font-semibold text-default-primary">{title}</span>
  return (
    <li>
      <Card variant="outlined" padding="medium" className={`relative flex flex-col gap-2 ${to ? 'hover:border-default-brand' : ''}`}>
        <div className="min-w-0">
          {to ? (
            // R9-a4-02: the whole card opens the row (the link stretches over it), with a chevron as the cue.
            <Link
              to={to.to}
              params={to.params}
              className="flex min-h-11 items-center justify-between gap-2 after:absolute after:inset-0 after:content-[''] hover:underline"
            >
              {head}
              <Icon name="chevron-right" className="size-5 shrink-0 text-default-secondary" aria-hidden />
            </Link>
          ) : (
            head
          )}
          {subtitle && <div className="text-sm text-default-secondary">{subtitle}</div>}
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-xs text-default-secondary">{f.label}</dt>
              <dd className="font-semibold text-default-primary">{f.value}</dd>
            </div>
          ))}
        </dl>
        {status && <div className="flex flex-wrap gap-1">{status}</div>}
        {actions && <div className="relative z-10 flex flex-col gap-2">{actions}</div>}
      </Card>
    </li>
  )
}
