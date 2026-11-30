import { Badge, Button, Chip, Icon, TextField } from '@umkmall/ui/primitives'
import { useState } from 'react'
import { addOption } from '../-variants'

/** Design 65 screen 1: the options as chips (tap one to remove it), typed one at a time and added with "Tambah". */
export function OptionChips({
  label,
  placeholder,
  list,
  onChange,
  locked = [],
}: {
  label: 'Ukuran' | 'Warna'
  placeholder: string
  list: string[]
  onChange: (list: string[]) => void
  /** Options already saved on the product: shown, never removed here. */
  locked?: string[]
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const add = () => {
    const r = addOption([...locked, ...list], text, label)
    if ('error' in r) {
      setError(r.error)
      return
    }
    setError(undefined)
    setText('')
    onChange(r.list.slice(locked.length))
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-semibold text-default-primary">{label}</legend>
      {(locked.length > 0 || list.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {locked.map((o) => (
            <Badge key={o} color="light">
              {o}
            </Badge>
          ))}
          {list.map((o) => (
            <Chip
              key={o}
              className="min-h-11"
              aria-label={`Hapus ${label.toLowerCase()} ${o}`}
              iconRight={<Icon name="x" size="sm" aria-hidden />}
              onClick={() => onChange(list.filter((x) => x !== o))}
            >
              {o}
            </Chip>
          ))}
        </div>
      )}
      <div className="flex items-start gap-2">
        <TextField
          aria-label={`Ketik ${label.toLowerCase()}`}
          maxLength={30}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          error={error}
        />
        <Button width="auto" type="outline" onClick={add}>
          Tambah
        </Button>
      </div>
    </fieldset>
  )
}

/** F6-04 / L6-03: "Stok 8" (a bare number read as anything), "Habis" at 0. */
export const variantStockText = (stock: number) => (stock === 0 ? 'Habis' : `Stok ${stock.toLocaleString('id-ID')}`)

/** One combination: label on the left, price and stock on the right; stock 0 reads "Habis" in grey. */
export function VariantRowButton({
  label,
  price,
  stock,
  inactive,
  onClick,
}: {
  label: string
  price: string
  /** null: a service or non-stock product. */
  stock: number | null
  inactive?: boolean
  onClick: () => void
}) {
  const out = stock === 0
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Ubah ${label}`}
      className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left hover:bg-default-secondary focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-default-brand${out ? ' text-default-secondary' : ''}`}
    >
      <span className="min-w-0 truncate font-medium">
        {label}
        {inactive && (
          <Badge color="light" size="small" className="ml-2">
            Nonaktif
          </Badge>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1 tabular-nums">
        {price}
        {stock !== null && <> · {variantStockText(stock)}</>}
        <Icon name="chevron-right" size="sm" className="text-default-secondary" aria-hidden />
      </span>
    </button>
  )
}
