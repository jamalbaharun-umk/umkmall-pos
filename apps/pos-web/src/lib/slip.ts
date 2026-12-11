// UMK-2385 design 78: a thermal slip as fixed-width text lines. pos-web lays the slip out for the printer's paper
// (32 characters on 58 mm, 48 on 80 mm) and the Android app only styles and sends each line (ESC/POS), so the layout
// is tested here and the app stays small. Pure: no React, no bridge.

export type SlipAlign = 'l' | 'c' | 'r'
/** One printed line: its text (never wider than the paper), alignment, bold, and `s: 2` for double width and height. */
export type SlipLine = { t: string; a?: SlipAlign; b?: boolean; s?: 2 }

export type Paper = 58 | 80
export const paperChars = (paper: Paper): number => (paper === 80 ? 48 : 32)

const SWAPS: Record<string, string> = {
  '×': 'x',
  '·': '-',
  '−': '-',
  '–': '-',
  '—': '-',
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '…': '...',
  ' ': ' ',
}

/** Text a thermal printer's basic code page prints: accents dropped, known signs swapped, anything else becomes "?". */
export function printable(text: string): string {
  const swapped = [...text].map((c) => SWAPS[c] ?? c).join('')
  return swapped
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7e]/g, '?')
}

/** Breaks text into lines of at most `width`, at spaces where it can, cutting a word longer than a line. */
export function wrap(text: string, width: number): string[] {
  const words = printable(text).trim().split(/ +/).filter(Boolean)
  if (!words.length) return []
  const out: string[] = []
  let line = ''
  for (let w of words) {
    while (w.length > width) {
      if (line) {
        out.push(line)
        line = ''
      }
      out.push(w.slice(0, width))
      w = w.slice(width)
    }
    if (!w) continue
    if (!line) line = w
    else if (line.length + 1 + w.length <= width) line += ` ${w}`
    else {
      out.push(line)
      line = w
    }
  }
  if (line) out.push(line)
  return out
}

/** Wrapped text lines with one style. A double-size line holds half the characters. */
export function text(value: string, width: number, style: Omit<SlipLine, 't'> = {}): SlipLine[] {
  const w = style.s === 2 ? Math.floor(width / 2) : width
  return wrap(value, w).map((t) => ({ t, ...style }))
}

/** "Subtotal            Rp52.000": the left words wrap above when both do not fit on one line. */
export function pair(left: string, right: string, width: number, bold = false): SlipLine[] {
  const r = printable(right).trim()
  const l = printable(left).trimEnd()
  const style = bold ? { b: true } : {}
  if (l.length + 1 + r.length <= width) return [{ t: l + ' '.repeat(width - l.length - r.length) + r, ...style }]
  const lefts = wrap(l, width)
  const last = lefts.pop() ?? ''
  const head = lefts.map((t) => ({ t, ...style }))
  if (last.length + 1 + r.length <= width) return [...head, { t: last + ' '.repeat(width - last.length - r.length) + r, ...style }]
  return [...head, { t: last, ...style }, { t: ' '.repeat(Math.max(0, width - r.length)) + r.slice(0, width), ...style }]
}

export const rule = (width: number): SlipLine => ({ t: '-'.repeat(width) })
export const blank: SlipLine = { t: '' }
