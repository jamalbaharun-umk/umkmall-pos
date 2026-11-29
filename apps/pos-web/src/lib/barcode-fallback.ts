// UMK-1986: the decoder for browsers without a native BarcodeDetector (Safari on iPhone). Loaded only by a dynamic
// import from `components/barcode-scanner.tsx`, so native browsers never download it. The ponyfill keeps the
// BarcodeDetector API; it decodes with zxing-wasm. By default zxing-wasm fetches its .wasm from a CDN (jsdelivr):
// here it is a bundled asset of our own origin instead, so the till makes no third-party request and a strict CSP works.
import type { DetectorCtor } from '@/lib/barcode-scan'

let ctor: Promise<DetectorCtor> | undefined

export function loadFallbackCtor(): Promise<DetectorCtor> {
  // A failed load is not cached: opening the sheet again retries.
  ctor ??= (async () => {
    const [{ BarcodeDetector, setZXingModuleOverrides }, wasm] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ])
    const wasmUrl = wasm.default
    setZXingModuleOverrides({ locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) })
    return BarcodeDetector as unknown as DetectorCtor
  })().catch((e) => {
    ctor = undefined
    throw e
  })
  return ctor
}
