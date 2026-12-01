import type { ReceivableSummary } from '../pelanggan/-api'

/** The kasbon still owed, the most overdue first, then the earliest due date (F4-05: the collector starts at the oldest). */
export const collectorRows = (rows: ReceivableSummary[]) =>
  rows
    .filter((r) => r.rest > 0)
    .sort((a, b) => b.overdueDays - a.overdueDays || a.dueDate.localeCompare(b.dueDate) || a.memberName.localeCompare(b.memberName, 'id'))
