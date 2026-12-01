import { describe, expect, it, vi } from 'vitest'
import {
  createKeyBurst,
  unknownTypedText,
  BEEP_KEY,
  audioAction,
  setBeep,
  subscribeBeep,
  addedResult,
  barcodePath,
  cameraSupport,
  hasDecoder,
  selectDetector,
  classifyCameraError,
  createDedupe,
  exactMatch,
  fieldScanResult,
  looksLikeTypedBarcode,
  normalizeCode,
  pickFormats,
  readBeep,
  showScanButton,
  soldOutResult,
  takenResult,
  writeBeep,
} from './barcode-scan'

describe('dedupe window (owner ruling: same code within 1.5 s counts once)', () => {
  it('counts the first scan, ignores the same code inside the window, counts it again at 1.5 s', () => {
    const d = createDedupe()
    expect(d.accept('8991', 1000)).toBe(true)
    expect(d.accept('8991', 1100)).toBe(false)
    expect(d.accept('8991', 2499)).toBe(false)
    expect(d.accept('8991', 2500)).toBe(true)
  })
  it('measures from the last counted scan, so a held camera adds one per window, not one per frame', () => {
    const d = createDedupe()
    const counted = [0, 300, 600, 900, 1200, 1500, 1800, 3000].filter((t) => d.accept('x', t))
    expect(counted).toEqual([0, 1500, 3000])
  })
  it('keeps codes apart, also A then B then A', () => {
    const d = createDedupe()
    expect(d.accept('A', 0)).toBe(true)
    expect(d.accept('B', 100)).toBe(true)
    expect(d.accept('A', 200)).toBe(false)
  })
  it('forget lets a failed scan be tried again at once', () => {
    const d = createDedupe()
    d.accept('A', 0)
    d.forget('A')
    expect(d.accept('A', 10)).toBe(true)
    d.reset()
    expect(d.accept('A', 20)).toBe(true)
  })
})

describe('code normalisation', () => {
  it('drops whitespace and control characters (a keyboard scanner ends with Enter), caps at 64', () => {
    expect(normalizeCode(' 8991 234\n')).toBe('8991234')
    expect(normalizeCode('\u0000AB\u001f12')).toBe('AB12')
    expect(normalizeCode('1'.repeat(80))).toHaveLength(64)
    expect(normalizeCode(undefined)).toBe('')
    expect(normalizeCode(42)).toBe('')
  })
})

describe('beep preference per device', () => {
  const store = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
  }
  it('is on by default and after being switched on', () => {
    const s = store()
    expect(readBeep(s)).toBe(true)
    writeBeep(false, s)
    expect(readBeep(s)).toBe(false)
    expect(s.m.get(BEEP_KEY)).toBe('0')
    writeBeep(true, s)
    expect(readBeep(s)).toBe(true)
  })
  it('works without storage and when storage throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readBeep(undefined)).toBe(true)
    expect(readBeep(broken)).toBe(true)
    expect(() => writeBeep(false, broken)).not.toThrow()
    expect(() => writeBeep(false, undefined)).not.toThrow()
  })
})

describe('camera support and failures', () => {
  const ok = { isSecureContext: true, hasMediaDevices: true, hasDetector: true, videoInputs: 1 }
  it('answers each state in the order the sheet explains them', () => {
    expect(cameraSupport(ok)).toBe('ok')
    expect(cameraSupport({ ...ok, isSecureContext: false, hasDetector: false, hasMediaDevices: false })).toBe('insecure')
    expect(cameraSupport({ ...ok, hasMediaDevices: false })).toBe('no-camera')
    expect(cameraSupport({ ...ok, videoInputs: 0 })).toBe('no-camera')
    expect(cameraSupport({ ...ok, hasDetector: false })).toBe('no-detector')
    expect(cameraSupport({ ...ok, videoInputs: undefined })).toBe('ok')
  })
  it('shows the Scan button only where scanning works or http can be explained', () => {
    expect(showScanButton('ok')).toBe(true)
    expect(showScanButton('insecure')).toBe(true)
    expect(showScanButton('no-camera')).toBe(false)
    expect(showScanButton('no-detector')).toBe(false)
  })
  it('tells denied, no camera and busy apart', () => {
    expect(classifyCameraError({ name: 'NotAllowedError' })).toBe('denied')
    expect(classifyCameraError({ name: 'SecurityError' })).toBe('denied')
    expect(classifyCameraError({ name: 'NotFoundError' })).toBe('no-camera')
    expect(classifyCameraError({ name: 'NotReadableError' })).toBe('busy')
    expect(classifyCameraError(new Error('x'))).toBe('busy')
    expect(classifyCameraError(null)).toBe('busy')
  })
  it('asks the detector only for formats it supports', () => {
    expect(pickFormats(['qr_code', 'ean_13', 'code_128', 'aztec'])).toEqual(['ean_13', 'code_128'])
    expect(pickFormats([])).toEqual([])
  })
})

