import { describe, expect, it } from 'vitest'
import { footerOf, isPhoneAgent, pageCount, pageOf, pageQuery, perPageOf, rangeText, slicePage } from './paging'

describe('paging', () => {
  it('reads the page from the address', () => {
    expect(pageOf('3')).toBe(3)
    expect(pageOf('1')).toBeUndefined()
    expect(pageOf('abc')).toBeUndefined()
    expect(pageOf('2.7')).toBe(2)
  })

  it('keeps only an offered page size', () => {
    expect(perPageOf('50')).toBe(50)
    expect(perPageOf('10')).toBe(10)
    expect(perPageOf('1000')).toBeUndefined()
    expect(perPageOf('100', [25, 50, 100])).toBe(100)
  })

  it('tells a phone from a tablet or a desktop', () => {
    expect(isPhoneAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148')).toBe(true)
    expect(isPhoneAgent('Mozilla/5.0 (Linux; Android 14; SM-A145F) Chrome/120 Mobile Safari/537.36')).toBe(true)
    expect(isPhoneAgent('Mozilla/5.0 (Linux; Android 13; SM-X200) Chrome/120 Safari/537.36')).toBe(false)
    expect(isPhoneAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Mobile/15E148')).toBe(false)
    expect(isPhoneAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15')).toBe(false)
    expect(isPhoneAgent(undefined)).toBe(false)
  })

  it('shows no footer for ten rows or fewer, the count alone on one page, buttons on several', () => {
    expect(footerOf(1, 20, 10, 10).kind).toBe('none')
    expect(footerOf(1, 20, 11, 11).kind).toBe('count')
    expect(footerOf(1, 10, 11, 10)).toEqual({ kind: 'pages', pages: 2 })
  })

  it('moves a page past the end to the last page', () => {
    expect(footerOf(12, 20, 134, 0)).toEqual({ kind: 'pages', pages: 7, moveTo: 7 })
    expect(footerOf(2, 20, 20, 0).moveTo).toBe(1)
    expect(footerOf(1, 20, 0, 0)).toEqual({ kind: 'none', pages: 1 })
  })

  it('counts pages', () => {
    expect(pageCount(0, 20)).toBe(1)
    expect(pageCount(20, 20)).toBe(1)
    expect(pageCount(21, 20)).toBe(2)
    expect(pageCount(1000, 20)).toBe(50)
  })

  it('says which rows are shown', () => {
    expect(rangeText(1, 20, 134, 20, 'pembelian')).toBe('Menampilkan 1 sampai 20 dari 134 pembelian')
    expect(rangeText(2, 20, 134, 20, 'pembelian')).toBe('Menampilkan 21 sampai 40 dari 134 pembelian')
    expect(rangeText(7, 20, 134, 14, 'pembelian')).toBe('Menampilkan 121 sampai 134 dari 134 pembelian')
  })

  it('slices a page of held rows and clamps a page past the end', () => {
    const rows = Array.from({ length: 45 }, (_, i) => i)
    expect(slicePage(rows, 1, 20)).toEqual(rows.slice(0, 20))
    expect(slicePage(rows, 3, 20)).toEqual(rows.slice(40))
    expect(slicePage(rows, 9, 20)).toEqual(rows.slice(40))
  })

  it('never asks pos-api for more than 100 rows', () => {
    expect(pageQuery(undefined, undefined)).toBe('page=1&perPage=20')
    expect(pageQuery(4, 500)).toBe('page=4&perPage=100')
  })
})
