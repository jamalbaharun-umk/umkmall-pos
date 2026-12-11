/**
 * Tampilan (design 80, picture 9b): light, dark or the device's own setting, chosen per device and kept in this
 * browser only, so each cashier phone may differ. "Ikuti perangkat" is the default. The choice puts `dark` on <html>,
 * where `@lapak/ui`'s `:root.dark` tokens take over; nothing is saved on the server.
 */
export type ThemeChoice = 'light' | 'dark' | 'system'

export const THEME_KEY = 'tokolio.tampilan'

export const THEME_OPTIONS: { value: ThemeChoice; label: string; note?: string }[] = [
  { value: 'light', label: 'Terang' },
  { value: 'dark', label: 'Gelap' },
  { value: 'system', label: 'Ikuti perangkat', note: 'Awal' },
]

export function readChoice(stored: string | null): ThemeChoice {
  return stored === 'light' || stored === 'dark' ? stored : 'system'
}

export function isDark(choice: ThemeChoice, deviceDark: boolean): boolean {
  return choice === 'dark' || (choice === 'system' && deviceDark)
}

const DARK_QUERY = '(prefers-color-scheme: dark)'

function storedChoice(): ThemeChoice {
  try {
    return readChoice(window.localStorage.getItem(THEME_KEY))
  } catch {
    return 'system' // storage blocked (private mode): follow the device
  }
}

export function currentChoice(): ThemeChoice {
  return typeof window === 'undefined' ? 'system' : storedChoice()
}

export function applyTheme(choice: ThemeChoice = storedChoice()) {
  const dark = isDark(choice, window.matchMedia?.(DARK_QUERY).matches ?? false)
  document.documentElement.classList.toggle('dark', dark)
}

export function saveChoice(choice: ThemeChoice) {
  try {
    if (choice === 'system') window.localStorage.removeItem(THEME_KEY)
    else window.localStorage.setItem(THEME_KEY, choice)
  } catch {
    // storage blocked: the choice holds for this page only
  }
  applyTheme(choice)
}

/** While "Ikuti perangkat" is chosen, a change of the device's setting changes the POS at once. */
export function followDevice(): () => void {
  const media = window.matchMedia?.(DARK_QUERY)
  if (!media) return () => {}
  const on = () => applyTheme()
  media.addEventListener('change', on)
  return () => media.removeEventListener('change', on)
}

/**
 * Runs in <head> before the first paint, so a dark device never flashes the light page. Kept tiny and free of imports:
 * it is inlined as text. It must read the same key and rule as `applyTheme`.
 */
export const THEME_BOOT = `(function(){try{var c=localStorage.getItem(${JSON.stringify(THEME_KEY)});var d=c==='dark'||(c!=='light'&&window.matchMedia&&matchMedia(${JSON.stringify(DARK_QUERY)}).matches);if(d)document.documentElement.classList.add('dark')}catch(e){}})()`
