// P1284 — who an account is in Eterna, for its own Pay page: comp level, the product on a policy, and what Eterna paid.
// The Agents page may guess by name, and a leader can put that right. Pay may not: a wrong guess shows somebody else's pay. So an account is somebody in Eterna
// only once that's settled (pay_ties): their confirmed sign-in email stands on Eterna's own row, an admin said so, or it's the person the bot is signed in as.
// What anybody can type or join (a name, a license number, a row on the Agents page) only ever makes a question for an admin. Packed with door1237.js.
import { nameKey, nameOf, npnOf, programOf } from './door1237.js'

const words = v => { const w = nameKey(nameOf(v) || v).split(' ').filter(Boolean), tail = w.length > 2 && /^(jr|sr|ii|iii|iv)$/.test(w[w.length - 1]) ? w.pop() : ''; return { w, tail } }
const last = w => w[w.length - 1]
// One name, or the same one with the middle left out. Two different middle names are two people, and so are a Jr and a Sr.
export function fits(a, b) {
  const x = words(a), y = words(b), m = x.w.slice(1, -1), n = y.w.slice(1, -1)
  if (!x.w.length || !y.w.length || (x.tail && y.tail && x.tail !== y.tail)) return false
  if (x.w.join(' ') === y.w.join(' ')) return true
  if (x.w.length < 2 || y.w.length < 2 || x.w[0] !== y.w[0] || last(x.w) !== last(y.w)) return false
  return !m.length || !n.length || (m.length === n.length && m.every((v, i) => v.startsWith(n[i]) || n[i].startsWith(v)))
}
// Alike enough for an email to settle it: the same last name, or one first name begins the other. A leader's own email can stand on a recruit's line.
export function near(a, b) {
  const x = words(a).w, y = words(b).w; if (!x.length || !y.length) return false
  return last(x) === last(y) || (x[0].length > 1 && y[0].length > 1 && (x[0].startsWith(y[0]) || y[0].startsWith(x[0])))
}
const all = row => [row.name, ...(row.also || [])]
const anyFits = (names, row) => names.some(n => all(row).some(r => fits(n, r)))
// Their row: the same license number. Where one of the two has none, a name Eterna itself wrote for them, and only when nobody else in Eterna has it.
export const isTheirs = (p, row) => !!p.tie && (p.tie.npn && row.npn ? p.tie.npn === row.npn : !!p.tie.clear && anyFits(p.tie.names || [], row))
// The owner is nobody's teammate: a row that is or may be theirs is in no list, question or count on the Agents page.
export function isOwner(p, row) {
  if (p.tie?.npn && row.npn) return p.tie.npn === row.npn
  return (!!row.npn && npnOf(p.npn) === row.npn) || anyFits([p.name, ...(p.tie?.names || [])], row)
}
export const ownerIn = ctx => (ctx.pay?.people || []).find(p => p.owner) || null
// P1289: also where Pay is off, or they don't write business: never somebody who comes in from Eterna.
export const bossIn = ctx => ownerIn(ctx) || ctx.owner || null
// A page that shows names alone (policies): the one account it can only be, or nobody.
export function accountOn(row, ctx) { const hit = (ctx.pay?.people || []).filter(p => !p.owner && isTheirs(p, row)); return hit.length === 1 ? hit[0] : null }

// Who else in Eterna goes by these names, by license number: on this page, and on the Agents page. ctx.pay.others: [name, license number, whose account it is].
// P1289: everybody in Eterna is on the Agents page now, so their own line there isn't somebody else.
const othersOf = (drop, ctx, me, names, npn) => {
  const same = v => names.some(n => fits(n, v)), here = drop.rows.filter(r => same(r.name))
  return { same, here, others: new Set([...here.map(r => r.npn), ...(ctx.pay.others || []).filter(([k, , a]) => !(me && a === me) && same(k)).map(([, n]) => n)].filter(n => n && n !== npn)) }
}
// P1286: what Contracting says about one person on the Agents page, with or without an account: their level, their program, and how Eterna writes them. Their own Pay
// page never reads this, it's for their Team Leaders. twin: somebody else goes by that name too, so a page of names is never theirs. Not known: left out.
export function payLevelOf(drop, row, id, ctx) {
  const { here, others } = othersOf(drop, ctx, null, all(row), row.npn)
  const twin = !row.npn ? null : others.size ? true : here.every(r => r.npn) ? false : null
  return { p: id, name: row.name, ...(row.also?.length ? { also: row.also.slice(0, 5) } : {}), ...(row.npn ? { npn: row.npn } : {}), ...(twin != null ? { twin } : {}), ...(row.tier ? { level: row.tier } : {}), ...(programOf(row.program) ? { program: programOf(row.program) } : {}) }
}

