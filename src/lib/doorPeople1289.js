// P1289 — everybody in Eterna is in Ohvara. This file is who a row in Eterna is about, and who is new. Pure, packed with door1237.js.
// The order, and what each can prove: the license number; the phone or email, unless the license numbers differ or the names aren't alike; what a leader said;
// the name Eterna itself wrote for somebody before (as). A name somebody in Ohvara has proves nothing: a leader is asked, once. Nobody alike = somebody new, who
// comes in quietly.
import { nameKey, shortFor } from './door1237.js'
import { isTheirs, near as akin } from './payWho1284.js'
import { near } from './trackerImport1223.js'

const digits = v => String(v ?? '').replace(/\D/g, ''), mail = v => String(v || '').trim().toLowerCase()
export const namesOf = row => [...new Set([row.name, ...(row.also || [])])]
export const keysOf = row => [...new Set(namesOf(row).map(nameKey).filter(Boolean))]
// Two license numbers are two people. Only a number Eterna itself has for them is sure: one somebody typed in Ohvara can be wrong, so then it's asked.
const apart = (p, row) => !!(p.npn && row.npn && p.npn !== row.npn)
// Somebody a leader took off the team stays off: they only count when it's nobody else on it. Two license numbers are two people, so then they still can be the one a
// page means that has the name alone.
const here = l => l.filter(p => p.out !== 'left' || !l.some(q => q.out !== 'left' && !(p.npn && q.npn && p.npn !== q.npn)))
const ids = l => l.map(p => p.id), called = p => [p.name, ...(p.aliases || [])]
// A leader's own email can stand on a recruit's line in Eterna, and a couple can share a phone: with a name that isn't alike it's a question.
const alike = (p, row) => (p.as || []).some(k => keysOf(row).includes(k)) || called(p).some(n => namesOf(row).some(m => akin(n, m)))

// What can be proven. null = nothing here says who it is.
function proven(row, ctx) {
  const people = ctx.people || [], keys = keysOf(row), told = (ctx.answers || []).find(a => keys.includes(a.key) && (a.npn || null) === (row.npn || null))
  const said = told?.person_id && people.some(p => p.id === told.person_id) ? { id: told.person_id, by: 'told' } : null
  // one of them = it's them. More than one, two license numbers, or another name: a leader is asked, and what they said stands
  if (row.npn) { const l = here(people.filter(p => p.npn === row.npn)); if (l.length) return l.length === 1 ? { id: l[0].id, by: 'npn' } : said || (told ? { no: true } : { ask: ids(l) }) }
  for (const [k, is] of [['phone', p => digits(p.phone).slice(-10) === row.phone], ['email', p => mail(p.email) === row.email]]) {
    const l = row[k] ? here(people.filter(is)) : [], fit = l.filter(p => !apart(p, row) && alike(p, row)); if (!l.length) continue
    return fit.length === 1 ? { id: fit[0].id, by: k } : said || (told ? { [fit.length ? 'no' : 'fresh']: true } : { ask: ids(fit.length ? fit : l) })
  }
  const own = here(people.filter(p => (p.as || []).some(k => keys.includes(k)) && !apart(p, row)))
  if (told) {
    // An answer is about the people there were. Somebody Eterna has under that very name since then: the name alone is asked once more (again), a license number isn't.
    const later = own.filter(p => !(told.of || []).includes(p.id) && p.id !== told.person_id)
    if (told.unsure) return own.length === 1 ? { id: own[0].id, by: 'eterna' } : later.length ? { ask: ids(own), again: true } : { no: true }   // "Not sure" which of two: left out
    if (said) return row.npn || !later.length ? said : { ask: [said.id, ...ids(later)], again: true }
    return later.length === 1 ? { id: later[0].id, by: 'eterna' } : later.length ? { ask: ids(later), again: true } : { fresh: true }   // "Someone else": whoever came in since is them
  }
  return !own.length ? null : own.length === 1 ? { id: own[0].id, by: 'eterna' } : { ask: ids(own) }
}
// An account on the team that isn't on the Agents page yet (a leader can be one), and people in Ohvara who could be this one: only a leader knows.
function maybe(row, ctx, taken) {
  const names = namesOf(row), keys = keysOf(row), team = ctx.team || []
  const pay = (ctx.pay?.people || []).filter(p => !p.owner && isTheirs(p, row)).map(p => p.id)   // settled on Pay already
  const sure = team.filter(a => pay.includes(a.id) || (((row.npn && a.npn === row.npn) || (row.email && a.mail === row.email)) && names.some(n => akin(a.name, n)))); if (sure.length === 1) return { acc: sure[0].id }
  const free = (ctx.people || []).filter(p => !taken.has(p.id) && !(apart(p, row) && p.seen?.npn))
  // Eterna writes one person's name one way, so for somebody who's in it already only the short form of the same name is worth a question
  const same = free.filter(p => called(p).some(n => keys.includes(nameKey(n)))), like = same.length ? same : free.filter(p => called(p).some(n => names.some(m => ((p.as || []).length ? shortFor(n, m) : near(n, m)))))
  const who = team.filter(a => names.some(n => nameKey(a.name) === nameKey(n) || shortFor(a.name, n)))
  return like.length || who.length ? { ask: ids(like).slice(0, 6), who: ids(who).slice(0, 4) } : { fresh: true }
}
// Everybody on one page, each row once (tidyRows): { id, by } | { ask, who } | { acc } | { fresh } | { no }.
// An email or phone that's on two people's rows says nothing about either.
export function whoAll(all, ctx) {
  const many = k => new Set(all.map(r => r[k]).filter((v, i, l) => v && l.indexOf(v) !== i)), emails = many('email'), phones = many('phone')
  const rows = all.map(r => (emails.has(r.email) || phones.has(r.phone) ? { ...r, email: emails.has(r.email) ? null : r.email, phone: phones.has(r.phone) ? null : r.phone } : r))
  const got = rows.map(r => proven(r, ctx)), taken = new Set(got.filter(m => m?.id).map(m => m.id)), out = got.map((m, i) => m || maybe(rows[i], ctx, taken))
  const by = {}; out.forEach((m, i) => { if (m.id && m.by !== 'told') (by[m.id] = by[m.id] || []).push(i) })
  for (const [id, l] of Object.entries(by).filter(x => x[1].length > 1)) {
    const two = new Set(l.map(i => rows[i].npn).filter(Boolean)).size > 1, again = i => out[i].by === 'eterna' && l.some(j => j !== i && keysOf(rows[j]).some(k => keysOf(rows[i]).includes(k)))
    // one person and two license numbers on one page: each is asked. One name twice, and the page itself keeps them apart (tidyRows): the one known by its name alone is
    for (const i of l.filter(i => two || again(i))) out[i] = { ask: [id], who: [] }
  }
  return out
}
export const whoIs = (row, people, answers = [], more = {}) => whoAll([row], { people, answers, ...more })[0]

