import { viewOf, viewSteps } from './team1230.js'
import { countRows } from './tracker1223.js'
import { isGone } from './personName.js'

// P1244 — one Agents page: everyone on the team, each person once, with everything known about them on one row. A row can
// come from their steps (team_tracker's people), their portal account (team_page) and the team WhatsApp (team_wa_roster).
// The server joins what it is sure about before the page reads it (team_people_match, P1264: one license number, or one
// email or phone with the same name); here the three lists meet. What only looks alike is a question for a leader ("Same
// person?"), never joined by itself.

const digits = v => String(v || '').replace(/\D/g, '').slice(-10)
const samePhone = (a, b) => digits(a).length === 10 && digits(a) === digits(b)
const phonesOf = p => [p.row?.phone, ...p.numbers.map(w => w.sender_key)]
const words = n => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const num = v => Number(v) || 0
const ORDER = { off: 0, watch: 1, none: 2, on: 3, lead: 4 }
// P1289: nothing from them in Ohvara or WhatsApp yet, so the last sale is Eterna's. It says so, next to $0 in Ohvara.
const saidOf = row => (row?.sales?.from === 'eterna' ? row.reason?.replace(/^Last deal/, 'Last sold in Eterna') : row?.reason)

// agents = team_page agents (with live status); roster = team_wa_roster rows or null; rows = the Tracker's rows (nobody
// who left); leaders = [{ id }]. → people, sorted: who needs a look first, Team Leaders last. Nobody who deleted their account (P1260).
export function teamPeople({ agents = [], roster = null, rows = [], leaders = [], period = 'month' }) {
  const lead = new Set([...(leaders || []).map(l => l.id), ...(agents || []).filter(a => a.leader).map(a => a.agent_id)])
  const wa = (roster || []).filter(w => !isGone(w)), usedWa = new Set(), usedAgent = new Set()
  const take = f => { const l = wa.filter(w => !usedWa.has(w.sender_key) && f(w)); l.forEach(w => usedWa.add(w.sender_key)); return l }
  const byName = n => { const l = wa.filter(w => !w.agent_id && w.real_name && words(w.real_name) === words(n)); return l.length === 1 ? l[0].sender_key : null }
  const taken = new Set((rows || []).flatMap(r => r.sender_keys || [])) // P1264: a number is its account's, else its own row's, never everyone's who shares that phone
  const out = (rows || []).map(r => {
    const agent = r.agent_id ? (agents || []).find(a => a.agent_id === r.agent_id) || null : null
    if (agent) usedAgent.add(agent.agent_id)
    const named = (rows || []).filter(x => words(x.name) === words(r.name)).length === 1 ? byName(r.name) : null
    const numbers = take(w => (w.agent_id ? w.agent_id === r.agent_id : r.sender_keys?.includes(w.sender_key) || (!taken.has(w.sender_key) && (samePhone(w.sender_key, r.phone) || w.sender_key === named))))
    return make({ row: r, agent, numbers })
  })
  for (const a of agents || []) if (!usedAgent.has(a.agent_id) && !isGone(a)) out.push(make({ agent: a, numbers: take(w => w.agent_id === a.agent_id) }))
  for (const w of wa) if (!usedWa.has(w.sender_key)) { usedWa.add(w.sender_key); out.push(make({ numbers: [w] })) }
  const people = out.sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.weight - a.weight || b.ap - a.ap || String(a.name).localeCompare(String(b.name)))
  for (const p of people) p.same = sameAs(p, people)
  return people

  function make({ row = null, agent = null, numbers = [] }) {
    const w = numbers[0]
    // an agent's own numbers already hold their linked WhatsApp deals; a number that isn't linked yet adds its own
    const loose = numbers.filter(n => !agent || n.agent_id !== agent.agent_id)
    const sum = k => loose.reduce((t, n) => t + num(n[period]?.[k]), 0)
    const kept = !agent && !numbers.length ? row?.sales?.[period] : null
    const sales = num(agent?.[period]?.sales) + sum('deals') + num(kept?.deals)
    const sold = num(agent?.all?.sales) > 0 || numbers.some(n => num(n.all?.deals) > 0)
    const leader = lead.has(row?.agent_id || agent?.agent_id)
    const step = row?.step || (sold ? 'selling' : 'studying')
    const needsName = !row?.agent_id && !agent && !!w && !w.named
    return {
      id: row?.id || agent?.agent_id || `wa:${w.sender_key}`, name: agent?.name || row?.name || w.name, row, agent, numbers, leader, needsName, step,
      view: leader ? 'lic' : row ? viewOf(row) : sold ? 'lic' : 'new',
      status: leader ? 'lead' : row?.status || 'none', reason: leader ? '' : saidOf(row) || (needsName ? 'Add a name to track them' : 'Nothing known yet'), weight: row?.weight || 0,
      guess: !leader && !!(row ? row.guess : !sold), // a starting step nobody has confirmed
      ap: num(agent?.[period]?.ap) + sum('ap') + num(kept?.ap), sales, appts: agent ? num(agent[period]?.appointments) : null,
      call: agent?.status === 'call',
    }
  }
}

