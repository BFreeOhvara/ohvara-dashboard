// P1289 — everybody in Eterna is in Ohvara. This file is who a row in Eterna is about, and who is new. Pure, packed with door1237.js.
// The order, and what each can prove:
//   1. the license number. Eterna's own always. One a leader wrote only with a name that can be theirs. One somebody typed for themselves never (typed): license numbers are
//      public, so that's a question, until the registry has checked it, or Eterna has it with the email they confirmed (P1300)
//   2. the phone or email, with the same first name: a couple can share both. An email an account hasn't confirmed never gets here (door_ctx)
//   3. what a leader said
//   4. the name Eterna itself wrote for somebody before (as), when it can't mean anybody else
// A name somebody in Ohvara has proves nothing: a leader is asked, once. Nobody alike = somebody new, who comes in quietly.
import { keyOf, shortFor } from './door1237.js'
import { isTheirs } from './payWho1284.js'
import { looksLike, sameFirst, wordsIn } from './names1289.js'
import { near } from './trackerImport1223.js'

const digits = v => String(v ?? '').replace(/\D/g, ''), mail = v => String(v || '').trim().toLowerCase()
const mailsOf = p => [p.email, ...(p.mails || [])].map(mail).filter(Boolean)   // mails = P1300: the insurance email they confirmed with a link, when they sign in with another one
export const namesOf = row => [...new Set([row.name, ...(row.also || [])])]
export const keysOf = row => [...new Set(namesOf(row).map(keyOf).filter(Boolean))]

// Two license numbers are two people. Only a number Eterna itself has for them is sure: one somebody typed in Ohvara can be wrong, so then it's asked.
const apart = (p, row) => !!(p.npn && row.npn && p.npn !== row.npn)
// Somebody a leader took off the team stays off: they only count when it's nobody else on it. Two license numbers are two people, so then they still can be the one a
// page means that has the name alone.
const here = l => l.filter(p => p.out !== 'left' || !l.some(q => q.out !== 'left' && !(p.npn && q.npn && p.npn !== q.npn)))
const ids = l => l.map(p => p.id), once = l => [...new Set(l)], called = p => [p.name, ...(p.aliases || [])]
const knows = (p, row) => (p.as || []).some(k => keysOf(row).includes(k))   // Eterna itself wrote that name for them
const named = (p, row) => called(p).some(n => keysOf(row).includes(keyOf(n)))
const alike = (f, p, row) => knows(p, row) || named(p, row) || called(p).some(n => namesOf(row).some(m => f(n, m)))
const sameHand = (p, row) => alike(sameFirst, p, row), sameNumber = (p, row) => alike((n, m) => (Math.min(wordsIn(n), wordsIn(m)) < 2 ? sameFirst(n, m) : looksLike(n, m)), p, row)

