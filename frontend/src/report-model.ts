import type { AdminBookingRow, AdminCard, AdminEntry, Breakdown, Stats } from './contract'

export type BranchStats = Stats & { periods: Stats[] }

export function compareBranches(items: Stats[]) {
  const branches = new Map<string, BranchStats>()
  for (const item of items) {
    const row = branches.get(item.branchId)
    if (!row) {
      branches.set(item.branchId, { ...item, periods: [item] })
      continue
    }
    row.periods.push(item)
    row.bookings += item.bookings
    row.used += item.used
    row.cancelled += item.cancelled
    row.usedMinutes += item.usedMinutes
    row.availableMinutes += item.availableMinutes
    if (item.from < row.from) row.from = item.from
    if (item.to > row.to) row.to = item.to
  }
  for (const row of branches.values()) {
    row.usedMinutes = Math.round(row.usedMinutes * 100) / 100
    row.utilization =
      row.availableMinutes > 0 ? Math.min(1, row.usedMinutes / row.availableMinutes) : null
    row.periods.sort((a, b) => a.from.localeCompare(b.from))
  }
  return Array.from(branches.values())
}

// S02 omits branches without ledger entries. Keep all branches in the selected scope for comparison.
export function pointBranches(groups: Breakdown[], branches: AdminCard[]) {
  const rows = new Map(groups.map((g) => [g.branchId, g]))
  for (const branch of branches) {
    if (!rows.has(branch.id))
      rows.set(branch.id, {
        branchId: branch.id,
        label: branch.name,
        memberId: null,
        booked: 0,
        returned: 0,
        net: 0,
        topup: 0,
        passBought: 0,
        passReturned: 0,
      })
  }
  const unassigned = rows.get(null)
  rows.delete(null)
  return { rows: Array.from(rows.values()), unassigned }
}

export function passBookings(bookings: AdminBookingRow[]) {
  const groups = new Map<string, AdminBookingRow[]>()
  for (const booking of bookings) {
    if (!booking.passId) continue
    const group = groups.get(booking.passId)
    if (group) group.push(booking)
    else groups.set(booking.passId, [booking])
  }
  return groups
}

export function usage(bookings: AdminBookingRow[]) {
  const upcoming = bookings
    .filter((b) => b.status === 'SCHEDULED')
    .sort((a, b) => a.start.localeCompare(b.start))
  const cancelled = bookings.filter((b) => b.status === 'CANCELLED').length
  return { upcoming, cancelled, used: bookings.length - upcoming.length - cancelled }
}

export function ledgerTotals(entries: AdminEntry[]) {
  const result = { booked: 0, returned: 0, net: 0, topup: 0, passBought: 0, passReturned: 0 }
  const fields = {
    BOOK: 'booked',
    BOOK_RETURN: 'returned',
    TOPUP: 'topup',
    BUY_PASS: 'passBought',
    PASS_RETURN: 'passReturned',
  } as const
  for (const entry of entries) result[fields[entry.kind]] += Math.abs(entry.delta)
  result.net = result.booked - result.returned
  return result
}
