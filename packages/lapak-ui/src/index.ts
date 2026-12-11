/**
 * @lapak/ui: the POS design system (design 80 "Lapak"). It wraps @umkmall/ui (packages/ui, a vendored copy that is
 * never edited here): the same components, restyled by `tokens.css`, plus the POS's own components in
 * `src/components`. Screens import from `@lapak/ui` and its subpaths, never from `@umkmall/ui`.
 */
export * from '@umkmall/ui'
export * from './components'

export { Card } from './card'
