import { daysSince, shortDate, toDate } from './tracker1223.js'
import { eternaWord } from './doorPolicies1240.js'
import { dollars, lostOf } from './saving1240.js'

// P1289 — everybody in Eterna, on the Agents page. e = team_tracker()'s `eterna` (migration 414), null where Eterna updates are off.
// The people in it came in by themselves and quietly: they're never in teamPeople(), so no count, status, filter, off-track number or team
// size has them. They have their own rows here until a leader taps Follow them, or they sign up.

export const SUB_PERIODS = [['month', 'This month'], ['last', 'Last month'], ['all', 'All time']]
const AT = { month: 0, last: 2, all: 4 }
export const RECENT = 60 // days: sold or moved a step since then = on the page when it opens; the rest sit behind one closed line
const num = v => Number(v) || 0
const words = n => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

// Policies Eterna has by the day they were submitted, whatever became of them since. One person's, and the team's.
export const subOf = (e, id, k) => { const s = e?.subs?.[id], i = AT[k]; return { n: num(s?.[i]), ap: num(s?.[i + 1]) } }
export const sumOf = (e, k) => ({ n: num(e?.sums?.[k]?.[0]), ap: num(e?.sums?.[k]?.[1]) })
export const hasSubs = e => !!e?.list && !!e.sums
export const policiesWord = n => `${n} ${n === 1 ? 'policy' : 'policies'}`
export const whenOf = k => SUB_PERIODS.find(p => p[0] === k)?.[1].toLowerCase() || ''
export const subWord = (s, k) => (s?.n ? `${policiesWord(s.n)} in Eterna ${whenOf(k)}, ${dollars(s.ap)}` : null)
// "Dec 3", and "Dec 3, 2025" when it isn't this year.
export const onDay = (v, now = new Date()) => { const y = toDate(v).getFullYear(); return `${shortDate(v)}${y === now.getFullYear() ? '' : `, ${y}`}` }
// What the page gets, with contracts counted the way they are for everybody: Mutual of Omaha "Partial" is done (Nate), any other is waiting. Not Started and Rejected are neither.
export const readEterna = (e, rules) => (!e ? null : { ...e, people: (e.people || []).map(p => { if (!p.part?.length) return p; const y = p.part.filter(n => rules.partial_counts.includes(n)).length; return { ...p, done: num(p.done) + y, sent: num(p.sent) + p.part.length - y } }) })
export const statesWord = (program, states) => [program && `Program: ${program}`, states?.length > 0 && `${states.length} ${states.length === 1 ? 'state' : 'states'}: ${states.join(', ')}`].filter(Boolean)

// Everyone who submitted in that time, the most AP first. It adds up to the team's number. gone = they aren't on the list any more; open is null where there's no page to open.
export function submittedBy(e, k, people, left = []) {
  const name = new Map([...left.map(p => [p.id, { name: p.name, gone: true }]), ...(e?.people || []).map(p => [p.id, { name: p.name, quiet: true }]), ...people.filter(p => p.row).map(p => [p.row.id, { name: p.name, open: p.id, hue: p.agent?.agent_id || p.row.agent_id }])])
  return Object.keys(e?.subs || {}).map(id => { const w = name.get(id) || { name: 'Someone who left', gone: true }; return { id, ...w, open: w.gone ? null : w.open || id, ...subOf(e, id, k) } })
    .filter(r => r.n > 0).sort((a, b) => b.ap - a.ap || b.n - a.n || String(a.name).localeCompare(String(b.name)))
}

// near = sold or moved a step in the last 60 days, the latest first; more = everybody else, then who's gone from Eterna.
export function quietLists(e, now = e?.today ? new Date(`${e.today}T12:00:00`) : new Date()) {
  const near = [], more = []
  for (const p of e?.people || []) (!p.gone && p.moved && daysSince(p.moved, now) <= RECENT ? near : more).push(p)
  const by = (a, b) => String(a.name).localeCompare(String(b.name)) || String(a.npn || '').localeCompare(String(b.npn || ''))
  return { near: near.sort((a, b) => String(b.moved).localeCompare(String(a.moved)) || by(a, b)), more: more.sort((a, b) => !!a.gone - !!b.gone || by(a, b)) }
}
export const quietOne = (e, id) => (id && e?.people?.find(p => p.id === id)) || null
// Find looks at everybody: a name, a license number or an email.
export function findQuiet(e, q) {
  const s = String(q || '').trim().toLowerCase(), w = words(q), d = s.replace(/\D/g, '')
  if (!s) return []
  const { near, more } = quietLists(e)
  return [...near, ...more].filter(p => String(p.name).toLowerCase().includes(s) || (w && words(p.name).includes(w)) || String(p.email || '').toLowerCase().includes(s) || (d.length >= 3 && d === s && String(p.npn || '').includes(d)))
}

