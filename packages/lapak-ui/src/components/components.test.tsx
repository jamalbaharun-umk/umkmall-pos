import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Hero, Highlight, QuickActions } from '.'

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
