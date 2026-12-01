/**
 * a8-13: a horizontal bar chart of `@umkmall/ui` gives its labels at most a third of the card (about 12 characters on
 * a phone) and cuts the rest ("a7 Kopi susu…"); its hover title does not help on a touch screen. When a name would not
 * fit, the bars are labelled by rank ("1", "2", …) and the full names are listed under the chart, wrapped, never cut.
 */
export const CHART_LABEL_CHARS = 12

/**
 * R10 a8-04: since the bar labels wrap to two lines (PR 207), a name up to this long stays on its bar, even at 360 px
 * (two lines of about 16 characters). Only a longer one falls back to the ranked list.
 */
export const CHART_LABEL_TWO_LINES = 28

export type RankedNames = { labels: string[]; legend: string[] | null }

export function rankedNames(names: string[], max = CHART_LABEL_CHARS): RankedNames {
  if (names.every((n) => n.length <= max)) return { labels: names, legend: null }
  return { labels: names.map((_, i) => String(i + 1)), legend: names }
}