// Somebody new. Their id is made here, so everything else in the run can say it already; the database uses it, or the person who came in meanwhile.
// An email somebody else here has isn't theirs.
export const freshOf = (row, ctx, acc = null) => ({ id: ctx.id ? ctx.id() : globalThis.crypto.randomUUID(), name: row.name, npn: row.npn || null, email: row.email && !(ctx.people || []).some(p => mail(p.email) === row.email) ? row.email : null, as: keysOf(row), ...(acc ? { acc } : {}) })
// What a run proved about somebody: the names Eterna has for them, and that their license number is Eterna's own.
export const tagOf = (row, p) => ({ as: keysOf(row), ...(row.npn && (!p?.npn || p.npn === row.npn) ? { npn: true } : {}) })
// More new people at once than a team grows in a day, on a page that was read before: somebody looks first. The first read brings everybody.
export function tooMany(n, type, ctx) { const known = (ctx.people || []).filter(p => p.seen?.[type]).length; return known > 9 && n > Math.max(10, known / 4) ? `${n} people nobody has seen before came in at once.` : null }
// Contracting with their number on it, and somebody who came in from that page before it had numbers, under the same name: one person. [stays, joins]
export function joinsOf(rows, who, ctx) {
  const taken = new Set(who.filter(m => m.id).map(m => m.id)), out = []
  rows.forEach((row, i) => {
    const m = who[i], keys = keysOf(row); if (!m.id || !row.npn || m.by === 'eterna' || rows.some((r, j) => j !== i && keysOf(r).some(k => keys.includes(k)))) return
    const l = (ctx.people || []).filter(p => p.id !== m.id && !p.npn && (p.as || []).some(k => keys.includes(k)))
    if (l.length === 1 && l[0].out === 'eterna' && l[0].seen?.contracting && !taken.has(l[0].id)) out.push([m.id, l[0].id])
  })
  return out
}
