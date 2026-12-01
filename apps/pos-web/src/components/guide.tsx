import { Button, CoachMark } from '@umkmall/ui/primitives'
import { useLocation } from '@tanstack/react-router'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
import type { ErrorDescription } from '@/lib/describe-error'
import { getGuideProgress, markGuide, resetGuides, type GuideStatus } from '@/lib/guides-api'
import { GUIDES, HELPER_GUIDE, NO_AUTO_START, guideForSession, type Guide } from '@/guides'
import {
  autoStartedThisSession,
  blocksGuide,
  LARGE_TEXT_KEY,
  markAutoStarted,
  readDeviceProgress,
  readLargeText,
  shownStep,
  writeDeviceProgress,
} from './guide-rules'

// UMK-2134 coach marks (design 46). One provider for the whole signed-in app (bare routes such as the till too): it
// loads the person's progress once, starts a screen's guide on the first visit, and keeps it hidden while a dialog,
// a payment or a PIN entry is open. It never advances on its own.

type Active = { guide: Guide; step: number }
type GuideState = {
  /** Signed in: guides exist only for a signed-in person. */
  enabled: boolean
  /** UMK-2124: a helper session (the sales-only till): its one guide, kept on this device. */
  helper: boolean
  /** null while loading or after a failed load (no guide starts on its own then). */
  progress: Map<string, GuideStatus> | null
  start: (key: string) => void
  reset: (key: string | null) => Promise<boolean>
  largeText: boolean
  setLargeText: (on: boolean) => void
}

const GuideContext = createContext<GuideState | null>(null)
export const useGuides = () => useContext(GuideContext)

