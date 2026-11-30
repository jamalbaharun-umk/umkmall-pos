import { Badge } from '@umkmall/ui'

const STATUS = {
  draft: ['Belum datang', 'warning'],
  approved: ['Barang masuk', 'success'],
  cancelled: ['Dibatalkan', 'light'],
} as const
// A stock count shares the statuses, in its own words (a6-15: "draf" and "datang" mean nothing for a count).
const COUNT_LABEL: Partial<Record<keyof typeof STATUS, string>> = { draft: 'Belum disetujui', approved: 'Disetujui' }

export const STATUS_OPTIONS = Object.entries(STATUS).map(([value, [label]]) => ({ value, label }))

export function StatusBadge({ status, count = false }: { status: keyof typeof STATUS; count?: boolean }) {
  const [label, color] = STATUS[status]
  return (
    <Badge color={color} size="small">
      {(count && COUNT_LABEL[status]) || label}
    </Badge>
  )
}

/** Lakasir's list date filter: inclusive start / end day against a timestamp (browser local days). */
export const inDays = (iso: string, from: string, to: string) => {
  const day = new Date(iso).toLocaleDateString('sv-SE') // YYYY-MM-DD
  return (!from || day >= from) && (!to || day <= to)
}
