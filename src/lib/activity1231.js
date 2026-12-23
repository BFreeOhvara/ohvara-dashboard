// P1231 — Activity: every kind of event, the filter it sits under, who may see it, and how busy days fold up.
// The rule (brain/Gotchas.md): a new feature that adds an action gets a line in KINDS, or in NOT_SHOWN with the reason.
// The server decides who sees a row; `who` here only decides which filters are drawn.

// who: 'all' = anyone, their own. 'leader' = a team's leaders (and admin). A teammate's billing is never sent to a leader.
export const GROUPS = [
  { key: 'leads', label: 'Leads', tone: 'blue', soft: 'sky', who: 'all' },
  { key: 'calls', label: 'Calls', tone: 'warn', soft: 'apricot', who: 'all' },
  { key: 'texts', label: 'Texts', tone: 'teal', soft: 'butter', who: 'all' },
  { key: 'clients', label: 'Clients', tone: 'green', soft: 'sage', who: 'all' },
  { key: 'billing', label: 'Billing', tone: 'mute', soft: 'stone', who: 'all' },
  { key: 'team', label: 'Team', tone: 'violet', soft: 'coral', who: 'leader' },
  { key: 'recruiting', label: 'Recruiting', tone: 'rose', soft: 'coral', who: 'leader' },
  // Not leaders only: every agent gets Athena later (P1235). An agent sees what she did for them.
  { key: 'athena', label: 'Athena', tone: 'athena', soft: 'stone', who: 'has' },
]
const G = Object.fromEntries(GROUPS.map(g => [g.key, g]))
export const groupInfo = k => G[k] || G.leads

// kind: [group, icon]. `roll` = three or more in a day by the same person fold into one row, with these words.
export const KINDS = {
  lead_in: ['leads', 'inbox', { roll: n => [`${n} new leads`, 'came in'] }],
  booked: ['leads', 'booked'], moved: ['leads', 'moved', { roll: n => [`${n} appointments`, 'moved'] }], no_show: ['leads', 'missed'],
  outcome: ['leads', 'outcome'], sold: ['leads', 'sold'], callback: ['leads', 'phone'], dnc: ['leads', 'block'],
  day_off: ['leads', 'block'], note: ['leads', 'note', { roll: n => [`${n} notes`, 'added to leads and clients'] }],
  list_added: ['leads', 'upload'],
  dialer: ['calls', 'dialer'],
  agent_call: ['calls', 'phone', { roll: (n, rows) => [`${n} calls`, `${rows.filter(r => r.connected).length} connected`] }],
  va_call: ['calls', 'phone', { roll: (n, rows) => [`${n} calls by our team`, `${rows.filter(r => r.connected).length} reached`] }],
  transfer: ['calls', 'live'], call_in: ['calls', 'missed'], voicemail: ['calls', 'voicemail'], coached: ['team', 'listen'],
  text_auto: ['texts', 'send', { roll: (n, rows) => [`${n} automatic texts`, `sent to ${new Set(rows.map(r => r.who)).size} people`] }],
  text_reply: ['texts', 'reply', { roll: n => [`${n} replies`, 'from your leads'] }],
  campaign: ['texts', 'campaign'], hot: ['texts', 'hot'], text_in: ['texts', 'reply'],
  servicing: ['clients', 'servicing', { roll: n => [`${n} servicing updates`, 'on your clients'] }], request: ['clients', 'servicing'],
  lapsed: ['clients', 'risk'], clients_added: ['clients', 'upload'], form: ['clients', 'form'],
  plan: ['billing', 'plan'], paid: ['billing', 'paid'], pay_failed: ['billing', 'risk'], spend: ['billing', 'spend'], refund: ['billing', 'paid'],
  joined: ['team', 'join'], left: ['team', 'leave'], leader: ['team', 'crown'], invite: ['team', 'send'],
  deal: ['team', 'deal'], deal_fixed: ['team', 'note'], linked: ['team', 'link'],
  applied: ['recruiting', 'join'], recruit_call: ['recruiting', 'phone'], stage: ['recruiting', 'step'], assigned: ['recruiting', 'join'],
  tracker_added: ['recruiting', 'join'], tracker_step: ['recruiting', 'step'], carrier: ['recruiting', 'form'],
  tracker_file: ['recruiting', 'upload'], tracker_rules: ['recruiting', 'note'],
  athena: ['athena', 'athena'],
  admin: ['team', 'note'],
}
export const kindInfo = k => KINDS[k] || ['leads', 'moved']
export const groupOf = r => r.group || kindInfo(r.kind)[0]

