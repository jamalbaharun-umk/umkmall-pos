import { useEffect, useRef, type ReactNode } from 'react'

/**
 * The sideways cue for a SCROLL_ROW: while there is more to the right, its right edge fades out (a tab half cut off
 * with nothing to say so reads as a bug). The fade goes once the row is scrolled to its end. Wrap the row; the first
 * child is the scroller (for Tabs, its tab list). A wrapper because the package's tab and segment controls take no ref.
 */
export function ScrollCue({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    // A Tabs root wraps its scrolling tab list, so the list is the scroller there (R7-a2-02).
    const row = (el?.querySelector('[role="tablist"]') ?? el?.firstElementChild) as HTMLElement | null
    if (!el || !row) return
    const update = () => {
      el.dataset.more = row.scrollLeft + row.clientWidth < row.scrollWidth - 2 ? 'true' : 'false'
    }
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
  return (
    <div
      ref={box}
      className={`min-w-0 data-[more=true]:[mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)] ${className}`}
    >
      {children}
    </div>
  )
}
