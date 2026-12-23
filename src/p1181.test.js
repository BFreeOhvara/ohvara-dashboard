// P1181 — Leads tabs build-out (wider Dialer, centred empties, Hot leads & live transfers rebuilt) and the Billing
// touch-ups (equal button pairs, no bare usage bars, the card line).
// Run: node --test src/p1181.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hoursWords, transfersToday, soldThisWeek, weekStart, hotList } from './template/hotList1181.js'
import { cardWords } from './template/billing917.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const NOW = '2026-11-02T14:14' // a Monday (the sample clock)

test('the agent’s hours read as runs of days', () => {
  const day = (on, start = '9:00 AM', end = '6:00 PM') => ({ on, start, end })
  const week = { Mon: day(true), Tue: day(true), Wed: day(true), Thu: day(true), Fri: day(true, '9:00 AM', '5:00 PM'), Sat: day(false), Sun: day(false) }
  assert.equal(hoursWords(week), 'Mon–Thu 9 AM–6 PM · Fri 9 AM–5 PM')
  assert.equal(hoursWords({ ...week, Wed: day(false) }), 'Mon–Tue 9 AM–6 PM · Thu 9 AM–6 PM · Fri 9 AM–5 PM')
  assert.equal(hoursWords({ ...week, Sat: day(true, '9:30 AM', '1:00 PM') }), 'Mon–Thu 9 AM–6 PM · Fri 9 AM–5 PM · Sat 9:30 AM–1 PM')
  assert.equal(hoursWords(null), '')
})

const ev = (kind, at) => ({ kind, at })
const L = (id, o) => ({ id, first_name: id, last_name: 'X', phone: '(512) 555-0100', events: [], ...o })
const LEADS = [
  L('ring', { kind: 'live_call', stage: 'ringing', came: '2026-11-02T14:11' }),
  L('took', { kind: 'live_call', stage: 'showed', came: '2026-11-02T13:41', wants: 'Cover the house' }),
  L('miss', { kind: 'live_call', stage: 'missed', came: '2026-11-02T09:08' }),
  L('old', { kind: 'live_call', stage: 'showed', came: '2026-10-30T16:17' }),
  L('soldMon', { stage: 'sold', came: '2026-10-20T10:00', events: [ev('outcome', '2026-11-02T10:00')] }),
  L('soldLast', { stage: 'sold', came: '2026-10-20T10:00', events: [ev('outcome', '2026-10-31T10:00')] }),
  L('booked', { stage: 'booked', came: '2026-11-02T08:00' }),
]

test('today’s live transfers: total, answered, missed (ringing counts in the total only)', () => {
  assert.deepEqual(transfersToday(LEADS, NOW), { total: 3, answered: 1, missed: 1 })
  assert.deepEqual(transfersToday([], NOW), { total: 0, answered: 0, missed: 0 })
})

test('sold this week counts from Monday', () => {
  assert.equal(weekStart(NOW), '2026-11-02')
  assert.equal(weekStart('2026-11-08T23:00'), '2026-11-02') // Sunday belongs to the week before it
  assert.equal(soldThisWeek(LEADS, NOW), 1)
})

test('one hot list: ringing first, then newest; replies and live transfers together', () => {
  const replies = [
    { lead_id: 'h1', name: 'Denise Carter', phone: '(512) 555-0148', hot_at: '2026-11-02T14:00:00Z', status: 'hot', reply: 'Call me' },
    { lead_id: 'h2', name: 'Gone', hot_at: '2026-11-02T13:00:00Z', status: 'hot', outcome: 'sold' },
    { lead_id: 'h3', name: 'Dialed', hot_at: '2026-11-01T13:00:00Z', status: 'hot', via: 'dialer' },
  ]
  const rows = hotList(replies, LEADS)
  assert.equal(rows[0].id, 'ring')
  assert.ok(rows[0].ringing)
  // An unmarked live call stays until its result (old); a missed one is history; h2 is done.
  assert.deepEqual(rows.map(r => r.id).sort(), ['h1', 'h3', 'old', 'ring', 'took'])
  assert.equal(rows.find(r => r.id === 'took').source, 'form')
  assert.equal(rows.find(r => r.id === 'took').line, 'Cover the house')
  assert.equal(rows.find(r => r.id === 'h1').source, 'text')
  assert.equal(rows.find(r => r.id === 'h3').source, 'dialer')
  assert.deepEqual(hotList([], []), [])
})

test('the card line says what we know', () => {
  assert.deepEqual(cardWords({ onFile: true, brand: 'visa', last4: '4242' }), { known: true, label: 'Visa ••4242' })
  assert.deepEqual(cardWords({ onFile: true, label: 'Mastercard ending 1881' }), { known: true, label: 'Mastercard ••1881' })
  assert.deepEqual(cardWords({ onFile: true, label: null }), { known: false, label: 'No card yet' }) // Test Agent's case
  assert.deepEqual(cardWords({ onFile: false }), { known: false, label: 'No card yet' })
  assert.deepEqual(cardWords(null), { known: false, label: 'No card yet' })
})

test('wired: Leads tabs, Billing pairs, no bare usage bars', () => {
  const leads = read('./template/screens/Leads.jsx'), phone = read('./template/m/ALeads.jsx')
  for (const s of [leads, phone]) assert.match(s, /<HotPage/)
  assert.match(read('./template/Outreach1212.jsx'), /<CenterEmpty/) // P1212: the campaigns' empty state lives in Outreach
  assert.match(read('./template/Dialer.jsx'), /has-cell-card/)
  const css = read('./template/p1181.css')
  assert.match(css, /\.lc-dialer > \.dl-page \{ max-width: none/)
  const bill = read('./template/screens/Billing.jsx'), abill = read('./template/m/ABilling.jsx'), join = read('./template/TeamCards1232.jsx')
  assert.ok((bill.match(/<Pair>/g) || []).length >= 2)
  assert.match(abill, /<Pair block>/)
  assert.match(join, /<Pair /)
  assert.ok(!/<Meter value=\{du\.pct\}/.test(bill), 'the Weekly card has no bare hours bar')
  assert.match(bill, /cw\.known \? 'Change' : 'Add card'/)
  assert.match(abill, /cw\.known \? 'Change' : 'Add card'/)
})
