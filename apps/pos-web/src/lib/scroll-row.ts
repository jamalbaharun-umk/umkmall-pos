/**
 * A row of tabs or segments that keeps ONE line at any width (guideline: labels never wrap). Too wide for a phone, the
 * row scrolls sideways instead of wrapping; each item keeps its natural width. `[&>*]:` styles the direct children, so
 * it works on `@umkmall/ui`'s SegmentedControl and TabsList without editing the package.
 */
export const SCROLL_ROW = 'max-w-full overflow-x-auto [&>*]:shrink-0 [&>*]:grow-0 [&>*]:basis-auto [&>*]:whitespace-nowrap'
/**
 * The tab list's variant: its triggers stretch (`flex-1`) by default, so they need the reset above plus gaps. R8
 * r8-o-08: the `xsmall` trigger was 42 px tall, so every trigger is held to the 44 px tap target.
 */
export const SCROLL_TABS = `${SCROLL_ROW} gap-1 [&>*]:px-4 [&>*]:min-h-11`

/**
 * Scrolls a SCROLL_ROW sideways so its current item (`aria-current` set) is visible. Only the row moves: `block:
 * 'nearest'` leaves the page where it is. Call it after mount and whenever the current item changes.
 */
export function scrollActiveIntoView(row: HTMLElement | null): void {
  const active = row?.querySelector<HTMLElement>('[aria-current]')
  active?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
}
