import { addDays, draftIn, dueCheck, ordinal } from '../../lib/clientCheck.js'
import { nameOf as dealName } from '../../lib/deals1282.js'

// P1293 — every policy they sold, one row each, with the five answers a client page gives: is it in force, what does the carrier still need,
// when's the next payment, what does it pay me, is there an old policy to cancel. Clients, the client page, Overview and Pay all read this,
// so the same policy says the same thing everywhere. Made-up facts for the sample; pure (node --test reads it).
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const HOLIDAYS = new Set(['2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-05-31'])
const dow = iso => new Date(`${iso}T12:00:00Z`).getUTCDay()
const off = iso => dow(iso) % 6 === 0 || HOLIDAYS.has(iso)
// n working days after a day; a weekend or bank holiday counts from the next working day (the same rule as pay_workday).
export function work(iso, n) { let x = iso; while (off(x)) x = addDays(x, 1); for (let k = 0; k < n;) { x = addDays(x, 1); if (!off(x)) k++ } return x }
export const slipOf = draft => work(draft, 3)
export const payOf = draft => work(slipOf(draft), 1)
export const day = iso => (iso ? `${DAYS[dow(iso)]}, ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}` : '')
export const short = iso => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}` : '')
const monthOf = iso => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
const r2 = n => Math.round(n * 100) / 100
export const dollars = n => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// What each product pays at level 90. Made up, like everything here.
export const RATES = {
  'Harborline Life': { 'Final expense': 80, 'Mortgage protection': 85 }, 'Pinecrest Assurance': { 'Final expense': 82, 'Whole life': 85, 'Mortgage protection': 84 }, 'Northfield Mutual': { 'Term life': 75, 'Final expense': 79 },
  Americo: { 'Final expense': 70, 'Mortgage protection': 76 }, Foresters: { 'Whole life': 80 }, 'Mutual of Omaha': { 'Final expense': 90, 'Term life': 83 }, Transamerica: { 'Final expense': 72 },
}
export const LEVEL = 90
export const rateOf = (carrier, product, level = LEVEL) => (RATES[carrier]?.[product] ? Math.max(20, RATES[carrier][product] - (90 - level)) : null)
export function guess(ap, pct, how = 'advance') {
  const adv = how === 'monthly' ? 100 / 12 : 75, full = r2(ap * pct / 100 * adv / 100), gross = how === 'monthly' ? full : Math.min(2000, full), hold = r2(gross * 0.1)
  return { pct, adv: r2(adv), hold_pct: 10, gross, hold, net: r2(gross - hold), how, ...(gross < full ? { top: full } : {}) }
}

// at: 'waiting' (not approved), 'approved' (first payment coming), 'paid' (in force). first = the first payment. Older ones: from their data.
const FACTS = {
  1: { product: 'Final expense', at: 'approved', on: '2026-10-30', first: '2026-11-12', sold: '2026-10-27', number: 'HL-9112040', heads: 'Hard of hearing. Call her daughter Amy first.', old: { carrier: 'Globe Life', monthly: 54.2, number: 'GL771204', day: 3 } },
  2: { product: 'Whole life', first: '2026-06-27', sold: '2026-06-22', old: { carrier: 'Colonial Penn', monthly: 39.9, number: 'CP-18833', state: 'done', on: '2026-07-06' } },
  3: { product: 'Term life', at: 'waiting', first: '2026-11-05', sold: '2026-10-27', monthly: 86.4, need: { what: 'A phone interview with Robert', more: 'They called Fri, Oct 30 and nobody answered. It takes about 15 minutes, and Robert can call them at (800) 555-0142.', short: 'phone interview' }, old: null },
  4: { product: 'Final expense', at: 'paid', on: '2026-10-23', first: '2026-10-26', sold: '2026-10-21', monthly: 71.5, number: 'HL-9108817', paid: true, old: { carrier: 'Colonial Penn', monthly: 38.9, number: 'CP-20991', day: 8 } },
  5: { product: 'Final expense', first: '2026-04-15', sold: '2026-04-09', old: null },
  6: { product: 'Final expense', first: '2026-08-27', sold: '2026-08-20', old: { carrier: 'Globe Life', monthly: 22.4, number: 'GL660318', state: 'kept' } },
  7: { product: 'Final expense', first: '2026-07-28', sold: '2026-07-06', day: 28, missed: { due: '2026-10-28', until: '2026-11-28' }, old: null },
  11: { product: 'Final expense', first: '2026-04-30', sold: '2026-04-27', old: null },
  12: { product: 'Final expense', first: '2026-04-09', sold: '2026-03-12', monthly: 58.2, ended: 'Cancelled by the client in September', old: null },
  13: { product: 'Final expense', at: 'paid', on: '2026-10-30', first: '2026-10-30', sold: '2026-10-30', monthly: 94, number: 'AM-9118206', old: { carrier: 'Lincoln Heritage', monthly: 41.1, number: 'LH-330917', day: 19 } },
  // the three things Pay asks or says about that aren't on its calendar: paid by the carrier itself, never started, and late
  19: { carrier: 'Ethos', direct: 84, product: 'Online Term', at: 'paid', on: '2026-10-28', first: '2026-10-29', day: 29, sold: '2026-10-27', number: 'ET-9069461', old: null },
  21: { product: 'Term life', sold: '2026-10-26', ended: 'Northfield Mutual said no', state: 'declined', endedOn: '2026-10-30', never: true, old: null },
  22: { product: 'Whole life', at: 'paid', on: '2026-10-15', first: '2026-10-20', day: 20, sold: '2026-10-13', late: true, old: null },
}
const LINES = { 'Globe Life': '(800) 555-0161', 'Colonial Penn': '(800) 555-0172', 'Lincoln Heritage': '(800) 555-0183' }
const place = c => [c.city, c.state].filter(Boolean).join(', ')
const next = (draftDay, from) => { const d = draftIn(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, draftDay); if (d >= from) return d; const m = Number(from.slice(5, 7)); return draftIn(Number(from.slice(0, 4)) + (m === 12 ? 1 : 0), m === 12 ? 0 : m, draftDay) }

// The five answers from the facts. said = what they answered while clicking through (said.js).
function answers(f, said, today) {
  const { carrier, name } = f, out = {}, waiting = f.at === 'waiting', coming = f.at === 'approved', missed = said.missed === 'fixed' ? null : said.missed || f.missed, ended = said.ended || (said.out === null ? null : said.out?.word || f.ended)
  const pct = rateOf(carrier, f.product, said.level), est = f.ap && pct ? guess(f.ap, pct, said.how) : null, pay = f.first ? payOf(f.first) : null
  out.force = ended ? { on: false, line: 'No', more: `${ended}.` } : waiting ? { on: false, line: 'Not yet', more: `${carrier} hasn’t approved it.` }
    : coming ? { on: false, line: 'Not yet', more: f.first ? `It starts with the first payment, ${day(f.first)}.` : 'It starts with the first payment.' }
      : missed ? { on: true, risk: true, line: 'At risk', more: `The payment due ${day(missed.due)} didn’t go through. ${carrier} ends it about ${day(missed.until)}.` }
        : { on: true, line: 'Yes', more: f.first && f.first < today ? `Since ${f.first.slice(0, 7) === today.slice(0, 7) || f.first > addDays(today, -45) ? day(f.first) : monthOf(f.first)}.` : null }
  const need = said.need === 'done' ? null : f.need
  out.need = ended ? null : need ? { line: need.what, more: need.more, short: need.short } : missed ? { line: 'A payment', more: `${dollars(f.monthly)} for ${short(missed.due)}. ${name} can pay ${carrier} by phone or give them another bank account.`, short: 'payment' }
    : { none: true, line: 'Nothing', more: waiting ? `${carrier} is deciding. Submitted ${day(f.sold)}.` : f.on ? `Approved ${day(f.on)}.` : null }
  const due = ended ? null : missed ? missed.due : waiting || coming ? f.first : f.day ? next(f.day, addDays(today, 1)) : null
  out.next = ended ? { none: true, line: 'None' } : !due ? { ask: true, line: 'No date yet', more: waiting ? 'You add it when it’s approved.' : 'Add the first draft date.' }
    : { on: due, first: waiting || coming, late: !!missed, line: day(due), amt: f.monthly, more: missed ? 'Overdue.' : waiting ? 'The first one, if it’s approved by then.' : coming ? 'The first one.' : f.day ? `The ${ordinal(f.day)} of each month.` : null }
  const late = !said.paid && (f.late || said.paid === null) && pay && pay < addDays(today, -5)
  out.pays = f.mine ? { none: true, line: 'Nothing new', more: 'You added this policy yourself.' }
    : said.paid ? { paid: true, amt: said.paid.amt, on: said.paid.on, line: `Paid ${said.paid.on === today ? 'today' : day(said.paid.on)}` }
    : ended && !pay ? { none: true, line: 'Nothing', more: 'It never started.' }
    : f.direct ? { none: true, line: `${carrier} pays you itself`, more: 'So it isn’t in the days on Pay.' }
    : late ? { late: true, amt: est?.net, on: pay, line: 'Not in yet', more: `It was due ${day(pay)}.` } : !est ? { ask: true, line: 'No number yet', more: f.product ? 'We don’t have a rate for this one.' : 'Add the product and it’s worked out.' }
    : f.paid || (pay && pay < addDays(today, -5)) ? { paid: true, amt: est.net, on: pay, line: `Paid ${day(pay)}`, more: missed ? 'Part of it goes back if the policy ends.' : null }
      : { amt: est.net, on: pay, line: pay ? day(pay) : 'Once it’s approved', more: waiting && pay ? 'If the first payment goes through on time.' : null }
  out.est = est; out.pay = pay
  const o = f.old, ready = f.first ? work(f.first, 3) : null, state = !o ? 'none' : said.old || o.state || (ended ? 'none' : waiting || !ready || today < ready ? 'wait' : 'now')
  const them = o ? `${o.carrier}, ${dollars(o.monthly)} a month` : ''
  out.old = { state, ...(o || {}), phone: o ? LINES[o.carrier] || null : null, ready, line: { none: 'None', wait: them, now: them, tried: them, done: them, kept: them }[state],
    more: { none: null, wait: ready && !waiting ? `Cancel it from ${day(ready)}, 3 working days after the first payment.` : 'Cancel it once the new one is approved and paid.', now: `Ready to cancel. ${o?.carrier} takes the next payment ${o?.day ? day(next(o.day, today)) : 'soon'}.`,
      tried: 'You tried today. Try again tomorrow.', done: `Cancelled ${o?.on ? day(o.on) : 'today'}.`, kept: `${name} is keeping it.` }[state] }
  return { ...out, missed, ended, waiting, coming }
}

// Which tab it's in, the one word on it and the one line under the name.
function stand(f, a) {
  if (a.ended) return { tab: 'closed', tone: 'mute', label: 'Closed', color: 'gray', why: `${a.ended}` }
  if (a.missed) return { tab: 'needs', tone: 'warn', label: 'Needs you', color: 'red', why: `${short(a.missed.due)} payment didn’t go through` }
  if (!a.need?.none && a.need) return { tab: 'needs', tone: 'warn', label: 'Needs you', color: 'yellow', why: `${f.carrier} needs a ${a.need.short}` }
  if (['now', 'tried'].includes(a.old.state)) return { tab: 'needs', tone: 'warn', label: 'Needs you', color: 'orange', why: `Cancel the old ${a.old.carrier} policy` }
  if (a.pays.late) return { tab: 'needs', tone: 'warn', label: 'Needs you', color: 'blue', why: `It hasn’t paid you yet. It was due ${short(a.pays.on)}` }
  if (a.waiting) return { tab: 'waiting', tone: 'blue', label: 'Waiting', color: 'yellow', why: `${f.carrier} hasn’t approved it yet` }
  if (a.coming) return { tab: 'waiting', tone: 'blue', label: 'Approved', color: 'yellow', why: f.first ? `Starts with the first payment, ${day(f.first)}` : 'Starts with the first payment' }
  return { tab: 'force', tone: 'green', label: 'In force', color: 'green', why: null }
}

const iso = s => { const m = /([A-Z][a-z]{2}) (\d+)/.exec(s || ''); return m ? `2026-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null }
export function rowOf(c, said = {}, today) {
  const n = Number(String(c.id).replace('sample-client-', '')), x = FACTS[n] || {}, monthly = Number(said.monthly ?? x.monthly ?? c.monthly_premium) || 0, firstDraft = said.first || x.first || (x.never ? null : c.check_from && !c.added ? draftIn(Number(c.check_from.slice(0, 4)), Number(c.check_from.slice(5, 7)) - 1, Number(c.draft_day)) : null)
  const who = c.client_first_name || 'They', f = { ...x, name: who, carrier: x.carrier || c.carrier_name || 'The carrier', product: said.product || x.product || c.product_name || null, monthly, ap: Number(c.sale?.ap) || said.ap || r2(monthly * 12), first: firstDraft, at: said.at || x.at, on: said.on || x.on || null, day: x.day || Number(c.draft_day) || null, mine: !!c.added }
  const a = answers(f, said, today)
  return finish({ id: c.id, kind: 'client', who, phone: c.client_phone, place: place(c), number: c.policy_number || x.number || null, heads: x.heads || null, client: c, ...f, name: `${c.client_first_name} ${c.client_last_name}`, sold: x.sold || iso(c.submitted) || null, check: a.missed || a.ended || a.waiting || a.coming || x.at ? null : dueCheck(c, today) }, a)
}
// The sample's newest deal was made yesterday, a Sunday. It's from this morning here, so "Sold this week" has one.
const SOLD = { 'sd-1': '2026-11-02' }
export function dealRow(d, said = {}, today) {
  const who = d.first || 'Client', first = d.draft || said.first || null, f = { name: who, carrier: d.carrier || 'The carrier', product: said.product || d.product || null, ap: Number(d.ap) || 0, monthly: r2((Number(d.ap) || 0) / 12), day: first ? Number(first.slice(8)) : null, first, on: d.at ? String(d.at).slice(0, 10) : null, sold: SOLD[d.id] || String(d.created_at || '').slice(0, 10), at: d.status === 'waiting' ? 'waiting' : d.draft && d.draft < today ? 'paid' : 'approved', old: null }
  return finish({ id: d.id, kind: 'deal', who, phone: d.phone || null, place: '', number: d.policy_number || null, deal: d, ...f, name: dealName(d), check: null }, answers(f, said, today))
}
const finish = (base, a) => ({ ...base, ...a, ...stand(base, a), to: `/clients/${base.id}` })

