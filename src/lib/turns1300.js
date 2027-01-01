// P1300 — when it's the leader's turn, the leader knows. What's waiting on a leader for one person: a step only they can do, a
// question the person asked, something in the way, a carrier's no. One line a person, however many there are.
// P1301 — and three from Eterna: it sent their form back (fix), their link may have run out (relink), signed and no carrier moves (late).
// The database works out what's open (path_turns, supabase/migrations) in the same moment something changes; this file says it.
// Pure: no React, no network. supabase/functions/_shared/turns1300.js is a copy (npm run sync:athena; a test checks it).
import { CHECKLIST, daysSince, shortDate } from './tracker1223.js'
import { needWord } from './need1300.js'
import { CONTRACT_CALL, MY_REQUESTS } from './packet1301.js'

export const REMIND_AFTER = 2 // days before the new person can remind them, and between two reminders
const first = n => String(n || '').trim().split(/\s+/)[0] || ''
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
// "today", "yesterday", "Tuesday", "Dec 12"
export function sinceWord(v, now = new Date()) {
  const n = daysSince(v, now)
  return n == null ? '' : n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 7 ? new Date(v).toLocaleDateString('en-US', { weekday: 'long' }) : shortDate(v)
}
const item = k => CHECKLIST.find(i => i.key === k)
// key → what it says, what it says once it's done (was), the button, and where it goes. do: tick = the Done button saves it · form = a form first, then Done ·
// call = answer the person · fill = the box in "What new people need" · person = their page · who = yes or no, is this them? · seen = open what helps, then Got it
const STEP = {
  eterna: n => ({ text: `Start ${n}’s carrier contracts`, was: `${n}’s carrier contracts are started`, do: 'form', done: 'eterna', go: 'Start them' }),
  vtr: n => ({ text: `Fill out VTR’s form for ${n}`, was: `VTR has the form for ${n}`, do: 'form', done: 'vtr', go: 'Fill it out' }),
  upline: n => ({ text: `Send Eterna your form for ${n}`, was: `Eterna has your form for ${n}`, do: 'form', done: 'upline', go: 'Fill it out' }),
  mocks: n => ({ text: `${n} is ready for the 8 practice calls`, was: `${n} passed the 8 practice calls`, do: 'tick', done: 'mocks', tick: 'They passed' }),
  cleared: n => ({ text: `${n} is ready to be cleared for calls`, was: `${n} is cleared for calls`, do: 'tick', done: 'cleared', tick: 'Clear for calls' }),
  agent: n => ({ text: `Make ${n} an agent`, do: 'person', go: 'Make them an agent' }),
}
const NO_ETERNA = { eterna: { go: null } } // a team that has no Eterna: the same step, with no form to open
// One open turn in words. t = { key, since, note, asked_at }. fix = Eterna's own words (my_turns gives them to their leaders, and to nobody else).
export function turnOf(t, name, rules, fix) {
  const n = first(name) || 'They', k = String(t.key), base = { key: k, since: t.since, note: t.note || null, again: t.asked_at || null }
  if (k === 'stuck') return { ...base, kind: 'stuck', text: `${n} is stuck: ${t.note || 'something’s in the way'}`, do: 'call' }
  if (k.startsWith('need:')) return { ...base, kind: 'need', need: k.slice(5), text: `${n} asks for ${needWord(k.slice(5))}`, do: 'fill' }
  if (k === 'who') return { ...base, kind: 'who', text: `Is this ${n}? They signed up with ${t.note || 'another email'}`, do: 'who' }
  if (k.startsWith('no:')) return { ...base, kind: 'no', text: `${k.slice(3)} said no to ${n}${t.note ? `: ${t.note}` : ''}`, do: 'seen' }
  if (k === 'sign') return { ...base, kind: 'sign', text: `${n} still hasn’t signed ${t.note || 'a carrier contract'}`, do: 'seen', help: rules?.eterna === false ? '' : CONTRACT_CALL }
  if (k === 'fix') return { ...base, kind: 'fix', text: `Eterna needs something from ${n}`, do: 'seen', says: fix || null, link: MY_REQUESTS, go: 'My Requests' }
  if (k === 'relink') return { ...base, kind: 'relink', text: `${n}’s link may have run out. Resend it in Eterna`, do: 'seen', link: MY_REQUESTS, go: 'My Requests', ok: 'I resent it' }
  if (k === 'late') return { ...base, kind: 'late', text: `${n} signed${t.note ? ` on ${shortDate(t.note)}` : ''} and no carrier has moved`, do: 'seen', copy: true, help: CONTRACT_CALL }
  const s = STEP[k]?.(n)
  return s ? { ...base, kind: 'step', ...s, link: s.do === 'form' ? item(k)?.link || null : null, ...(rules?.eterna === false ? NO_ETERNA[k] && { ...NO_ETERNA[k], link: null } : null) } : null
}
const FIRST = ['stuck', 'who', 'need', 'no', 'fix', 'step', 'relink', 'late', 'sign']
// Everything open for one person, as one line. row = { person_id, name, phone, who, fix, turns: [...] }
export function turnLine(row, rules) {
  const all = (row.turns || []).map(t => turnOf(t, row.name, rules, row.fix)).filter(Boolean).sort((a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind) || String(a.since).localeCompare(String(b.since)))
  return all.length ? { ...row, all, top: all[0], more: all.length - 1, since: all.map(t => t.since).sort()[0] } : null
}
export const turnLines = (rows, rules) => (rows || []).map(r => turnLine(r, rules)).filter(Boolean)
  .sort((a, b) => (a.top.kind === 'stuck' ? 0 : 1) - (b.top.kind === 'stuck' ? 0 : 1) || String(a.since).localeCompare(String(b.since)))
// The alert that rings, and the line in the day's one message.
export const turnTitle = l => l.top.text
export const turnDetail = l => (l.more ? `And ${l.more === 1 ? 'one more thing' : `${l.more} more things`} for ${first(l.name)}.` : l.top.kind === 'stuck' ? 'They’re waiting on your answer.' : l.top.kind === 'no' ? 'Decide what’s next for them.' : l.top.kind === 'who' ? 'They’re on your list, with another email or none. Their steps open once you say it’s them.' : l.top.key === 'vtr' ? 'It’s your turn. VTR needs it 7 days before training.' : l.top.kind === 'fix' ? 'What they want changed is under Needs you.' : l.top.kind === 'relink' ? 'They’ve been on Eterna’s form for 10 days or more.' : l.top.kind === 'step' ? 'It’s your turn. They can’t go on without it.' : l.top.help || '')
export const waitingWords = lines => (lines.length === 1 ? `${first(lines[0].name)} is waiting for you` : `${lines.length} people are waiting for you`)
export const waitingList = (lines, n = 4) => list([...lines.slice(0, n).map(l => first(l.name)), ...(lines.length > n ? [`${lines.length - n} more`] : [])])

// ── The new person's side: who has it, and since when ──
// p.turns = { key: { since, asked_at } }, p.turn_who = who has it now (their leader, or the team's owner once that one is gone).
export const turnFor = (p, key) => p?.turns?.[key] || null
export const hasIt = (p, key, now = new Date()) => { const t = turnFor(p, key), who = p?.turn_who || p?.leader || 'Your leader'; return t ? `${who} has this one, since ${sinceWord(t.since, now)}.` : `${who} does this one.` }
export function canRemind(p, key, now = new Date()) {
  const t = turnFor(p, key)
  return !!t && daysSince(t.since, now) >= REMIND_AFTER && !(t.asked_at && daysSince(t.asked_at, now) < REMIND_AFTER)
}
