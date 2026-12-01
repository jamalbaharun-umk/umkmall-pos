/** The full names under a chart whose bars are labelled by rank (`rankedNames` in lib/chart-names.ts). */
export function ChartNames({ names, label }: { names: string[] | null; label?: string }) {
  if (!names) return null
  return (
    <ol aria-label={label ? `Nama ${label.toLowerCase()} lengkap` : 'Nama lengkap'} className="mt-2 grid gap-1 text-sm">
      {names.map((n, i) => (
        <li key={`${i}-${n}`} className="flex gap-2">
          <span className="w-5 shrink-0 text-right tabular-nums text-default-secondary">{i + 1}</span>
          <span className="min-w-0 break-words">{n}</span>
        </li>
      ))}
    </ol>
  )
}