describe('matching a code to a product', () => {
  const rows = [
    { id: 'a', barcodes: ['89910000011'] },
    { id: 'b', barcodes: ['8991', 'AbC-1'] },
  ]
  it('takes only an exact barcode: the search is a substring match', () => {
    expect(exactMatch(rows, '8991')?.id).toBe('b')
    expect(exactMatch(rows, '899100000')).toBeNull()
    expect(exactMatch(rows, ' 89910000011\n')?.id).toBe('a')
  })
  it('falls back to a case-insensitive match, and an empty code matches nothing', () => {
    expect(exactMatch(rows, 'abc-1')?.id).toBe('b')
    expect(exactMatch(rows, '')).toBeNull()
    expect(exactMatch([], '8991')).toBeNull()
  })
  it('builds the existing catalogue search path, tenant from the session on the server', () => {
    expect(barcodePath(' 8991 ')).toBe('/catalog/products?perPage=20&barcode=8991&use=sale')
    expect(barcodePath('a b&c=d', 'all')).toBe('/catalog/products?perPage=20&barcode=ab%26c%3Dd')
  })
  it('treats Enter in the till search as a barcode only when the grid found nothing', () => {
    expect(looksLikeTypedBarcode('8991234567890', 0)).toBe(true)
    expect(looksLikeTypedBarcode('8991234567890', 1)).toBe(false)
    expect(looksLikeTypedBarcode('mi goreng', 0)).toBe(false)
    expect(looksLikeTypedBarcode('abc', 0)).toBe(false)
    expect(looksLikeTypedBarcode('  ', 0)).toBe(false)
  })
})

describe('result texts', () => {
  it('say what happened in Indonesian, with the cart count', () => {
    expect(addedResult('Mi goreng', 4)).toEqual({
      kind: 'ok',
      title: 'Mi goreng',
      badge: '+1',
      detail: 'Mi goreng ditambahkan. Di keranjang: 4 barang.',
    })
    expect(soldOutResult('Teh').kind).toBe('warn')
    expect(soldOutResult('Nasi telur', true)).toMatchObject({ kind: 'warn', title: 'Bahan Nasi telur kurang' })
    expect(soldOutResult('Rendang', false, true)).toMatchObject({
      kind: 'warn',
      title: 'Rendang belum ada stok jadi',
      detail: expect.stringMatching(/Produksi/),
    })
    expect(takenResult('899', 'Teh Botol 350ml')).toMatchObject({
      detail: 'Barcode 899 sudah dipakai produk Teh Botol 350ml.',
    })
  })
  it('product form: a free code fills the field, a taken one names the product, a repeat in the form is refused', () => {
    expect(fieldScanResult('899', ['111'], null).kind).toBe('ok')
    expect(fieldScanResult('899', [], 'Teh Botol 350ml')).toMatchObject({
      kind: 'warn',
      detail: 'Barcode 899 sudah dipakai produk Teh Botol 350ml.',
    })
    expect(fieldScanResult('899', ['', ' 899 '], null)).toMatchObject({ kind: 'warn', title: 'Barcode sudah ada' })
  })
})

describe('beep setting sync and audio state', () => {
  const target = () => {
    const l = new Map<string, Set<(e: Event) => void>>()
    return {
      l,
      addEventListener: (t: string, f: (e: Event) => void) => void (l.get(t) ?? l.set(t, new Set()).get(t)!).add(f),
      removeEventListener: (t: string, f: (e: Event) => void) => void l.get(t)?.delete(f),
      dispatchEvent: (e: Event) => {
        l.get(e.type)?.forEach((f) => f(e))
        return true
      },
    }
  }
  it('tells listeners when the choice is set in this tab and stops after unsubscribe', () => {
    const t = target()
    const store = { getItem: () => null, setItem: () => undefined }
    let n = 0
    const off = subscribeBeep(() => n++, t)
    setBeep(false, store, t)
    expect(n).toBe(1)
    off()
    setBeep(true, store, t)
    expect(n).toBe(1)
  })
  it('reacts to the storage event of its own key (or a clear) only', () => {
    const t = target()
    let n = 0
    subscribeBeep(() => n++, t)
    t.dispatchEvent(Object.assign(new Event('storage'), { key: 'other' }))
    expect(n).toBe(0)
    t.dispatchEvent(Object.assign(new Event('storage'), { key: BEEP_KEY }))
    t.dispatchEvent(Object.assign(new Event('storage'), { key: null }))
    expect(n).toBe(2)
  })
  it('does not throw without a window or when dispatch fails', () => {
    expect(subscribeBeep(() => undefined, undefined)).toBeTypeOf('function')
    const bad = { ...target(), dispatchEvent: () => { throw new Error('x') } }
    expect(() => setBeep(false, undefined, bad)).not.toThrow()
  })
  it('creates, resumes or keeps the audio context by its state', () => {
    expect(audioAction(undefined)).toBe('create')
    expect(audioAction('closed')).toBe('create')
    expect(audioAction('suspended')).toBe('resume')
    expect(audioAction('interrupted')).toBe('resume')
    expect(audioAction('running')).toBe('ready')
  })
})

