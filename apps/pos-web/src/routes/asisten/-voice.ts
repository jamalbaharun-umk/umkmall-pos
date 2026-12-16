import { useCallback, useEffect, useRef, useState } from 'react'

// G5a "Tombol bicara" (plan 2026-12-15-005, design 87): the browser's own speech recognition turns speech into text in
// the chat box. Nothing is recorded or sent by Tokolio: the phone's speech service hears it, the person reads the text
// and presses Kirim.

export type VoiceState = 'idle' | 'listening' | 'unheard' | 'denied' | 'offline'

/** What the banner above the chat box says; null says nothing. */
export function voiceBanner(state: VoiceState): { text: string; bad: boolean } | null {
  switch (state) {
    case 'listening':
      return { text: 'Mendengarkan... bicara sekarang. Tekan mikrofon lagi untuk berhenti.', bad: false }
    case 'unheard':
      return { text: 'Suara tidak terdengar jelas. Coba lagi lebih dekat ke HP, atau ketik saja.', bad: true }
    case 'denied':
      return {
        text: 'Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini di pengaturan browser (di Android, nyalakan juga izin Mikrofon untuk Chrome di Setelan HP), atau ketik saja.',
        bad: true,
      }
    case 'offline':
      return { text: 'Tidak ada sinyal. Bicara dan asisten butuh internet. Penjualan di kasir tetap bisa dicatat.', bad: true }
    default:
      return null
  }
}

/** A recognition error code as a state; an abort (the person stopped) is no error. */
export function stateOfError(code: string): VoiceState {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'denied'
  if (code === 'network') return 'offline'
  if (code === 'aborted') return 'idle'
  return 'unheard'
}

/** The words heard, after what was already typed, with one space between. */
export function joinSpoken(before: string, heard: string): string {
  const b = before.trimEnd()
  const h = heard.trim()
  if (!h) return before
  return b ? `${b} ${h}` : h
}

/**
 * The box after new words were heard: the words heard earlier in this phrase (`spoken`) are replaced where they stand,
 * so anything the person typed meanwhile, before or after them, stays (PR 331 review).
 */
export function applySpoken(now: string, spoken: string, words: string): { text: string; spoken: string } {
  const h = words.trim()
  const at = spoken ? now.lastIndexOf(spoken) : -1
  const before = (at >= 0 ? now.slice(0, at) : now).trimEnd()
  const after = at >= 0 ? now.slice(at + spoken.length) : ''
  const inserted = before ? ` ${h}` : h
  return { text: `${before}${inserted}${after}`, spoken: inserted }
}

type Recognition = {
  lang: string
  interimResults: boolean
  continuous: boolean
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/**
 * The mic: `supported` false hides the button (Firefox and some in-app browsers have no speech recognition).
 * `toggle` starts or stops listening; the words go to `onText` with what was typed before.
 */
export function useVoice(onText: (text: string) => void, draft: string, online: boolean) {
  const [supported, setSupported] = useState(false)
  const [state, setState] = useState<VoiceState>('idle')
  const rec = useRef<Recognition | null>(null)
  const heard = useRef(false)
  // The box as it is now, so text typed while listening is kept (PR 331 review).
  const box = useRef(draft)
  box.current = draft
  const spoken = useRef('')
  const text = useRef(onText)
  text.current = onText

  useEffect(() => setSupported(recognitionClass() !== null), [])
  useEffect(() => () => rec.current?.abort(), [])
  useEffect(() => {
    if (!online) {
      rec.current?.abort()
      setState('offline')
    } else setState((s) => (s === 'offline' ? 'idle' : s))
  }, [online])

  const toggle = useCallback(() => {
    if (rec.current) {
      rec.current.stop()
      return
    }
    const Cls = recognitionClass()
    if (!Cls || !online) return
    const r = new Cls()
    r.lang = 'id-ID'
    r.interimResults = true
    r.continuous = false
    heard.current = false
    spoken.current = ''
    r.onresult = (e) => {
      let words = ''
      for (let i = 0; i < e.results.length; i += 1) words += e.results[i][0]?.transcript ?? ''
      if (!words.trim()) return
      heard.current = true
      const next = applySpoken(box.current, spoken.current, words)
      spoken.current = next.spoken
      box.current = next.text
      text.current(next.text)
    }
    r.onerror = (e) => setState(stateOfError(e.error))
    r.onend = () => {
      rec.current = null
      setState((s) => (s !== 'listening' ? s : heard.current ? 'idle' : 'unheard'))
    }
    rec.current = r
    setState('listening')
    try {
      r.start()
    } catch {
      rec.current = null
      setState('unheard')
    }
  }, [online])

  return { supported, state, toggle, listening: state === 'listening' }
}