// What Contracting or Onboarding says about who is who: [{ a: account, t: their tie, key, nk, name, also, npn, twin, how, level, program }]. With t it was settled before.
// Without it: how says what settles it now, and no how is a question. page: [{ row, id: their row on the Agents page }], everybody on the page once.
export function whoIn(drop, page, ctx) {
  const full = drop.type === 'contracting', team = ctx.pay?.people || [], owner = ownerIn(ctx), out = []
  if (!full && drop.type !== 'onboarding') return out
  const say = (p, row, x = {}) => {
    const nk = `~${nameKey(row.name)}`, names = p.tie ? all(row).filter(n => (p.tie.names || []).some(o => near(o, n))) : all(row)
    out.push({ a: p.id, ...(p.tie ? { t: p.tie.id } : {}), key: row.npn || nk, nk, ...(names.length ? { name: names[0], also: names.slice(1, 6) } : {}), npn: row.npn || null, ...(full ? { level: row.tier || null, program: programOf(row.program) } : {}), ...x })
  }
  // Somebody else in Eterna with that name too: a page of names is then never theirs. No is only said after a look at a whole page; anything unclear is left open
  const twin = (me, names, npn, row) => {
    const { same, here, others } = othersOf(drop, ctx, me, names, npn)
    if (npn ? others.size : others.size > 1) return true
    // a leader said that name isn't theirs: then it's somebody else, unless the whole page has that name once and this is it
    const line = team.find(p => p.id === me)?.person
    if (!(full && row && here.every(r => all(row).includes(r.name))) && (ctx.answers || []).some(a => (!a.person_id || a.person_id !== line) && same(a.key) && (!npn || a.npn !== npn))) return true
    return full && !others.size && (here.length < 2 || here.every(r => r.npn)) ? false : null
  }
  const boss = [], open = [], mine = new Map()
  for (const x of page) {
    if (owner && isOwner(owner, x.row)) { boss.push(x.row); continue }
    const t = team.filter(p => !p.owner && isTheirs(p, x.row))
    if (t.length === 1) mine.set(t[0], [...(mine.get(t[0]) || []), x.row]); else if (!t.length) open.push(x)
  }
  const pick = (p, rows) => rows.find(r => r.npn && r.npn === p.tie?.npn) || (rows.length === 1 ? rows[0] : null)
  if (owner) {
    const row = owner.tie ? pick(owner, boss) : boss.filter(r => r.you).length === 1 ? boss.find(r => r.you) : boss.length === 1 ? boss[0] : null
    if (row && (full || owner.tie)) say(owner, row, { twin: twin(owner.id, [...all(row), ...(owner.tie?.names || [])], row.npn || owner.tie?.npn, row), ...(owner.tie ? {} : { how: row.you ? 'you' : 'name' }) })
  }
  for (const p of team.filter(q => !q.owner && q.tie)) {
    const row = pick(p, mine.get(p) || []), t = twin(p.id, [...(p.tie.names || []), ...(row ? all(row) : [])], p.tie.npn || row?.npn, row)
    if (row) say(p, row, { twin: t }); else if (t != null) out.push({ a: p.id, t: p.tie.id, twin: t })
  }
  const free = team.filter(p => !p.owner && !p.tie)
  for (const { row, id } of open) {
    // the email on Eterna's own row: only their line has it, and only that account signs in with it
    if (!full) {
      const hit = row.email ? free.filter(p => p.mail === row.email) : []
      if (hit.length === 1 && open.filter(x => x.row.email === row.email).length === 1) say(hit[0], row, { twin: twin(hit[0].id, all(row), row.npn), ...(all(row).some(n => near(hit[0].name, n)) || (row.npn && npnOf(hit[0].npn) === row.npn) ? { how: 'email' } : {}) })
      continue
    }
    for (const p of free.filter(q => (id && q.person === id) || (row.npn && npnOf(q.npn) === row.npn) || anyFits([q.name], row)).slice(0, 4)) say(p, row, { twin: twin(p.id, all(row), row.npn, row) })
  }
  return out
}
// their names, for the lists they must not be in
export const ownerNames = (page, ctx) => { const o = ownerIn(ctx); return o ? [...new Set(page.filter(x => isOwner(o, x.row)).flatMap(x => all(x.row).map(nameKey)))] : [] }
