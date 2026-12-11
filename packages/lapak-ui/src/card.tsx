import { forwardRef } from 'react'
import { Card as LibraryCard, type CardProps } from '@umkmall/ui/compositions'

/**
 * The library Card with Lapak's corner (design 80: "kartu 16"): `rounded` defaults to `md` (16 px) instead of the
 * library's 24, which Lapak keeps for bottom sheets. Exported by name from the entry points, so it shadows the
 * library's Card that `export *` brings; every other prop is the library's.
 */
export const Card = forwardRef<HTMLDivElement, CardProps>(function Card({ rounded = 'md', ...props }, ref) {
  return <LibraryCard ref={ref} rounded={rounded} {...props} />
})
