// UMK-2134: pure rules of the guide runtime, unit-tested without React.

export const LARGE_TEXT_KEY = 'pos.guide.largeText'

/**
 * A guide stays hidden while the person is in the middle of something: any open dialog (the payment sheet, a PIN
 * entry, an error, a form), or a focused one-time-code field.
 */
export function blocksGuide(doc: Pick<Document, 'querySelector'>): boolean {
  return Boolean(
    doc.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"], [autocomplete="one-time-code"]'),
  )
}

/** "Teks besar" is a per-device choice; a browser without storage reads it as off. */
export function readLargeText(): boolean {
  try {
    return localStorage.getItem(LARGE_TEXT_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * UMK-2154 (design 55): the step to show from `from`, moving by `dir` (+1 forward, -1 back), skipping every step
 * whose element is not on the page; -1 when none is left. A step never points at nothing.
 */
export function shownStep(targets: readonly string[], from: number, dir: 1 | -1, has: (target: string) => boolean): number {
  for (let i = from; i >= 0 && i < targets.length; i += dir) if (has(targets[i])) return i
  return -1
}

/**
 * UMK-2154: at most one guide starts by itself per browser session (tab), so a person opening screen after screen
 * meets one tour, not one per page. The others wait for a later session or for "? Panduan".
 */
export const AUTO_STARTED_KEY = 'pos.guide.autoStarted'

export function autoStartedThisSession(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(AUTO_STARTED_KEY) === '1'
  } catch {
    return false
  }
}

export function markAutoStarted(storage: Pick<Storage, 'setItem'> | undefined): void {
  try {
    storage?.setItem(AUTO_STARTED_KEY, '1')
  } catch {
    // A browser without storage keeps the mark in memory only (the provider's own ref).
  }
}

/** UMK-2124: a helper's guide progress lives on the device (a helper session reaches no guide progress in pos-api). */
export const DEVICE_GUIDES_KEY = 'pos.guide.device'

type Status = 'done' | 'skipped'

/** The guides marked on this device; an empty map without storage or for a value that is not ours. */
export function readDeviceProgress(storage: Pick<Storage, 'getItem'> | undefined): Map<string, Status> {
  try {
    const raw = JSON.parse(storage?.getItem(DEVICE_GUIDES_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return new Map()
    return new Map(
      Object.entries(raw).filter((e): e is [string, Status] => e[1] === 'done' || e[1] === 'skipped'),
    )
  } catch {
    return new Map()
  }
}

/** Marks a guide on this device; false when the browser keeps no storage (the mark lasts for this visit). */
export function writeDeviceProgress(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined, key: string, status: Status): boolean {
  try {
    if (!storage) return false
    const all = Object.fromEntries(readDeviceProgress(storage))
    storage.setItem(DEVICE_GUIDES_KEY, JSON.stringify({ ...all, [key]: status }))
    return true
  } catch {
    return false
  }
}
