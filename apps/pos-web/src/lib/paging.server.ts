import { getRequestHeader } from '@tanstack/react-start/server'
import { isPhoneAgent, MAX_PER_PAGE, PER_PAGE, PER_PAGE_OPTIONS, PHONE_PER_PAGE } from './paging'

/**
 * The page size of a list request: the one the address asks for when it is offered, else the device's default
 * (design 71: phone 10, wider 20; products 25). Read on the server so the first paint already has the right number of rows.
 */
export function perPageFor(
  asked: number | undefined,
  options: readonly number[] = PER_PAGE_OPTIONS,
  wide: number = PER_PAGE,
): number {
  if (asked !== undefined && options.includes(asked)) return Math.min(asked, MAX_PER_PAGE)
  return isPhoneAgent(getRequestHeader('user-agent')) ? PHONE_PER_PAGE : wide
}

/** `page=…&perPage=…` for a pos-api list request, with the device's default size. */
export function pageParams(page: number | undefined, perPage: number | undefined): string {
  return `page=${Math.max(1, page ?? 1)}&perPage=${perPageFor(perPage)}`
}
