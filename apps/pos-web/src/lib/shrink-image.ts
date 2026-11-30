// a6-10, a7-05: a phone camera photo is often 4-12 MB, over pos-api's 2 MB image cap. The browser shrinks it first.

/** The longest side a shrunk photo keeps: enough to read a receipt or see a product. */
export const MAX_SIDE = 1600
const TARGET_BYTES = 2 * 1024 * 1024
const QUALITIES = [0.82, 0.7, 0.55]

/** The size a `width` x `height` picture is drawn at so its longest side is at most `max`. */
export function fitWithin(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** True when a picked file needs no work: already a small JPG, PNG or WebP. */
export function smallEnough(file: { type: string; size: number }) {
  return ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && file.size <= TARGET_BYTES
}

/**
 * Returns the file as it is when it is small enough, else a JPEG drawn at most MAX_SIDE wide and under 2 MB.
 * Anything the browser cannot draw (not an image, a HEIC it does not decode) comes back unchanged, so the
 * usual "JPG, PNG atau WebP, paling besar 2 MB" message still applies.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (smallEnough(file) || !file.type.startsWith('image/') || typeof document === 'undefined') return file
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return file
  const { width, height } = fitWithin(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return file
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  for (const q of QUALITIES) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q))
    if (blob && blob.size <= TARGET_BYTES) return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  }
  return file
}
