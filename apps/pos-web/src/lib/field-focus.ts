// F6-05 / L7-05: a refusal about one field named in the dialog, and the page brought to that field, instead of a
// generic "Periksa yang ditandai merah" with the field somewhere below the fold.

/** The first marked field in form order, as "Harga modal: Harga modal tidak boleh di atas harga jual". */
export function firstFieldMessage(
  errors: Readonly<Record<string, string | undefined>>,
  order: readonly string[],
  labels: Readonly<Record<string, string>>,
): string | null {
  const key = order.find((k) => errors[k]) ?? Object.keys(errors).find((k) => errors[k])
  if (!key) return null
  const message = errors[key]!
  const label = labels[key.split('.')[0]]
  return label && !message.toLowerCase().startsWith(label.toLowerCase()) ? `${label}: ${message}` : message
}

/** After the marked fields render: the first one scrolled into view and focused (browser only). */
export function focusFirstInvalid(root: ParentNode | null = typeof document === 'undefined' ? null : document): void {
  if (!root) return
  setTimeout(() => {
    const el = root.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.focus({ preventScroll: true })
  }, 0)
}
