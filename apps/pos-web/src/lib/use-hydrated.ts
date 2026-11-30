import { useEffect, useState } from 'react'

/**
 * False in the server-rendered page and until React has attached its handlers in the browser, then true. On a slow
 * phone the page can show for many seconds before a tap does anything (L2-01): a screen uses this to say so instead
 * of showing buttons that do not answer.
 */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => setHydrated(true), [])
  return hydrated
}
