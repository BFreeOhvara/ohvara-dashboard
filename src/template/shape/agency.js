import { LEVEL, RATES, dollars, rateOf, short } from './book.js'

// P1293 — what an agent on our team used to look up in their agency's own portal, each with one home here: what the carrier needs and policies to
// save (Clients), pay, reserve and what they owe (Pay), their carriers and what each one pays (Your carriers), calls taken and left today
// (Overview), trainings (Calendar), news (the bell), how-tos and scripts (Athena), contests and rank (Leaderboard), leads they ordered (Billing).
// Made up, all of it; the real ones come later. Pure (node --test reads it).
export const READ_AT = '2026-11-02T13:40'                         // when it was last read: said once, where they'd wonder

// at: 'you' = waiting on them, 'wait' = waiting on the carrier, 'ready' = they can sell it. no = states that aren't there yet.
const MINE = ['AZ', 'FL', 'GA', 'NC', 'TX']
const LIST = [
  { name: 'Larkfield Life', at: 'you', line: 'Your contract is ready to sign', more: 'They sent it Fri, Oct 30. It takes about 5 minutes.' },
  { name: 'Bluestem Mutual', at: 'wait', line: 'They’re checking your paperwork', more: 'Sent Tue, Oct 27. It usually takes 5 to 7 working days.' },
  { name: 'Americo', number: 'AM-55218' }, { name: 'Foresters', number: 'FR-30776' }, { name: 'Harborline Life', number: 'HL-20417' },
  { name: 'Mutual of Omaha', number: 'MO-61840', no: ['GA'], more: 'Georgia is on its way, sent Mon, Oct 26.' },
  { name: 'Northfield Mutual', number: 'NM-40932' }, { name: 'Pinecrest Assurance', number: 'PA-11820' }, { name: 'Transamerica', number: 'TR-27735' },
]
export function carriersOf(signed = [], level = LEVEL) {
  const all = LIST.map(c => {
    const at = c.at === 'you' && signed.includes(c.name) ? 'wait' : c.at || 'ready', states = MINE.filter(s => !(c.no || []).includes(s))
    return { ...c, at, ...(at !== c.at && c.at === 'you' ? { line: 'Signed. They’re finishing it', more: 'It usually takes 5 to 7 working days.' } : {}),
      states: at !== 'ready' ? null : states.length === MINE.length ? `All ${MINE.length} of your states` : states.join(', '),
      pays: Object.keys(RATES[c.name] || {}).map(p => ({ product: p, pct: rateOf(c.name, p, level) })) }
  })
  const of = k => all.filter(c => c.at === k), you = of('you'), wait = of('wait'), ready = of('ready')
  return { all, you, wait, ready, line: you.length ? `${ready.length} ready, ${you.length} ${you.length === 1 ? 'needs' : 'need'} you` : wait.length ? `${ready.length} ready, ${wait.length} on the way` : `${ready.length} ready` }
}

// Calls today and left, today's list, and the last 14 days (the same shape as the calls the bot reads, Eterna1237.jsx).
const TODAY = [
  ['1:38 PM', 'FL', 3, 'Already covered'], ['1:02 PM', 'AZ', 12, 'Wants a call back'], ['12:24 PM', 'TX', 1, 'Hung up'], ['11:20 AM', 'TX', 34, 'Sold, Harold Beck'],
  ['10:41 AM', 'NC', 6, 'Not interested'], ['10:05 AM', 'GA', 9, 'Not interested'], ['9:32 AM', 'FL', 2, 'Wrong number'],
].map(([at, st, min, how]) => ({ at, st, min, how }))
const DAYS = [9, 11, 8, 7, 0, 0, 7, 10, 12, 10, 9, 0, 0, 7].map((calls, i) => ({ day: new Date(Date.UTC(2026, 9, 20 + i)).toISOString().slice(0, 10), calls, subs: calls > 9 ? 1 : 0, reset: false }))
const sum = l => l.reduce((t, d) => t + d.calls, 0)
export const CALLS = {
  cap: 15, taken: TODAY.length, left: 15 - TODAY.length, today: TODAY,
  past: { day: '2026-11-02', month: { calls: TODAY.length, subs: 1 }, close: 12, ap_call: 41.5, hours: 24, week: { calls: sum(DAYS.slice(7)), days: 7 }, before: { calls: sum(DAYS.slice(0, 7)), days: 7 }, days: DAYS },
}

// Trainings sit on their calendar like a call does, in their own time.
export const TRAININGS = [
  { id: 'tr1', iso: '2026-11-03T15:00:00Z', mins: 45, who: 'New rates', by: 'Marcus Taylor', about: 'What changes on final expense from Monday, Nov 9, and which carrier to pick for whom.' },
  { id: 'tr2', iso: '2026-11-05T18:00:00Z', mins: 60, who: 'Price objections', by: 'Nadia Brooks', about: 'What to say when it’s too expensive. Bring a call that got away from you.' },
  { id: 'tr3', iso: '2026-11-11T18:00:00Z', mins: 60, who: 'Mortgage protection', by: 'Nadia Brooks', about: 'The whole call, start to finish, with a real script.' },
].map(t => ({ ...t, kind: 'training', label: 'Training', ref: t.id, tz: 'America/Chicago' }))
export const trainingIn = words => TRAININGS.find(t => new RegExp(`${t.who}[\\s\\S]*Training|Training[\\s\\S]*${t.who}`).test(words || '')) || null