// P1278: the email they sign in with, or the one their leader has. open = they made that account themselves and haven't confirmed the email yet.
const mailOf = p => { const l = p.row?.licensed, email = l?.email || p.row?.path_link?.email || p.row?.email || p.agent?.email || null; return { email: email && String(email).toLowerCase(), open: !!l?.email && l.sure === false } }
// Who this might also be. Asked on one of the two rows: the one with less behind it (no account, or the shorter name). two = each has a portal.
// waits = a leader said it's one person, and it's done once that email is confirmed: then both rows say so. to = the row that link goes to.
function sameAs(p, people) {
  if (!p.row || p.agent) return []
  const no = new Set(p.row.not_same || [])
  const mine = [...new Set([p.name, ...(p.row.aliases || []), ...p.numbers.flatMap(n => [n.wa_name, n.real_name])].map(words).filter(Boolean))]
  return people.map(q => {
    if (q === p || no.has(q.id) || no.has(q.agent?.agent_id) || q.row?.not_same?.includes(p.id) || (!q.row && !q.agent)) return null
    const here = mailOf(p), there = mailOf(q)
    if (p.row.licensed?.join === q.id) return { id: q.id, name: q.name, waits: here.email, to: p.id }
    if (q.row?.licensed?.join === p.id) return { id: q.id, name: q.name, waits: there.email, to: q.id }
    const both = !q.agent // neither has an account: ask on one of them only
    const theirs = words(q.name)
    const why = phonesOf(p).some(a => phonesOf(q).some(b => samePhone(a, b))) ? 'Same phone number'
      : p.row.email && p.row.email.toLowerCase() === q.row?.email?.toLowerCase() ? 'Same email'
        : p.row.npn && p.row.npn === q.row?.npn ? 'Same NPN'
          : mine.includes(theirs) ? 'Same name' : null
    const more = { here, there, ...(p.row.path_link && q.row?.path_link ? { two: true } : null) }
    if (why) return both && String(p.id) < String(q.id) ? null : { id: q.id, name: q.name, why, ...more }
    const one = mine.find(m => !m.includes(' ') && m.length > 2 && theirs.includes(' ') && theirs.split(' ').includes(m))
    return one && !words(p.name).includes(' ') ? { id: q.id, name: q.name, why: 'The names look alike', ...more } : null
  }).filter(Boolean).sort((x, y) => !!y.waits - !!x.waits).slice(0, 3)
}

// P1300: on the list, no account, and never sent a page. early = starts without a tick: they applied or have a call booked, so their leader hasn't met them yet, or they lead a team and talk first.
export const pagesToSend = people => (people || []).filter(p => !p.out && !p.leader && !p.agent_id && p.step !== 'selling' && (!p.path_link || (p.path_link.mailed === false && !p.path_link.copied && !p.path_link.opened_at)))
  .map(p => ({ id: p.id, name: p.name, step: p.step, mail: p.path_link?.email || p.email || null, early: ['applied', 'call'].includes(p.step) || p.path === 'team' })).sort((a, b) => a.early - b.early || a.name.localeCompare(b.name))

export const splitPeople = people => { const o = { new: [], lic: [] }; for (const p of people) o[p.view].push(p); return o }
export const countPeople = list => ({ ...countRows(list), call: list.filter(p => p.call).length })
// Opens on the view that needs a leader most: more off track, then more on Watch, then Getting licensed if anyone's there.
export function neediest(split) {
  const s = k => { const c = countRows(split[k]); return c.off * 1000 + c.watch }
  const a = s('new'), b = s('lic')
  return a !== b ? (a > b ? 'new' : 'lic') : split.new.length ? 'new' : 'lic'
}
export function filterPeople(list, { status = 'all', step = 'all', leader = 'all', q = '' } = {}) {
  const s = q.trim().toLowerCase(), d = s.replace(/\D/g, '')
  return list.filter(p => (status === 'all' || (status === 'call' ? p.call : p.status === status)) && (step === 'all' || (!p.leader && p.step === step))
    && (leader === 'all' || (!p.leader && (leader === 'none' ? !p.row?.handler : p.row?.handler === leader)))
    && (!s || [p.name, ...(p.row?.aliases || []), ...p.numbers.flatMap(w => [w.wa_name, w.real_name])].some(n => String(n || '').toLowerCase().includes(s))
      || (d.length >= 3 && [p.row?.phone, ...p.numbers.flatMap(w => [w.sender_key, w.ends])].some(n => String(n || '').replace(/\D/g, '').includes(d)))))
}
// A link can name them by their row, their account or their number.
export const findOne = (people, id) => (id ? people.find(p => p.id === id || p.agent?.agent_id === id || p.row?.agent_id === id) || null : null)
export { viewSteps }
