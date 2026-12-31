// P1286 — Team on the Pay page, pure (node --test reads it): who is on the list this month, and what a row says. The numbers are pay_team's (417), nothing is worked out here.
import { deals, whole } from './pay1243.js'

const has = p => p.deals > 0 || p.expected > 0 || p.paid !== 0 || p.late > 0 || p.unsure > 0
// on = somebody with something this month, in the order it came (most submitted first). rest = everybody else, A to Z.
export const splitTeam = (people = []) => ({ on: people.filter(has), rest: people.filter(p => !has(p)).sort((a, b) => a.name.localeCompare(b.name)) })
// What Eterna paid isn't in for them and they marked nothing: that isn't $0, it's not known.
export const paidOf = p => (p.real || p.paid !== 0 ? whole(p.paid) : null)
// Deals the expected number leaves out: no number yet, or it should have been in by now.
export const notIn = p => (p.unsure + p.late > 0 ? `${p.unsure + p.late} not counted` : null)
export const levelOf = p => (p.level ? { n: p.level, on: p.program && p.program !== 'Not sure' ? p.program : null } : null)
export const rowWord = p => [`${p.name}.`, p.level ? `Comp level ${p.level}.` : 'No comp level yet.', `${whole(p.sold)} submitted on ${deals(p.deals)}, ${whole(p.expected)} expected${notIn(p) ? ` with ${notIn(p)}` : ''}, ${paidOf(p) ? `${paidOf(p)} paid` : 'what Eterna paid isn’t in'}.`].join(' ')
// The picker: everybody A to Z. Two people with one name are told apart by their level and by who has an account.
export function pickList(people = []) {
  const names = people.map(p => p.name.toLowerCase()), twin = p => names.filter(n => n === p.name.toLowerCase()).length > 1
  return [{ value: 'team', label: 'Everyone' }, ...[...people].sort((a, b) => a.name.localeCompare(b.name)).map(p => ({ value: p.id, label: p.name, sub: [p.level ? `Comp level ${p.level}` : 'No comp level yet', twin(p) && (p.account ? 'has an Ohvara account' : 'no Ohvara account')].filter(Boolean).join(', ') }))]
}
