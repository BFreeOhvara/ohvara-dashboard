// P1240 — policies that need saving, in words: what's wrong, since when, what to do. One line each, worst first. Pure, no React.
import { clientWord, eternaWord, RANK } from './doorPolicies1240.js'
import { shortDate } from './tracker1223.js'
export { clientWord }

export const dollars = n => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`
export const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
export const policies = n => many(n, 'policy', 'policies')
const nameOf = x => x.first || 'the client'

// P1262: gone for good (Eterna cancelled it or charged it back), and waiting on something from us. Both go by Eterna's own word.
export const lostOf = x => (x.cls === 'lapsed' && eternaWord(x.word)?.lost) || null
const needs = x => x.cls === 'underwriting' && !!eternaWord(x.word)?.act
// What can still be saved comes first, what's lost comes last.
const order = x => (lostOf(x) ? 0.5 : needs(x) ? 3.5 : RANK[x.cls] || 0)
const worstFirst = list => [...list].sort((a, b) => order(b) - order(a))
// { what, todo, tone }
export function wordsFor(x) {
  const since = x.since ? shortDate(x.since) : null, on = since ? ` ${since}` : '', of = since ? ` since ${since}` : '', who = nameOf(x), car = x.carrier || 'the carrier'
  const lost = lostOf(x)
  const [what, todo] = lost ? [lost === 'chargeback' ? `Lost, charged back${on}` : `Lost, cancelled${on}`, 'There’s nothing to save on this one.']
    : needs(x) ? [`Action needed${of}`, `Open it in Eterna and send ${car} what it’s missing.`] : {
    lapsed: [`Lapsed${on}`, `Call ${who} and ask about getting it back on.`],
    missed: [`Payment missed${on}`, `Call ${who}, get a new draft date.`],
    declined: [`Declined${on}`, `Call ${who} about another carrier.`],
    approved: [`Approved, not in force yet${of}`, x.draft ? `Make sure the ${shortDate(x.draft)} draft is ready with ${who}.` : `Call ${who} and set the first payment.`],
    underwriting: [`In underwriting${of}`, `Check what ${car} still needs from ${who}.`],
    pending: [`Pending${of}`, `Check what ${car} is waiting on.`],
  }[x.cls] || ['Needs a look', `Check it with ${car}.`]
  return { what: x.times > 1 ? `${what}, ${x.times === 2 ? 'second' : x.times === 3 ? 'third' : `${x.times}th`} time` : what, todo, tone: order(x) > 3 || lost ? 'rose' : 'warn' }
}
export const DID = { called: 'Called', fixed: 'Said it’s fixed', working: 'Working on it', no_reach: 'Can’t reach them', keep: 'Leader said keep trying', vas: 'Given to our team', offer: 'Offered to a teammate', took: 'Took it on', passed: 'Passed on it', back: 'Given back' }
export function dayWord(day, today = new Date().toLocaleDateString('en-CA')) {
  const n = Math.round((Date.parse(today) - Date.parse(day)) / 86400000)
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : shortDate(day)
}
export const lastWord = (l, today) => (l ? `${DID[l.act] || 'Updated'}, ${dayWord(l.day, today)}` : null)

// An agent's list split into what to work now and what only waits for Eterna to catch up.
export function splitMine(d) {
  const wait = x => !!x.fixed && x.days < (d.leader_days || 3)
  const items = worstFirst(d?.items || [])
  return { now: items.filter(x => !wait(x) && !x.vas), waiting: items.filter(x => wait(x) && !x.vas), ours: [...items.filter(x => x.vas), ...(d?.ours || [])] }
}
export const apOf = list => list.reduce((t, x) => t + (Number(x.ap) || 0), 0)
export const savedWord = s => (s?.n ? `${s.n} saved this month, ${dollars(s.ap)} AP` : null)

// A leader's groups. 2 = pick who tries next, 1 = waited, 0 = with the agent (or already on its way). What's lost is apart: nobody tries next on it.
export const splitTeam = items => { const l = n => worstFirst(items.filter(x => x.level === n && !lostOf(x))); return { pick: l(2), waited: l(1), rest: l(0), lost: items.filter(x => !!lostOf(x)) } }
export function whereWord(x) {
  if (x.vas) return 'Our team is calling them'
  if (x.offer) return `Offered to ${x.offer.to}, ${dayWord(x.offer.day)}`
  if (!x.seen) return x.holder ? `${x.holder} can’t see it anymore` : x.left ? `${x.agent} left the team` : `${x.agent} isn’t on Ohvara, so they can’t see this`
  const who = x.holder || x.agent
  if (x.last) return `${who}: ${lastWord(x.last)}`
  return x.days > 0 ? `${who} hasn’t touched it in ${many(x.days, 'day')}` : `With ${who}`
}