const elseOf = told => ({ fresh: true, ...(told.of?.length ? { not: told.of } : {}) })   // somebody new, and none of those the leader was asked about
// What can be proven. null = nothing here says who it is.
function proven(row, ctx) {
  const people = ctx.people || [], keys = keysOf(row), told = (ctx.answers || []).find(a => keys.includes(a.key) && (a.npn || null) === (row.npn || null))
  const said = told?.person_id && people.some(p => p.id === told.person_id) ? { id: told.person_id, by: 'told' } : null
  const own = here(people.filter(p => knows(p, row) && !apart(p, row)))
  // one of them = it's them. More than one, two license numbers, or another name: a leader is asked, and what they said stands
  if (row.npn) {
    const l = here(people.filter(p => p.npn === row.npn)), eterna = l.filter(p => p.seen?.npn), fit = eterna.length ? eterna : l.filter(p => !p.typed && sameNumber(p, row))
    const other = eterna.length ? [] : own.filter(p => !l.includes(p))   // only typed here, and Eterna has somebody else under that very name
    if (fit.length === 1 && !other.length) return { id: fit[0].id, by: 'npn' }
    // P1300: they typed the number themselves, and Eterna has it with the email they confirmed. Anybody can look up a number; only they could open that link
    const mailed = eterna.length || !row.email ? [] : l.filter(p => mailsOf(p).includes(row.email) && sameHand(p, row)); if (mailed.length === 1) return { id: mailed[0].id, by: 'email' }
    if (l.length && said) return said
    if (l.length && told && (told.unsure || fit.length)) return { no: true }
    if (l.length && !told) return { ask: once(ids([...l, ...other])) }
  }
  for (const [k, is] of [['phone', p => digits(p.phone).slice(-10) === row.phone], ['email', p => mailsOf(p).includes(row.email)]]) {
    const l = row[k] ? here(people.filter(is)) : [], fit = l.filter(p => !apart(p, row) && sameHand(p, row)), has = fit.filter(p => knows(p, row)); if (!l.length) continue
    const hit = has.length === 1 ? has : fit
    return hit.length === 1 ? { id: hit[0].id, by: k } : said || (told ? (fit.length ? { no: true } : elseOf(told)) : { ask: ids(fit.length ? fit : l) })
  }
  // The name alone, and it can mean somebody else too: a question is open about another license number under that very name (so there are two of them in Eterna, whoever the
  // other one turns out to be), or somebody here has it and Eterna never named them, or somebody who stays out (Invalid) has it with their own number.
  // A page can have only one of the two with their number, and doesn't settle it either
  const open = !own.length ? [] : [...(ctx.open || []), ...(own.every(p => p.npn) ? ctx.others || [] : [])].filter(a => a.npn && keys.includes(a.key) && !own.some(p => p.npn === a.npn)), asked = open.flatMap(a => a.of || []), who = once(open.flatMap(a => a.who || [])), more = who.length ? { who } : {}
  const rival = !own.length ? [] : people.filter(p => !own.includes(p) && !apart(p, row) && (asked.includes(p.id) || (!row.npn && p.out !== 'left' && !(p.as || []).length && named(p, row)))), may = [...own, ...rival], alone = may.length === 1 && !open.length
  if (told) {
    // An answer is about the people there were. Somebody Eterna has under that very name since then: the name alone is asked once more (again), a license number isn't.
    const later = l => l.filter(p => !(told.of || []).includes(p.id) && p.id !== told.person_id)
    if (told.unsure) return alone ? { id: own[0].id, by: 'eterna' } : later(may).length ? { ask: ids(may), ...more, again: true } : { no: true }   // "Not sure" which of two: left out
    if (said) return row.npn || !later(may).length ? said : { ask: once([said.id, ...ids(may)]), ...more, again: true }
    return later(may).length === 1 && later(own).length === 1 ? { id: later(own)[0].id, by: 'eterna' } : later(may).length ? { ask: ids(may), ...more, again: true } : elseOf(told)   // "Someone else": whoever came in since is them, never one of those the leader was asked about
  }
  return !own.length ? null : alone ? { id: own[0].id, by: 'eterna' } : { ask: ids(may), ...more }
}
// An account on the team that isn't on the Agents page yet (a leader can be one), and people in Ohvara who could be this one: only a leader knows.
function maybe(row, ctx, taken) {
  const names = namesOf(row), team = ctx.team || []
  const pay = (ctx.pay?.people || []).filter(p => !p.owner && isTheirs(p, row)).map(p => p.id)   // settled on Pay already
  const sure = team.filter(a => pay.includes(a.id) || (row.npn && a.npn === row.npn && names.some(n => looksLike(a.name, n) || keyOf(a.name) === keyOf(n))) || (row.email && a.mail === row.email && names.some(n => sameFirst(a.name, n)))); if (sure.length === 1) return { acc: sure[0].id }
  const free = (ctx.people || []).filter(p => !taken.has(p.id) && !(apart(p, row) && p.seen?.npn))
  // Eterna writes one person's name one way, so for somebody who's in it already only the short form of the same name is worth a question
  const same = free.filter(p => named(p, row)), like = same.length ? same : free.filter(p => called(p).some(n => names.some(m => ((p.as || []).length ? shortFor(n, m) : near(n, m)))))
  const who = team.filter(a => names.some(n => keyOf(a.name) === keyOf(n) || shortFor(a.name, n)))
  return like.length || who.length ? { ask: ids(like).slice(0, 6), who: ids(who).slice(0, 4) } : { fresh: true }
}
// Everybody on one page, each row once (tidyRows): { id, by } | { ask, who } | { acc } | { fresh } | { no }.
// An email or phone that's on two people's rows says nothing about either.
export function whoAll(all, ctx) {
  const many = k => new Set(all.map(r => r[k]).filter((v, i, l) => v && l.indexOf(v) !== i)), emails = many('email'), phones = many('phone')
  const rows = all.map(r => (emails.has(r.email) || phones.has(r.phone) ? { ...r, email: emails.has(r.email) ? null : r.email, phone: phones.has(r.phone) ? null : r.phone } : r))
  const got = rows.map(r => proven(r, ctx)), taken = new Set(got.filter(m => m?.id).map(m => m.id)), out = got.map((m, i) => m || maybe(rows[i], ctx, taken))
  // known by the name alone, and that very name is on this page twice: it can be either of them
  const twin = i => rows.some((r, j) => j !== i && keysOf(r).some(k => keysOf(rows[i]).includes(k)))
  out.forEach((m, i) => { if (m.by === 'eterna' && !(ctx.people || []).find(p => p.id === m.id)?.npn && twin(i)) out[i] = { ask: [m.id], who: [] } })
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
// An email somebody else here has isn't theirs. not: a leader said it's none of these, so the database doesn't take them for one of those either.
export const freshOf = (row, ctx, m = {}) => ({ id: ctx.id ? ctx.id() : globalThis.crypto.randomUUID(), name: row.name, npn: row.npn || null, email: row.email && !(ctx.people || []).some(p => mailsOf(p).includes(row.email)) ? row.email : null, as: keysOf(row), ...(m.acc ? { acc: m.acc } : {}), ...(m.not?.length ? { not: m.not } : {}) })
// What a run proved about somebody: the names Eterna has for them, and their license number there. (It counts as Eterna's own once it's the one on their row.)
export const tagOf = (row, p) => ({ as: keysOf(row), ...(row.npn && (!p?.npn || p.npn === row.npn) ? { npn: row.npn } : {}) })
// More new people at once than a team grows in a day, on a page that was read before: somebody looks first. The first read brings everybody.
export function tooMany(n, type, ctx) { const known = (ctx.people || []).filter(p => p.seen?.[type]).length; return known > 9 && n > Math.max(10, known / 4) ? `${n} people nobody has seen before came in at once.` : null }
// Contracting with their number on it, and somebody who came in before under that very name and without a number (from a page that has names alone, or from Contracting
// before it had numbers): one person. Not when a leader was asked about that name and said they aren't the same. [stays, joins]
export function joinsOf(rows, who, ctx) {
  const taken = new Set(who.filter(m => m.id).map(m => m.id)), out = []
  rows.forEach((row, i) => {
    const m = who[i], keys = keysOf(row); if (!m.id || !row.npn || m.by === 'eterna' || rows.some((r, j) => j !== i && keysOf(r).some(k => keys.includes(k)))) return
    const l = (ctx.people || []).filter(p => p.id !== m.id && !p.npn && (p.as || []).some(k => keys.includes(k)))
    if (l.length === 1 && l[0].out === 'eterna' && (l[0].seen?.contracting || l[0].seen?.policies) && !taken.has(l[0].id) && !(ctx.answers || []).some(a => keys.includes(a.key) && (a.of || []).includes(l[0].id) && (a.of.includes(m.id) || (a.npn === row.npn && a.person_id !== l[0].id)))) out.push([m.id, l[0].id])
  })
  return out
}
