import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react'
import type { FailureLike } from '@/lib/describe-error'
import type { Result } from '../laporan/-api'

export type WidgetState<T> = { status: 'loading' } | { status: 'hidden' } | { status: 'error' } | { status: 'ready'; data: T }

/** What every card shares: the page's reload counter, and how a failure reaches the one error dialog. */
export type WidgetContext = {
  version: number
  fail: (failure: FailureLike, action: string) => void
}

/**
 * One card's data: loading, ready, a failure of its own (the other cards stay), or hidden when pos-api says 403. A
 * failure is also handed to the page, which opens the error dialog once for a reload round. `reload` asks again for
 * this card only; the page's counter asks again for all of them. No old figures stay on screen after a failure, except
 * with no signal (R9 a8-02): the last figures stay, and the page says they are the last ones and reloads on reconnect.
 */
export function useWidget<T>(
  ctx: WidgetContext,
  action: string,
  fetcher: () => Promise<Result<T>>,
  deps: DependencyList = [],
): [WidgetState<T>, () => void] {
  const [state, setState] = useState<WidgetState<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  // The last figures and the request they answer (the deps, such as the period): another period's are never kept.
  const last = useRef<{ key: string; data: T } | null>(null)
  const key = JSON.stringify(deps)
  const fetchRef = useRef(fetcher)
  fetchRef.current = fetcher
  const failRef = useRef(ctx.fail)
  failRef.current = ctx.fail
  useEffect(() => {
    let live = true
    const offlineNow = () => typeof navigator !== 'undefined' && !navigator.onLine
    // With no signal, the last figures stay (and nothing flashes to "loading" first).
    const kept = () => (last.current?.key === key ? last.current.data : null)
    const keepLast = () => {
      const data = kept()
      if (offlineNow() && data !== null) {
        setState({ status: 'ready', data })
        return true
      }
      return false
    }
    if (!(offlineNow() && kept() !== null)) setState({ status: 'loading' })
    fetchRef
      .current()
      .then((r) => {
        if (!live) return
        if (r.ok) {
          last.current = { key, data: r.data }
          return setState({ status: 'ready', data: r.data })
        }
        if (r.status === 403) return setState({ status: 'hidden' })
        failRef.current(r, action)
        if (!keepLast()) setState({ status: 'error' })
      })
      .catch(() => {
        if (!live) return
        failRef.current({ status: 0, offline: true }, action)
        if (!keepLast()) setState({ status: 'error' })
      })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.version, tick, action, ...deps])
  return [state, useCallback(() => setTick((t) => t + 1), [])]
}
