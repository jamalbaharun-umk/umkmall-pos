import { Button, Icon } from '@umkmall/ui/primitives'
import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * The sideways cue for a SCROLL_ROW: while there is more to the right, its right edge fades out and a "more" button
 * sits there (R8-01: a fade alone was missed; a tab half cut off with nothing to say so reads as a bug). The button
 * scrolls the row on; both go once the row is scrolled to its end. Wrap the row; the first child is the scroller (for
 * Tabs, its tab list). A wrapper because the package's tab and segment controls take no ref. While the button shows,
 * the wrapper keeps its width free (`pr-11`, the 44 px button), so it never sits over a label such as "Habis (0)"
 * (g68M2-02).
 */
export function ScrollCue({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = box.current
    // A Tabs root wraps its scrolling tab list, so the list is the scroller there (R7-a2-02).
    const row = (el?.querySelector('[role="tablist"]') ?? el?.firstElementChild) as HTMLElement | null
    if (!el || !row) return
    const update = () => setMore(row.scrollLeft + row.clientWidth < row.scrollWidth - 2)
    update()
    row.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(row)
    window.addEventListener('resize', update)
    return () => {
      row.removeEventListener('scroll', update)
      ro?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])
  const scrollOn = () => {
    const el = box.current
    const row = (el?.querySelector('[role="tablist"]') ?? el?.firstElementChild) as HTMLElement | null
    row?.scrollBy({ left: Math.max(120, row.clientWidth * 0.7), behavior: 'smooth' })
  }
  return (
    <div
      ref={box}
      data-more={more ? 'true' : 'false'}
      className={`relative min-w-0 data-[more=true]:pr-11 data-[more=true]:[&>:first-child]:[mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)] ${className}`}
    >
      {children}
      {more && (
        <div className="absolute inset-y-0 right-0 flex items-center print:hidden">
          <Button type="text" color="primary" size="small" iconOnly aria-label="Lihat lainnya" onClick={scrollOn}>
            <Icon name="chevron-right" className="size-4" aria-hidden />
          </Button>
        </div>
      )}
    </div>
  )
}