// Where they stand, in words, and the line under it.
const DONE = ['Approved', 'Onboarding Complete']
export function standsOf(p) {
  const cars = carriersWord(p), open = p.status && !DONE.includes(p.status) ? p.status : null
  if (p.gone) return { word: 'Gone from Eterna', small: `Since ${onDay(p.gone)}` }
  if (p.status === 'Invalid') return { word: 'Invalid in Eterna', small: p.sold ? `Last sold ${onDay(p.sold)}` : p.at ? `Since ${onDay(p.at)}` : cars }
  if (p.sold) return { word: `Last sold ${onDay(p.sold)}`, small: open || cars }
  if (p.status) return { word: p.status, small: p.at ? `Since ${onDay(p.at)}` : cars }
  return { word: p.done || p.sent ? 'Has contracts' : 'In Eterna', small: cars }
}
export const stageWord = p => (p.sold || p.step === 'selling' ? 'Selling' : p.only ? 'Onboarding' : 'Contracting')
export const carriersWord = p => (p.sent ? `${p.sent} of ${num(p.done) + p.sent} contracts waiting` : p.done ? `${p.done} ${p.done === 1 ? 'contract' : 'contracts'} done` : null)

// Alike enough for a question, never for more: the same last name, and first names that can be one ("Mike" and "Michael", "Bob" and "Robert"), never only the same
// first letter ("Maria" and "Miguel"). Eterna often has the middle name too, and people sign up with their short name.
const SHORT = ['bob bobby rob robert roberto', 'bill billy will william guillermo memo', 'dick rick rich richard', 'tony anthony antonio', 'ted ned edward theodore eduardo lalo', 'peggy meg margaret', 'hank henry enrique kike quique', 'jim jimmy james', 'jack john', 'tom tommy thomas', 'jerry gerald gerardo', 'betty elizabeth',
  'kathy cathy katherine catherine', 'pepe jose', 'paco pancho frank francisco', 'chuy jesus', 'nacho ignacio', 'beto alberto roberto humberto', 'chuck charles', 'sandy alexandra'].map(l => l.split(' '))
export function looksLike(a, b) {
  const cut = n => { const w = words(n).split(' ').filter(Boolean); if (w.length > 2 && /^(jr|sr|ii|iii|iv)$/.test(w[w.length - 1])) w.pop(); return w }
  const x = cut(a), y = cut(b); if (x.length < 2 || y.length < 2) return false
  const [f, g] = [x[0], y[0]], [l, m] = [x[x.length - 1], y[y.length - 1]]
  if (l !== m) return f === g && (x.slice(1).includes(m) || y.slice(1).includes(l))   // "Ana Lopez" and "Ana Lopez-Garcia"
  const [p, q] = [x.slice(1, -1), y.slice(1, -1)]; if (p.length && q.length && !p.some(v => q.some(w => v.startsWith(w) || w.startsWith(v)))) return false   // "Ana B Lopez" and "Ana C Lopez" are two people
  return f === g || (f.length < 2 || g.length < 2 ? f[0] === g[0] : f.slice(0, 2) === g.slice(0, 2)) || (Math.min(f.length, g.length) > 2 && (f.includes(g) || g.includes(f))) || SHORT.some(s => s.includes(f) && s.includes(g))
}
// "Same person?" for somebody on the team and somebody who came in from Eterna. The name alone never joins them (P1284): a leader says.
// people: the team's own list. Somebody a leader follows already is on it under Eterna's name for them, and they can sign up under another (e.known).
export function sameInEterna(p, e, people = []) {
  const known = new Set(e?.known || []), ours = known.has(p.row?.id) ? [] : people.filter(q => q.row && q !== p && !q.agent && known.has(q.row.id)).map(q => ({ ...q.row, ours: true }))
  if (!p.row || !(e?.people?.length || ours.length)) return []
  const called = [p.name, p.row.name, ...(p.row.aliases || [])].filter(Boolean), mine = new Set(called.map(words).filter(Boolean)), no = new Set(p.row.not_same || [])
  const mails = [p.row.email, p.row.licensed?.email, p.row.path_link?.email, p.agent?.email].filter(Boolean).map(m => String(m).toLowerCase())
  return [...(e.people || []), ...ours].map(q => {
    if (no.has(q.id) || (q.not_same || []).some(x => x === p.id || x === p.row.id || x === p.row.agent_id)) return null
    if (p.row.npn && q.npn && p.row.npn !== q.npn) return null // two license numbers are two people
    const why = p.row.npn && p.row.npn === q.npn ? 'Same license number' : q.email && mails.includes(String(q.email).toLowerCase()) ? 'Same email' : mine.has(words(q.name)) ? 'Same name' : called.some(n => looksLike(n, q.name)) ? 'The names look alike' : null
    return why && !(q.ours && why !== 'The names look alike') && { id: q.id, name: q.name, why, eterna: { end: q.npn ? String(q.npn).slice(-4) : null, email: q.email || null, ...subOf(e, q.id, 'all') } }
  }).filter(Boolean)
}

// A policy's state in plain words, and its colour. A word we don't know shows as Eterna writes it.
export function policyState(x) {
  const lost = lostOf(x), say = {
    ok: ['Paid', 'green'], approved: [/processing/i.test(x.word || '') ? 'Payment processing' : 'Approved', 'mute'], pending: ['Pending', 'mute'],
    underwriting: eternaWord(x.word)?.act ? ['Action needed', 'warn'] : ['In underwriting', 'mute'], declined: ['Declined', 'rose'], missed: ['Payment missed', 'warn'],
    lapsed: [lost === 'chargeback' ? 'Charged back' : lost ? 'Cancelled' : 'Lapsed', 'rose'],
  }[x.cls]
  return say ? { word: say[0], tone: say[1] } : { word: x.word || 'Not sure', tone: 'mute' }
}
