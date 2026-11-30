import { Upload } from '@umkmall/ui/primitives'
import { useEffect, useState } from 'react'
import { shrinkImage } from '@/lib/shrink-image'
import { splitImages } from '@/lib/validate'

export const PHOTO_ERROR = 'Foto nota harus JPG, PNG atau WebP, paling besar 2 MB'

/**
 * a7-05: "Foto nota", from the camera or the gallery. A big camera photo is shrunk on the phone first
 * (lib/shrink-image), so it fits pos-api's 2 MB cap and sends quickly on a weak signal.
 */
export function PhotoField({
  file,
  onFile,
  error,
  busy,
  label = 'Foto nota (boleh kosong)',
}: {
  label?: string
  file: File | null
  onFile: (file: File | null, error?: string) => void
  error?: string
  busy?: boolean
}) {
  const [working, setWorking] = useState(false)
  const [preview, setPreview] = useState<string>()
  useEffect(() => {
    if (!file) return setPreview(undefined)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  return (
    <div className="flex flex-col gap-2">
      <Upload
        label={label}
        accept="image/*"
        filled={Boolean(file)}
        busy={working || busy}
        onFilesChange={async (picked) => {
          const first = picked[0]
          if (!first) return
          setWorking(true)
          try {
            const shrunk = await shrinkImage(first)
            const { accepted } = splitImages([shrunk])
            onFile(accepted[0] ?? null, accepted[0] ? undefined : PHOTO_ERROR)
          } finally {
            setWorking(false)
          }
        }}
        helperText="Foto dari kamera atau galeri. Foto besar diperkecil otomatis."
        browseLabel="Pilih"
        error={error}
      >
        {file ? file.name : 'Ambil foto nota atau pilih dari galeri'}
      </Upload>
      {preview && <img src={preview} alt="Foto nota yang dipilih" className="max-h-48 w-fit rounded-lg border border-border-light object-contain" />}
    </div>
  )
}
