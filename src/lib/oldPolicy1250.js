// P1250 — the old policy a client is replacing, in words: may they cancel it yet, and what's next. Pure, no React.
// The rules are the server's (391_p1250_old_policy.sql); this only says them.
import { shortDate } from './tracker1223.js'
import { hoursSummary } from './carriers.js'

export const WHY = { declined: 'was declined', withdrawn: 'was withdrawn', missed: 'missed a payment', lapsed: 'lapsed' }
export const nameOf = x => [x.first, x.last].filter(Boolean).join(' ') || 'Your client'
const firstOf = x => x.first || 'them'
export const oldOf = x => [x.old_car, x.old_num].filter(Boolean).join(' · ')

// { tone, title, sub }. tone: wait | bad | ok | quiet
export function wordsFor(x) {
  if (x.state === 'done') return { tone: 'quiet', title: `Old policy cancelled ${shortDate(x.done)}`, sub: x.done_by === 'vas' ? 'Our team made the call.' : null }
  if (x.state === 'kept') return { tone: 'quiet', title: 'Keeping the old policy', sub: `${firstOf(x) === 'them' ? 'They' : x.first} changed their mind, so nothing to cancel.` }
  if (x.state === 'ok') return { tone: 'ok', title: 'Old policy: OK to cancel now', sub: `The new one was issued ${shortDate(x.issued)} and paid ${shortDate(x.paid)}.` }
  if (x.state === 'bad') return { tone: 'bad', title: 'Old policy: don’t cancel', sub: `The new one ${WHY[x.bad] || 'fell through'}${x.bad_on ? ` ${shortDate(x.bad_on)}` : ''}. They still need the old one.` }
  return { tone: 'wait', title: 'Old policy: don’t cancel yet', sub: x.paid ? `First payment cleared ${shortDate(x.paid)}. Is the new one issued?` : x.issued ? `Issued ${shortDate(x.issued)}. Waiting for the first payment.` : 'Waiting for the new one to be paid.' }
}
// Once it's OK: who calls, and where it stands.
export function callWords(x, when = at => at) {
  if (x.ours) return x.on_it ? 'Our team is on it now.' : x.booked ? `Our team calls ${when(x.booked)}.` : 'Our team makes this call. You’ll hear when it’s done.'
  return `Call ${x.old_car || 'the old carrier'} with your client on the line.`
}
export function lineOf(x) {
  const hours = x.line?.hours && x.line.tz ? hoursSummary(x.line.hours, x.line.tz) : ''
  return { phone: x.line?.phone || null, hours: hours || null }
}
// The Clients page: what's theirs to do first, what only waits in a fold. Settled ones stay on the client.
export function split(items) {
  const open = (items || []).filter(x => !['done', 'kept'].includes(x.state)), n = x => (x.state === 'ok' ? 0 : 1)
  const mine = x => x.state === 'bad' || (x.state === 'ok' && !x.ours) || !!x.ask || (!!x.pick && !x.call)   // P1281: a question or a time to pick is theirs too
  return { now: open.filter(mine).sort((a, b) => n(a) - n(b)), waiting: open.filter(x => x.state === 'wait' && !mine(x)), ours: open.filter(x => x.state === 'ok' && x.ours) }
}
export const forClient = (items, id) => (items || []).filter(x => x.client && x.client === id).reverse()
export const forSheet = (items, id) => (items || []).filter(x => x.sheet === id).reverse()
