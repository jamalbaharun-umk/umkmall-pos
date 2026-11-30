import { Chip, TextField } from '@umkmall/ui/primitives'
import type { Category } from './-api'
import { categoryHint } from './-category-hint'

const OTHER = 'lainnya'
export const MAX_CUSTOM_CATEGORY = 40

/**
 * The expense's category as chips (a7-04): the fixed list, then the names the store gave its own "Lainnya"
 * expenses, so a repeat cost is one tap. Choosing Lainnya opens a field for a new name.
 */
export function CategoryPicker({
  legend,
  categories,
  customNames,
  category,
  customName,
  onChange,
  error,
  customError,
}: {
  legend: string
  categories: Category[]
  customNames: string[]
  category: string
  customName: string
  onChange: (category: string, customName: string) => void
  error?: string
  customError?: string
}) {
  const own = category === OTHER && customNames.includes(customName.trim())
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm text-default-secondary">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {categories
          .filter((c) => c.category !== OTHER)
          .map((c) => (
            <Chip key={c.category} state={category === c.category ? 'active' : 'default'} onClick={() => onChange(c.category, '')}>
              {c.label}
            </Chip>
          ))}
        {customNames.map((n) => (
          <Chip key={`own:${n}`} state={own && customName.trim() === n ? 'active' : 'default'} onClick={() => onChange(OTHER, n)}>
            {n}
          </Chip>
        ))}
        {categories.some((c) => c.category === OTHER) && (
          <Chip state={category === OTHER && !own ? 'active' : 'default'} onClick={() => onChange(OTHER, '')}>
            {customNames.length ? 'Lainnya (nama baru)' : 'Lainnya'}
          </Chip>
        )}
      </div>
      {categoryHint(category) && <p className="text-sm text-default-secondary">{categoryHint(category)}</p>}
      {category === OTHER && !own && (
        <>
          <TextField
            label="Nama kategori (boleh kosong)"
            placeholder="mis. Iuran RT, Servis kulkas"
            value={customName}
            maxLength={MAX_CUSTOM_CATEGORY}
            error={customError}
            onChange={(e) => onChange(OTHER, e.target.value)}
          />
          <p className="text-sm text-default-secondary">Nama ini muncul lagi sebagai pilihan lain kali.</p>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-default-error">
          {error}
        </p>
      )}
    </fieldset>
  )
}