/** localStorage, or nothing where the browser refuses it (private mode, blocked site data). */
function storageOrUndefined(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

// Design 55: one button only ("Tutup"); the progress is loaded again by itself when the device is back online.
const describeLoadFailure = (): ErrorDescription => ({
  what: 'Sambungan ke server terputus, jadi kami belum tahu panduan mana yang sudah Anda lihat.',
  todo: 'Layar tetap bisa dipakai. Panduan tampil lagi saat tersambung.',
  code: 'GUIDE_PROGRESS_FAILED',
  primary: 'none',
  closeLabel: 'Tutup',
})

/** Whether a step's element is on the page now. */
const onPage = (target: string) => typeof document !== 'undefined' && document.querySelector(`[data-guide="${target}"]`) !== null
const targetsOf = (guide: Guide) => guide.steps.map((s) => s.target)

/** sessionStorage, or nothing where the browser refuses it. */
function sessionOrUndefined(): Storage | undefined {
  try {
    return window.sessionStorage
  } catch {
    return undefined
  }
}

const describeSaveFailure = (): ErrorDescription => ({
  what: 'Tanda panduan belum tersimpan, jadi panduan ini bisa muncul lagi di perangkat lain.',
  todo: 'Cek sinyal, lalu tekan Coba lagi. Layar tetap bisa dipakai.',
  code: 'GUIDE_PROGRESS_FAILED',
  primary: 'retry',
})

export function GuideProvider({ children, enabled, helper = false }: { children: ReactNode; enabled: boolean; helper?: boolean }) {
  const { pathname } = useLocation()
  const [progress, setProgress] = useState<Map<string, GuideStatus> | null>(null)
  const [active, setActive] = useState<Active | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [target, setTarget] = useState<Element | null>(null)
  const [largeText, setLargeTextState] = useState(false)
  const loading = useRef(false)
  // Guides already started in this visit (a skipped save that failed must not restart on every navigation).
  const startedHere = useRef(new Set<string>())
  // UMK-2154: a guide already started by itself in this visit (kept here too for a browser without sessionStorage).
  const autoStartedHere = useRef(false)

  useEffect(() => setLargeTextState(readLargeText()), [])
  const setLargeText = useCallback((on: boolean) => {
    setLargeTextState(on)
    try {
      localStorage.setItem(LARGE_TEXT_KEY, on ? '1' : '0')
    } catch {
      // A browser without storage keeps the choice for this visit only.
    }
  }, [])

  const load = useCallback(async () => {
    if (loading.current) return
    // UMK-2124: a helper session reaches no guide progress in pos-api; its marks are kept on this device.
    if (helper) return setProgress(readDeviceProgress(storageOrUndefined()))
    loading.current = true
    const r = await getGuideProgress().catch(() => ({ ok: false as const }))
    loading.current = false
    if (r.ok) setProgress(new Map(r.data.map((p) => [p.key, p.status])))
    // off-till-08: a till opened with no signal (the offline shell) says nothing; the load runs again when online.
    else if (navigator.onLine) showError({ code: 'GUIDE_PROGRESS_FAILED' }, { action: 'memuat panduan' }, describeLoadFailure)
  }, [helper])
  useEffect(() => {
    if (enabled) void load()
  }, [enabled, load])
  // A failed load is tried again when the device is back online (the dialog promised "tampil lagi saat tersambung").
  useEffect(() => {
    if (!enabled || progress) return
    const again = () => void load()
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [enabled, progress, load])

  // Hidden while any dialog is open (payment, PIN, an error, a form): watch the document for one.
  useEffect(() => {
    if (!enabled) return
    const check = () => setBlocked(blocksGuide(document))
    check()
    const observer = new MutationObserver(check)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'data-state'] })
    return () => observer.disconnect()
  }, [enabled])

  // First visit of a screen: its guide starts by itself, at most one guide per browser session (UMK-2154), and only
  // once its first step's element is on the page: the till's tour waits until a shift is open, because its search
  // field does not exist before. It also waits behind any dialog (the owner PIN first, then the guide).
  useEffect(() => {
    if (!enabled || !progress || active || blocked) return
    if (autoStartedHere.current || autoStartedThisSession(sessionOrUndefined())) return
    if (NO_AUTO_START.some((r) => r.test(pathname))) return
    const guide = guideForSession(pathname, helper)
    if (!guide || progress.has(guide.key) || startedHere.current.has(guide.key)) return
    // No time limit: the till's search field can appear minutes later, when the shift is opened. A DOM observer
    // instead of a timer, so a screen that never shows the element costs nothing while it waits.
    const tryStart = () => {
      // A dialog that opened in this same render is not in `blocked` yet: read the page itself.
      if (!onPage(guide.steps[0].target) || blocksGuide(document)) return false
      // a9-09: a screen the actor may not open shows the no-access page; its tour would explain a screen they lack.
      if (document.querySelector('[data-forbidden]')) return false
      startedHere.current.add(guide.key)
      autoStartedHere.current = true
      markAutoStarted(sessionOrUndefined())
      setActive({ guide, step: 0 })
      return true
    }
    if (tryStart()) return
    const observer = new MutationObserver(() => {
      if (tryStart()) observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [enabled, progress, active, blocked, pathname, helper])

  // Leaving the screen ends its guide without saving anything (it starts again next visit).
  useEffect(() => {
    if (active && guideForSession(pathname, helper)?.key !== active.guide.key) setActive(null)
  }, [pathname, active, helper])

  // The element the current step points at; re-read while the page settles.
  useEffect(() => {
    if (!active) return setTarget(null)
    const name = active.guide.steps[active.step].target
    const find = () => setTarget(document.querySelector(`[data-guide="${name}"]`))
    find()
    const timer = setInterval(find, 500)
    return () => clearInterval(timer)
  }, [active])

  const finish = useCallback(
    async (guide: Guide, status: GuideStatus) => {
      setActive(null)
      setProgress((p) => new Map(p ?? []).set(guide.key, status))
      if (helper) {
        writeDeviceProgress(storageOrUndefined(), guide.key, status)
        if (status === 'done') notifySuccess('Panduan selesai')
        return
      }
      const r = await markGuide({ data: { key: guide.key, status } }).catch(() => ({ ok: false }))
      if (r.ok && status === 'done') notifySuccess('Panduan selesai')
      // Not saved: the guide would start again on another device with no word. Say so, and offer to save again.
      if (!r.ok)
        showError(
          { code: 'GUIDE_PROGRESS_FAILED' },
          { action: 'menyimpan panduan', retry: () => void finish(guide, status) },
          describeSaveFailure,
        )
    },
    [helper],
  )

  // "? Panduan": the guide from its first step that is on the page; nothing when none is (never an empty card).
  const start = useCallback((key: string) => {
    const guide = [...GUIDES, HELPER_GUIDE].find((g) => g.key === key)
    if (!guide) return
    const step = shownStep(targetsOf(guide), 0, 1, onPage)
    if (step >= 0) setActive({ guide, step })
  }, [])

  const reset = useCallback(async (key: string | null) => {
    const r = await resetGuides({ data: key }).catch(() => ({ ok: false }))
    if (r.ok) {
      setProgress((p) => {
        if (!key) return new Map()
        const next = new Map(p ?? [])
        next.delete(key)
        return next
      })
      if (key) startedHere.current.delete(key)
      else startedHere.current.clear()
    }
    return r.ok
  }, [])

  const value = useMemo(
    () => ({ enabled, helper, progress, start, reset, largeText, setLargeText }),
    [enabled, helper, progress, start, reset, largeText, setLargeText],
  )
  const step = active?.guide.steps[active.step]
  // UMK-2154: steps whose element is not on the page are skipped without a word, and the count covers only the
  // steps that can be shown ("2 dari 3", never a jump from 2 to 4).
  const targets = active ? targetsOf(active.guide) : []
  const shown = active ? targets.filter((t, i) => i === active.step || onPage(t)) : []
  const position = active ? targets.slice(0, active.step + 1).filter((t, i) => i === active.step || onPage(t)).length : 0

  return (
    <GuideContext.Provider value={value}>
      {children}
      {active && step && !blocked && (
        <CoachMark
          target={target}
          step={position}
          total={shown.length}
          title={step.title}
          text={step.text}
          largeText={largeText}
          onNext={() => {
            const next = shownStep(targets, active.step + 1, 1, onPage)
            if (next < 0) void finish(active.guide, 'done')
            else setActive({ guide: active.guide, step: next })
          }}
          onBack={() => {
            const back = shownStep(targets, active.step - 1, -1, onPage)
            if (back >= 0) setActive({ guide: active.guide, step: back })
          }}
          onSkip={() => void finish(active.guide, 'skipped')}
        />
      )}
    </GuideContext.Provider>
  )
}

/** "? Panduan" in a page title: replays the screen's guide. Absent on a screen without one. */
export function GuideButton() {
  const guides = useGuides()
  const { pathname } = useLocation()
  const guide = guideForSession(pathname, guides?.helper ?? false)
  if (!guides?.enabled || !guide) return null
  return (
    <Button
      type="text"
      size="small"
      width="auto"
      color="primary"
      className="shrink-0"
      data-guide="guide-button"
      aria-label={`Putar panduan ${guide.title}`}
      onClick={() => guides.start(guide.key)}
    >
      ? Panduan
    </Button>
  )
}