// Everything, the ones that need something first, then the ones not in force yet, then by the next payment.
const ORDER = { needs: 0, waiting: 1, force: 2, closed: 3 }
export function bookOf({ clients = [], deals = [], said = {} }, today) {
  return [...clients.map(c => rowOf(c, { ...said.all, ...said[c.id] }, today)), ...deals.map(d => dealRow(d, { ...said.all, ...said[d.id] }, today))]
    .sort((a, b) => ORDER[a.tab] - ORDER[b.tab] || String(a.next.on || '9').localeCompare(String(b.next.on || '9')) || a.name.localeCompare(b.name))
}
export const BOOK_TABS = [{ key: 'all', label: 'All' }, { key: 'needs', label: 'Needs you' }, { key: 'waiting', label: 'Not in force yet' }, { key: 'force', label: 'In force' }, { key: 'closed', label: 'Closed' }]
// Today's addresses (?stage=, ?closed=1, ?old=1) open the tab that holds the same people.
const OLD = { needs_attention: 'needs', working: 'waiting', protected: 'force', closed: 'closed' }
export const bookTab = search => {
  const q = new URLSearchParams(search), t = q.get('show') || OLD[q.get('stage')] || (q.get('closed') === '1' ? 'closed' : q.get('old') === '1' ? 'needs' : null)
  return BOOK_TABS.some(b => b.key === t) ? t : 'all'
}