// Decided on Dec 22 (Activity Audit P1231): saved elsewhere, never a row here.
export const NOT_SHOWN = {
  messages: 'The Messages page is the place for those (P694).',
  balance: 'No balances on Activity.',
  recruit_note: 'On the person’s card already.',
  athena_question: 'A question being asked is never logged, only the answer that changed something (P1233).',
  athena_todo: 'A personal reminder.',
  athena_chat: 'Nothing changed.',
  profile: 'Settings changes stay off for now.',
  sign_in: 'Settings changes stay off for now.',
}

const ROLL_AT = 3
// Same kind, same person, same day, three or more = one row (at the newest one's time) that opens to the rest.
export function rollUp(rows) {
  const n = new Map()
  const key = r => (kindInfo(r.kind)[2]?.roll && !r.undo ? `${r.at.slice(0, 10)}|${r.kind}|${r.by || ''}` : null)
  for (const r of rows) { const k = key(r); if (k) n.set(k, [...(n.get(k) || []), r]) }
  const done = new Set()
  const out = []
  for (const r of rows) {
    const k = key(r)
    const set = k ? n.get(k) : null
    if (!set || set.length < ROLL_AT) { out.push(r); continue }
    if (done.has(k)) continue
    done.add(k)
    const [who, what] = kindInfo(r.kind)[2].roll(set.length, set)
    out.push({ id: `roll:${k}`, kind: r.kind, at: r.at, by: r.by, byName: r.byName, who, what, rows: set })
  }
  return out
}

// Newest first in, [{ day, rows, n }] out. n = things that happened, not rows. folded: the server folded them already.
export function byDay(rows, folded = false) {
  const days = []
  for (const r of rows) {
    const day = r.at.slice(0, 10)
    if (days.at(-1)?.day !== day) days.push({ day, all: [] })
    days.at(-1).all.push(r)
  }
  return days.map(d => ({ day: d.day, n: d.all.length, rows: folded ? d.all : rollUp(d.all) }))
}

export function countsOf(rows, day) {
  const c = {}
  for (const r of rows) if (r.at.startsWith(day)) { const g = groupOf(r); c[g] = (c[g] || 0) + 1 }
  return c
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export function lenWords(secs) {
  const m = Math.round((secs || 0) / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}
// "48 calls, 6 connected, 1 booked · 1 h 12 min"
export function dialerWords({ calls = 0, connected = 0, booked = 0, sold = 0, secs = 0 }) {
  return `${[plural(calls, 'call'), `${connected} connected`, booked && `${booked} booked`, sold && `${sold} sold`].filter(Boolean).join(', ')} · ${lenWords(secs)}`
}

// A row from activity_feed (migration 367) as the page draws it. The server already left out what this person may not see.
const longDay = (w, now) => {
  const d = new Date(`${w.slice(0, 10)}T12:00:00Z`)
  const o = { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC', ...(w.slice(0, 4) === now.slice(0, 4) ? {} : { year: 'numeric' }) }
  const [h, m] = w.slice(11, 16).split(':').map(Number)
  return `${d.toLocaleDateString('en-US', o)}, ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
export function linkOf(r, scope, me) {
  if (scope !== 'admin') {
    if (r.agent && r.agent !== me) return null // a teammate's work: no way into their leads
    if (r.lead) return { lead: r.lead }
    if (r.policy) return { client: r.policy }
    const l = r.meta?.link
    if (!l) return null
    return l.startsWith('team:') ? { team: l.slice(5) } : { page: l }
  }
  if (r.lead) return { admLead: r.lead }
  if (r.policy) return { admClient: r.policy }
  return r.agent ? { admAgent: r.agent } : null
}
const saidBy = (r, mine) => (r.said_name && r.said_name !== r.by_name ? r.said_name.split(' ')[0] : mine ? 'You' : (r.by_name || 'They').split(' ')[0])
export function fromServer(r, { tz, me, scope, wallOf }) {
  const m = r.meta || {}
  const at = wallOf(r.at, tz)
  const mine = !!r.by && r.by === me
  let { who, what } = r
  if (r.kind === 'dialer') what = dialerWords(m)
  else if (m.when) what = `${what} · ${longDay(wallOf(m.when, tz), at)}`
  if (r.kind === 'athena' && m.said) what = `${what} · ${saidBy(r, mine)} said “${m.said}”`
  const row = { id: r.id, at, kind: r.kind, who, what, by: mine ? 'me' : r.by || null, byName: mine ? 'You' : r.by_name || null, to: linkOf(r, scope, me), connected: m.connected === true, undo: r.undo || null, undone: m.undone === true }
  if (!r.n) return row
  const x = r.x || 0
  const fake = r.kind === 'text_auto' ? Array.from({ length: x }, (_, i) => ({ who: i })) : Array.from({ length: x }, () => ({ connected: true }))
  const roll = kindInfo(r.kind)[2]?.roll
  const [a, b] = roll ? roll(r.n, fake) : [`${r.n} ${who}`, what]
  return { ...row, who: a, what: b, to: null, count: r.n }
}
