import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard for the owner's paging rule (4 Dec 2026, design 71): every table pages with `ListPager` (or `useLocalPager`
 * for a short list the server answers whole). A file listed below draws a table that is not a growing list: the
 * lines of one document, or a form. A new table either pages or joins this list with its reason.
 */
const SRC = join(__dirname)

const NOT_PAGED: Record<string, string> = {
  'routes/kasir/riwayat.$id.tsx': 'lines of one receipt',
  'routes/kasir/shift/$id.tsx': "one cashier session's figures",
  'routes/kasir/kas-laci.tsx': "one cashier session's drawer cash",
  'routes/pembelian/$id.tsx': 'lines of one purchase',
  'routes/pembelian/-order-form.tsx': 'lines of the purchase being written',
  'routes/stok-opname/$id.tsx': 'lines of one stock count',
  'routes/stok-opname/baru.tsx': 'lines of the stock count being written',
  'routes/piutang/$id.tsx': 'instalments of one kasbon',
  'routes/produksi/$id.tsx': 'ingredients of one production',
  'routes/produksi/baru.tsx': 'ingredients of the production being planned',
  'routes/resep/$id.tsx': 'ingredients of one recipe',
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.tsx$/.test(n) ? [p] : []
  })
}

export const unpagedTable = (src: string) => src.includes('<TableBody') && !/\b(ListPager|useLocalPager)\b/.test(src)

describe('every table pages', () => {
  it('spots a table without a pager', () => {
    expect(unpagedTable('<Table><TableBody>{rows}</TableBody></Table>')).toBe(true)
    expect(unpagedTable('<TableBody>{shown}</TableBody>{pager} useLocalPager(rows)')).toBe(false)
    expect(unpagedTable('<TableBody /> <ListPager page={1} />')).toBe(false)
  })

  it('no table goes without a pager unless it is a document or a form', () => {
    const offenders = files(SRC)
      .filter((p) => unpagedTable(readFileSync(p, 'utf8')))
      .map((p) => relative(SRC, p).split('\\').join('/'))
    expect(offenders.filter((f) => !(f in NOT_PAGED))).toEqual([])
  })

  it('the not-paged list holds only files that still draw an unpaged table', () => {
    for (const f of Object.keys(NOT_PAGED)) expect(unpagedTable(readFileSync(join(SRC, f), 'utf8')), f).toBe(true)
  })
})
