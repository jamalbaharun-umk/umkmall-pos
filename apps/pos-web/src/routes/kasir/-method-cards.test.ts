import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MethodCards, METHOD_LOOK } from './-method-cards'

const methods = [
  { id: 'a', name: 'Tunai', kind: 'cash' as const },
  { id: 'b', name: 'Kasbon', kind: 'credit' as const },
]

describe('MethodCards', () => {
  it('is one radio group named for the sheet, each radio named by the method alone and described by its line', () => {
    const html = renderToStaticMarkup(createElement(MethodCards, { methods, value: 'a', onChange: () => {} }))
    expect(html).toContain('role="radiogroup" aria-label="Metode pembayaran"')
    expect(html).toContain('aria-label="Tunai" aria-describedby="method-hint-a"')
    expect(html).toContain('id="method-hint-b"')
    expect(html.match(/type="radio"/g)).toHaveLength(2)
  })
  it('checks only the chosen method', () => {
    const html = renderToStaticMarkup(createElement(MethodCards, { methods, value: 'b', onChange: () => {} }))
    expect(html.match(/checked=""/g)).toHaveLength(1)
    expect(html.indexOf('checked=""')).toBeGreaterThan(html.indexOf('aria-label="Kasbon"'))
  })
  it('has a line for every kind', () => {
    for (const k of ['cash', 'debit', 'wallet', 'online', 'credit'] as const) expect(METHOD_LOOK[k].hint.length).toBeGreaterThan(0)
  })
})
