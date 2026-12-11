import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CartBar, Hero, Highlight, MenuTile, QuickActions } from '.'

describe('Hero', () => {
  it('names its region by the label and shows the value', () => {
    const html = renderToStaticMarkup(<Hero label="Hasil jualan hari ini" value="Rp1.250.000" />)
    expect(html).toContain('aria-label="Hasil jualan hari ini"')
    expect(html).toContain('Rp1.250.000')
    expect(html).toContain('rounded-ds-xl')
  })
  it('draws the note pill only with a note, its icon hidden from readers', () => {
    expect(renderToStaticMarkup(<Hero label="a" value="b" />)).not.toContain('lapak-pill')
    const html = renderToStaticMarkup(<Hero label="a" value="b" note="12 struk" noteIcon={<svg />} bleed />)
    expect(html).toContain('lapak-pill')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('rounded-b-ds-2xl')
  })
  it('adds the detail line only when given', () => {
    expect(renderToStaticMarkup(<Hero label="a" value="b" detail="Kemarin: Rp0" />)).toContain('Kemarin: Rp0')
  })
})

describe('Highlight', () => {
  it('is the yellow box with its title, text and action', () => {
    const html = renderToStaticMarkup(
      <Highlight title="3 kasbon jatuh tempo besok" action={<a href="/piutang">Lihat kasbon</a>}>
        Rp450.000 menunggu ditagih.
      </Highlight>,
    )
    expect(html).toContain('lapak-accent')
    expect(html).toContain('3 kasbon jatuh tempo besok')
    expect(html).toContain('Rp450.000 menunggu ditagih.')
    expect(html).toContain('href="/piutang"')
  })
})

describe('QuickActions', () => {
  const items = [
    { to: '/kasir', label: 'Jual', icon: <svg /> },
    { to: '/piutang', label: 'Kasbon', icon: <svg /> },
  ]
  it('renders one link per item inside a named navigation', () => {
    const html = renderToStaticMarkup(<QuickActions label="Jalan pintas" items={items} />)
    expect(html).toContain('<nav aria-label="Jalan pintas"')
    expect(html.match(/<a /g)).toHaveLength(2)
    expect(html).toContain('href="/kasir"')
    expect(html).toContain('min-h-16')
  })
  it('renders nothing for an empty list (a cashier with no shortcut sees no empty strip)', () => {
    expect(renderToStaticMarkup(<QuickActions label="Jalan pintas" items={[]} />)).toBe('')
  })
  it('uses the caller link component', () => {
    const Link = ({ href, children }: { href: string; children: React.ReactNode }) => <b data-to={href}>{children}</b>
    const html = renderToStaticMarkup(<QuickActions label="x" items={items} linkComponent={Link} />)
    expect(html).toContain('data-to="/piutang"')
  })
})

describe('MenuTile', () => {
  const base = { name: 'Es Kopi Susu', price: 'Rp18.000', label: 'Tambah Es Kopi Susu', onClick: () => {} }
  it('puts the name before the bold purple price and names the button', () => {
    const html = renderToStaticMarkup(<MenuTile {...base} priceNote="/ gelas" />)
    expect(html.indexOf('Es Kopi Susu</span>')).toBeLessThan(html.indexOf('Rp18.000'))
    expect(html).toContain('aria-label="Tambah Es Kopi Susu"')
    expect(html).toContain('font-bold text-[rgb(var(--text-default-brand))]')
    expect(html).toContain('/ gelas')
    expect(html).toContain('rounded-[16px]')
    expect(html).toContain('lapak-shadow-tap')
  })
  it('shows the cart count only above zero, through the given badge', () => {
    const badge = (n: number) => <b>{`x${n}`}</b>
    expect(renderToStaticMarkup(<MenuTile {...base} count={0} countBadge={badge} />)).not.toContain('x0')
    expect(renderToStaticMarkup(<MenuTile {...base} count={2} countBadge={badge} />)).toContain('x2')
  })
  it('dims a sold out tile and marks a blocked one unavailable', () => {
    expect(renderToStaticMarkup(<MenuTile {...base} dimmed />)).toContain('opacity-55')
    const blocked = renderToStaticMarkup(<MenuTile {...base} blocked />)
    expect(blocked).toContain('aria-disabled="true"')
    expect(blocked).toContain('surface-default-secondary')
    expect(renderToStaticMarkup(<MenuTile {...base} />)).not.toContain('aria-disabled')
  })
})

describe('CartBar', () => {
  it('is one purple bar with the count on the left and the pay amount on the right', () => {
    const html = renderToStaticMarkup(
      <CartBar items="2 item" itemsLabel="Lihat pesanan, 2 item" onItems={() => {}} pay="Bayar Rp38.000" onPay={() => {}} />,
    )
    expect(html).toContain('surface-default-brand')
    expect(html).toContain('lapak-on-brand')
    expect(html.indexOf('2 item')).toBeLessThan(html.indexOf('Bayar Rp38.000'))
    expect(html).toContain('aria-label="Lihat pesanan, 2 item"')
    expect(html).toContain('min-h-13')
  })
  it('disables only the pay half', () => {
    const html = renderToStaticMarkup(<CartBar items="1 item" onItems={() => {}} pay="Bayar Rp5.000" onPay={() => {}} payDisabled />)
    expect(html.match(/disabled=""/g)).toHaveLength(1)
  })
})

describe('Card', () => {
  it('has the 16 px card corner unless told otherwise', async () => {
    const { Card } = await import('../card')
    expect(renderToStaticMarkup(<Card>x</Card>)).toContain('rounded-ds-xl')
    expect(renderToStaticMarkup(<Card>x</Card>)).not.toContain('rounded-ds-2xl')
    expect(renderToStaticMarkup(<Card rounded="lg">x</Card>)).toContain('rounded-ds-2xl')
  })
  it('is the Card both entry points export', async () => {
    const [root, compositions, own] = await Promise.all([import('..'), import('../compositions'), import('../card')])
    expect(root.Card).toBe(own.Card)
    expect(compositions.Card).toBe(own.Card)
  }, 30_000) // a cold import of the whole library entry takes seconds when turbo runs every package at once
})
