// P1296 — the sample's leads by month, for "Leads worked" on Overview. Made up, like everybody else in the sample; this month's are the people on
// Leads right now, so the two agree. The real portal has every lead with the day it came in and how it went, but nobody has added them up by
// month yet (numbers.js says so).
const PAST = {   // [booked, follow up, sold, no show], Apr to Oct
  now: [[4, 3, 1, 1], [5, 4, 1, 2], [7, 4, 2, 1], [6, 5, 2, 2], [9, 6, 3, 1], [8, 5, 3, 2], [12, 7, 4, 2]],
  before: [[3, 2, 1, 1], [4, 2, 1, 1], [3, 3, 1, 1], [5, 3, 2, 1], [4, 4, 1, 2], [6, 3, 2, 1], [6, 5, 2, 1], [7, 5, 3, 1]],
}
export const KINDS = [['booked', 'Booked', 'blue'], ['follow', 'Follow up', 'yellow'], ['sold', 'Sold', 'green'], ['no_show', 'No show', 'gray']]
const NAMES = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov']
const sum = l => l.flat().reduce((a, b) => a + b, 0)
export function monthsOf(by) {
  const rows = [...PAST.now, KINDS.map(([k]) => by[k] || 0)], total = sum(rows), was = sum(PAST.before)
  return { names: NAMES, rows, before: PAST.before, total, was, more: total - was }
}