describe('selectDetector', () => {
  const fake = (formats: string[]) => {
    const seen: { opts?: { formats?: string[] } }[] = []
    class Fake {
      static getSupportedFormats = async () => formats
      constructor(opts?: { formats?: string[] }) {
        seen.push({ opts })
      }
      detect = async () => []
    }
    return { Fake, seen }
  }

  it('uses the native detector and never loads the library', async () => {
    const native = fake(['ean_13', 'qr_code'])
    const loadFallback = vi.fn()
    const r = await selectDetector({ native: native.Fake, loadFallback })
    expect(r.source).toBe('native')
    expect(loadFallback).not.toHaveBeenCalled()
    expect(native.seen[0].opts).toEqual({ formats: ['ean_13'] })
  })

  it('loads the library when there is no native detector, with the same formats list', async () => {
    const lib = fake(['qr_code', 'code_128', 'ean_8'])
    const loadFallback = vi.fn(async () => lib.Fake)
    const r = await selectDetector({ native: undefined, loadFallback })
    expect(r.source).toBe('library')
    expect(loadFallback).toHaveBeenCalledOnce()
    expect(lib.seen[0].opts).toEqual({ formats: ['ean_8', 'code_128'] })
  })

  it('asks for all formats when the supported list is empty or unavailable', async () => {
    const lib = fake([])
    await selectDetector({ native: undefined, loadFallback: async () => lib.Fake })
    expect(lib.seen[0].opts).toBeUndefined()
  })

  it('rejects when the library cannot load', async () => {
    await expect(
      selectDetector({ native: undefined, loadFallback: async () => Promise.reject(new Error('offline')) }),
    ).rejects.toThrow('offline')
  })
})

describe('hasDecoder', () => {
  it('is true on iPhone Safari (no native detector, WebAssembly present), false with neither', () => {
    expect(hasDecoder({ hasNative: false, hasWasm: true })).toBe(true)
    expect(hasDecoder({ hasNative: true, hasWasm: false })).toBe(true)
    expect(hasDecoder({ hasNative: false, hasWasm: false })).toBe(false)
  })
})

describe('createKeyBurst (L2-02: a keyboard scanner without the search field focused)', () => {
  const type = (burst: ReturnType<typeof createKeyBurst>, text: string, start: number, step: number) => {
    let t = start
    for (const ch of text) burst.key(ch, (t += step))
    return t
  }

  it('reads a fast burst ended by Enter', () => {
    const b = createKeyBurst()
    const t = type(b, '8991234567890', 0, 8)
    expect(b.key('Enter', t + 8)).toBe('8991234567890')
  })

  it('reads two codes scanned one right after the other', () => {
    const b = createKeyBurst()
    let t = type(b, '8991234567890', 0, 8)
    expect(b.key('Enter', (t += 8))).toBe('8991234567890')
    t = type(b, '4800361', t, 8)
    expect(b.key('Enter', t + 8)).toBe('4800361')
  })

  it('ignores a person typing and a short burst', () => {
    const b = createKeyBurst()
    const t = type(b, 'gula', 0, 180)
    expect(b.key('Enter', t + 180)).toBeNull()
    const t2 = type(b, 'abc', t + 1000, 8)
    expect(b.key('Enter', t2 + 8)).toBeNull()
  })

  it('starts again after a slow key or a control key', () => {
    const b = createKeyBurst()
    let t = type(b, 'xx', 0, 8)
    t = type(b, '12345678', t + 500, 8)
    expect(b.key('Enter', t + 8)).toBe('12345678')
    t = type(b, '1234', t + 500, 8)
    b.key('Backspace', t + 4)
    expect(b.key('Enter', t + 8)).toBeNull()
  })

  it('keeps capital letters typed with Shift', () => {
    const b = createKeyBurst()
    b.key('Sesi kasir', 0)
    const t = type(b, 'AB-1234', 0, 8)
    expect(b.key('Enter', t + 8)).toBe('AB-1234')
  })
})

describe('unknownTypedText (a2-13)', () => {
  it('tells a cashier who can add the product, and an admin how', () => {
    expect(unknownTypedText('8991')).toBe('Barcode 8991 belum ada di toko Anda. Minta pemilik atau admin menambahkan produk ini.')
    expect(unknownTypedText('8991', true)).toMatch(/Produk cepat/)
  })
})
