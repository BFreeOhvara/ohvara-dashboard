// P1270 — Retention: who keeps their policies and who doesn't. One place turns what retention_team / retention_mine answer
// (migration 396) into the numbers and words, so the screen and Athena can't disagree. Pure, no React.
import { shortDate } from './tracker1223.js'
import { dollars, many, policies } from './saving1240.js'

export const FEW = 10          // under this many policies a percent means nothing: say how many there are
export const KEYS = ['d30', 'm3', 'rcb']
export const NAMES = { d30: '30-day persistency', m3: '3-month persistency', rcb: 'Rapid chargebacks' }
const WHY = { d30: 'still active after 30 days', m3: 'still active after 3 months', rcb: 'charged back early' }
const COUNT = { d30: 'n30', m3: 'n3', rcb: 'n' }
export const NOTHING = 'Nothing from Eterna yet'

const sum = l => ({ n: l.length, ap: l.reduce((t, x) => t + (Number(x.ap) || 0), 0) })
const num = v => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
// Do we know how many policies are behind a percent? Only where the policies are read too.
// The policies were read: there's a time for it, or there simply are some.
export const counted = d => !!d?.read?.list && (!!d.read.policies || !!d.items?.length || !!d.people?.some(p => p.k?.all > 0))

// Good or bad against the goal. null = no goal, or nothing to judge.
export const meets = (k, v, goal) => (v == null || goal == null ? null : k === 'rcb' ? v < goal : v >= goal)
export const goalWord = (k, goal) => (goal == null ? 'No goal' : k === 'rcb' ? `Goal: under ${goal}%` : `Goal: ${goal}%`)
// One percent, honestly. kind: 'pct' a number to judge · 'few' too few policies · 'none' nothing there. n = policies behind it (null = unknown)
export function percent(k, v, n, goal) {
  v = num(v) == null ? null : Math.round(num(v) * 10) / 10
  if (v == null) return { kind: 'none', text: '—', why: n === 0 && k !== 'rcb' ? 'None old enough yet' : NOTHING, ok: null, n }
  if (n != null && n < FEW) return { kind: 'few', text: n ? policies(n) : 'Too few', why: 'Too few to judge', ok: null, n }
  return { kind: 'pct', text: `${v}%`, why: WHY[k], v, ok: meets(k, v, goal), n }
}
const per = (d, p, k) => percent(k, p[k], counted(d) ? p.k?.[COUNT[k]] ?? 0 : null, d.goals?.[k])

// P1283: for an admin only (the server sends `next` to nobody else): what this page is waiting for. null = nothing to do.
export function nextStep(d) {
  const n = d?.next; if (!n) return null
  if (n.wait > 0) return { say: `${n.wait === 1 ? 'An update is' : `${n.wait} updates are`} waiting for a Save.`, label: 'Open Eterna updates', to: '/admin/agents?eterna=1&tab=tracker' }
  if (n.stopped) return n.chat ? { say: 'Eterna signed the bot out or it stopped.', label: 'Open the bot in Grok', out: n.chat } : { say: 'The Eterna bot stopped.', label: 'Open Eterna updates', to: '/admin/agents?eterna=1&tab=tracker' }
  return null
}

// Everything the screen shows. Rows: who needs help first. none: people Eterna says nothing about.
export function retentionView(d) {
  if (!d) return null
  const items = d.items || [], of = (id, state) => items.filter(x => x.person === id && x.state === state)
  const all = (d.people || []).map(p => {
    const risk = of(p.id, 'risk'), off = of(p.id, 'off'), pct = Object.fromEntries(KEYS.map(k => [k, per(d, p, k)]))
    return { ...p, you: !!d.me && p.agent === d.me, risk: { ...sum(risk), list: risk }, off: { ...sum(off), list: off }, pct, missed: KEYS.filter(k => pct[k].ok === false), saved: { n: p.saved?.n || 0, ap: Number(p.saved?.ap) || 0 } }
  })
  const empty = p => !p.risk.n && !p.off.n && !p.saved.n && !p.k?.all && KEYS.every(k => p.pct[k].kind === 'none')
  const rows = all.filter(p => !empty(p)).sort((a, b) => (b.risk.n > 0) - (a.risk.n > 0) || b.risk.ap - a.risk.ap || b.risk.n - a.risk.n || b.off.ap - a.off.ap || b.off.n - a.off.n || b.missed.length - a.missed.length || a.name.localeCompare(b.name))
  const add = (k, f) => all.reduce((t, p) => t + (Number(f(p.k || {})) || 0), 0)
  return {
    rows, none: all.filter(p => empty(p) && !p.gone && !p.quiet), risk: sum(items.filter(x => x.state === 'risk')), off: sum(items.filter(x => x.state === 'off')),
    saved: { n: all.reduce((t, p) => t + p.saved.n, 0), ap: all.reduce((t, p) => t + p.saved.ap, 0) }, unread: !counted(d), // policies never read: say so, never 0
    wait: { n: add('wait', k => k.wait), ap: add('wait', k => k.wait_ap) }, old: { n: add('old', k => k.old), ap: add('old', k => k.old_ap) },
    m3: teamPercent(d, all, 'm3'), carriers: byCarrier(items), goals: KEYS.some(k => d.goals?.[k] != null),
  }
}
// The team's own percent isn't on Eterna's page, so it's worked out: each agent's, counted by how many policies they have.
export function teamPercent(d, people, k) {
  const has = people.filter(p => !p.gone && num(p[k]) != null), goal = d.goals?.[k]
  if (!has.length) return { ...percent(k, null, null, goal), people: 0 }
  if (!counted(d)) return { ...percent(k, has.reduce((t, p) => t + num(p[k]), 0) / has.length, null, goal), people: has.length }
  const n = has.reduce((t, p) => t + (p.k?.[COUNT[k]] || 0), 0)
  return { ...percent(k, n ? has.reduce((t, p) => t + num(p[k]) * (p.k?.[COUNT[k]] || 0), 0) / n : 0, n, goal), people: has.length }
}
// Where policies fall off: which carrier, and before or after the first payment.
export function byCarrier(items) {
  const m = new Map()
  for (const x of items) {
    const c = m.get(x.carrier) || { carrier: x.carrier, n: 0, ap: 0, before: 0, after: 0, unsure: 0, risk: 0 }
    if (x.state === 'risk') c.risk++
    else { c.n++; c.ap += Number(x.ap) || 0; c[x.paid === true ? 'after' : x.paid === false ? 'before' : 'unsure']++ }
    m.set(x.carrier, c)
  }
  return [...m.values()].sort((a, b) => b.n - a.n || b.ap - a.ap || b.risk - a.risk || a.carrier.localeCompare(b.carrier))
}
export const pointWord = x => (x.paid === true ? 'After the first payment' : x.paid === false ? 'Before the first payment' : 'Eterna doesn’t say if it was ever paid')