// What happened on a policy, newest first: { on, text }. marks = what they answered today.
export function storyOf(r, today, logged = []) {
  const s = [], add = (on, text, color = 'gray') => { if (on && text) s.push({ on, text, color }) }
  add(r.sold, r.mine ? 'You added it to your clients' : 'You sold it', 'green')
  add(r.on, `${r.carrier} approved it`, 'green')
  if (r.first && r.first < today && !r.waiting && !r.mine) add(r.first, 'First payment went through', 'green')
  if (r.pays.paid) add(r.pays.on, `It paid you ${dollars(r.pays.amt)}`, 'green')
  if (r.client?.checked_through && !r.at && !r.never && r.client.checked_through > (r.first || '')) add(r.client.checked_through, 'You said the payment went through', 'green')
  if (r.missed) add(r.missed.due, 'The payment didn’t go through', 'red')
  if (r.ended && r.endedOn) add(r.endedOn, r.ended)
  if (r.old.state === 'done') add(r.old.on || today, `The old ${r.old.carrier} policy was cancelled`, 'green')
  if (r.old.state === 'tried') add(today, `You called ${r.old.carrier}. Nobody could help`, 'orange')
  return [...s, ...logged].sort((a, b) => String(b.on).localeCompare(String(a.on)))
}

// The days money should come in, soonest first: { on, n, rows }.
export function payDays(rows, today) {
  const by = new Map()
  for (const r of rows) if (r.pays.amt && !r.pays.paid && r.pays.on && r.pays.on >= today && !r.ended) by.set(r.pays.on, [...(by.get(r.pays.on) || []), r])
  return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([on, l]) => ({ on, n: r2(l.reduce((t, r) => t + r.pays.amt, 0)), rows: l }))
}

// P1296 — is it still in force, month by month: 'paid' or 'missed' for each payment that was due, the newest last, at most 12. Nothing for a policy
// that hasn't started, one they added themselves, or one that ended (we don't know which month was the last). The real portal has the answers for
// the months since they turned Still on the books on, and what the bot reads from Eterna; before that it stays empty (numbers.js).
export function last12(r, today) {
  if (r.waiting || r.coming || r.ended || r.mine || !r.first) return []
  const end = r.missed ? r.missed.due : r.check ? addDays(r.check.draft, -1) : today, d = Number(r.first.slice(8)), out = []
  for (let y = Number(r.first.slice(0, 4)), m = Number(r.first.slice(5, 7)) - 1, k = 0; k < 240; k++, m === 11 ? (m = 0, y++) : m++) { const on = k ? draftIn(y, m, r.day || d) : r.first; if (on > end) break; out.push(r.missed && on === r.missed.due ? 'missed' : 'paid') }
  if (r.missed && out.at(-1) !== 'missed') out.push('missed')
  return out.slice(-12)
}