// Their agency's news. The bell says it, and a tap reads it.
export const NEWS = [
  { id: 'ag1', wall: '2026-11-02T09:20', title: 'New final expense rates from Monday, Nov 9', body: 'Deals you submit from that day pay the new rate. The ones you already submitted keep the old rate. Your carriers shows the new numbers that morning.' },
  { id: 'ag2', wall: '2026-10-30T14:05', title: 'Contracting is closed for Thanksgiving', body: 'No contracts go out on Thu, Nov 26 or Fri, Nov 27. Sign anything that’s waiting by Tue, Nov 24.' },
]
export const CONTEST = { title: 'Most AP in November', by: 'Your whole agency', prize: 'The top 25 go to Nashville', place: 41, of: 312, behind: 2150, ends: 'Ends Mon, Nov 30' }

// Leads they ordered through the agency. each = what one costs.
export const ORDERS = [
  { id: 'LO-10561', on: '2026-11-02', what: 'Mortgage protection leads', where: 'TX', n: 25, got: 9, each: 22 },
  { id: 'LO-10482', on: '2026-10-28', what: 'Final expense leads', where: 'TX and FL', n: 25, got: 25, each: 15 },
  { id: 'LO-10317', on: '2026-10-14', what: 'Final expense leads', where: 'AZ, FL and TX', n: 40, got: 40, each: 15 },
].map(o => ({ ...o, total: o.n * o.each }))

// How well their own policies hold up. Goals are the team's.
export const KEEPS = { d30: 96, m3: 91, rcb: 4.2, saved: [1, 860] }

// ── Athena, for the click-through: a few answers from the same facts, so nobody has to go look it up. ──────────────────────────────
export const ASKS = ['What do I say to “I need to think about it”?', 'What does each carrier pay me?', 'Can I sell Larkfield Life yet?', 'When do I get paid next?', 'What’s holding up Robert Chen?', 'How do I cancel an old policy?']
export function answerTo(text, { days = [], rows = [], today = '' } = {}) {
  const t = String(text || '').toLowerCase(), c = carriersOf(), one = c.all.find(x => t.includes(x.name.toLowerCase().split(' ')[0])), page = (p, date) => ({ type: 'book', from: [{ page: p, date, link: null }] }), go = (to, label) => ({ type: 'go', links: [{ to, label }] })
  const who = rows.find(r => t.includes(r.name.toLowerCase())) || rows.find(r => r.who?.length > 2 && new RegExp(`\\b${r.who.toLowerCase()}\\b`).test(t))
  const rate = x => `${x.name}: ${x.pays.map(p => `${p.product.toLowerCase()} ${p.pct}%`).join(', ')}`
  if (/think about it|too expensive|objection|script|what do i say/.test(t)) return ['“I get it. When people tell me that, it’s usually the price, or they want to ask somebody first. Which one is it for you?”\nThen stop and let them talk. If it’s the price, offer the smaller amount before you say goodbye.', page('Phone script, page 4', '2026-10-01')]
  if (/cancel.*(old|policy)|replace/.test(t)) return ['Wait until the new one is approved and the first payment went through. Then call the old carrier with your client on the line. Clients shows you who’s ready, with the number to call.', page('Replacing a policy', '2026-09-15'), go('p-clients', 'Clients')]
  if (/holding up|stuck|what.*need/.test(t) && who) return [who.need && !who.need.none ? `${who.carrier} needs ${/^[A-Z][a-z]+ /.test(who.need.line) ? who.need.line[0].toLowerCase() + who.need.line.slice(1) : who.need.line}. ${who.need.more || ''}` : `Nothing right now. ${who.force.more || ''}`, go(`client:${who.id}`, who.name)]
  if (/sell|contract|appoint|ready with/.test(t) && one) return [one.at === 'ready' ? `Yes. Your number with ${one.name} is ${one.number}, in ${one.states.replace(/^All/, 'all')}.` : `Not yet. ${one.line}. ${one.more}`]
  if (one && /pay|rate|comp|percent|%/.test(t)) return [`At level ${LEVEL}, ${rate(one)}.`]
  if (/pay me|rate|comp|percent|commission/.test(t)) return [`At level ${LEVEL}:\n${c.ready.map(rate).join('\n')}`]
  if (/paid|payday|pay day|friday|next pay|money/.test(t)) { const d = days.find(x => x.on >= today); return d ? [`${dollars(d.n)} on ${short(d.on)}, from ${d.rows.map(r => r.name).join(' and ')}. It’s an estimate until it’s in.`, go('p-pay', 'Pay')] : ['Nothing is on its way right now.', go('p-pay', 'Pay')] }
  if (/calls?\b.*(left|taken|today)|how many calls/.test(t)) return [`${CALLS.taken} taken today, ${CALLS.left} left.`]
  if (/carrier|contract/.test(t)) return [`You can sell ${c.ready.length}. ${[...c.you, ...c.wait].map(x => `${x.name}: ${x.line[0].toLowerCase()}${x.line.slice(1)}.`).join(' ')}`]
  if (/training|class|course/.test(t)) return ['Tomorrow at 9 AM: the new final expense rates, 45 minutes. Thursday at noon: price objections. Both are on your calendar.', go('p-calendar', 'Calendar')]
  if (/contest|rank/.test(t)) return [`${CONTEST.title}: you’re ${CONTEST.place}st of ${CONTEST.of}. ${CONTEST.prize}.`]
  return null
}