// ── Dates ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthWord = m => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
export const isNow = d => d.month === String(d.today).slice(0, 7)
export const inMonth = d => (isNow(d) ? 'this month' : `in ${monthWord(d.month)}`)
export const stepMonth = (m, by) => { const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + by; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}` }
// How old what we show is: the policies, where they're read (P1283: fresh calls never make old policies look new). Eterna is read every morning, so past 26 hours it's late.
export function readAge(d, now = Date.now()) {
  const t = d.read?.list ? d.read.policies : d.read?.calls, oldest = t ? Date.parse(t) : null
  const hours = oldest == null ? null : (now - oldest) / 3600000
  return { at: oldest == null ? null : new Date(oldest).toISOString(), late: hours != null && hours > 26, days: hours == null ? null : Math.floor(hours / 24) }
}
export const leftOut = d => { const n = Number(/\d+/.exec(d.left || '')?.[0]) || 0; return n ? `${policies(n)} from Eterna ${n === 1 ? 'isn’t' : 'aren’t'} counted here: the agent isn’t on your Agents list.` : null }

// What Athena is told to do with it. The tool is only there when it's on for this person.
export const RETENTION_RULE = '- Retention (who keeps their policies, persistency, chargebacks, “who’s losing the most?”): use the retention tool and answer from it alone. “Fell off” and “saved” are this month; “about to fall off” and the percents are right now. Say when Eterna was last read. “Losing the most” is the most AP fallen off this month, then the most about to. A person with too few policies: give the count, never a percent. If something isn’t there yet, say “nothing from Eterna yet”. Never work out a percent, and never name a client.'

// ── What Athena is told. Numbers and names only, the same ones the screen shows. ─────────────────────────────────────────
const one = (k, p) => (p.kind === 'pct' ? `${p.text}${p.ok === false ? ' (misses the goal)' : p.ok ? ' (meets the goal)' : ''}` : p.kind === 'few' ? `too few policies to judge (${p.n})` : p.why.toLowerCase())
export function retentionFacts(d, { most = 15, now = Date.now(), when = iso => shortDate(iso) } = {}) {
  if (!d) return { off: true, say: 'Retention isn’t on for them.' }
  const v = retentionView(d), age = readAge(d, now), mine = !!d.one, w = x => (counted(d) ? `${policies(x.n)}, ${dollars(x.ap)} AP` : 'nothing from Eterna yet')
  const row = p => ({ name: p.you ? `${p.name} (this person)` : p.name, ...(p.gone ? { left_the_team: true } : null), about_to_fall_off: w(p.risk), fell_off_this_month: w(p.off), saved_this_month: w(p.saved), persistency_30_days: one('d30', p.pct.d30), persistency_3_months: one('m3', p.pct.m3), rapid_chargebacks: one('rcb', p.pct.rcb) })
  return {
    whose: mine ? 'only their own numbers' : 'their team',
    eterna_last_read: age.at ? `${when(age.at)}${age.late ? `, ${age.days > 1 ? `${many(age.days, 'day')} ago` : 'over a day ago'}, so say it may be behind` : ''}` : 'never, so there is nothing to tell yet',
    goals: Object.fromEntries(KEYS.filter(k => d.goals?.[k] != null).map(k => [NAMES[k], k === 'rcb' ? `under ${d.goals[k]}%` : `${d.goals[k]}% or more`])),
    ...(mine ? null : { team: { about_to_fall_off: w(v.risk), fell_off_this_month: w(v.off), saved_this_month: w(v.saved), persistency_3_months: one('m3', v.m3) } }),
    people: v.rows.slice(0, most).map(row), ...(v.rows.length > most ? { more_people: v.rows.length - most } : null),
    ...(v.none.length && !mine ? { nothing_from_eterna_yet: v.none.length } : null),
    carriers: v.carriers.slice(0, 8).map(c => ({ carrier: c.carrier, fell_off_this_month: c.n, before_first_payment: c.before, after_first_payment: c.after, ...(c.unsure ? { not_sure_when: c.unsure } : null), about_to_fall_off: c.risk })),
    ...(v.old.n ? { fell_off_before_we_started_reading: `${w(v.old)}. Eterna gives no date, so these aren’t in this month` } : null), ...(leftOut(d) ? { left_out: leftOut(d) } : null),
    order: 'people are listed who needs help first: most AP about to fall off, then most AP fallen off',
  }
}
