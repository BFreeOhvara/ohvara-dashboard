// P1130 — the Dialer, the sample side. Same shape as hooks/dialerReal.js (REAL_DIALER); DataProvider hands screens one
// or the other (data/index.js SAMPLE.dialer, hooks/agentRealData.js REAL.dialer):
//   useDialer({ fast })   { data: my_dialer shape (live, settings, price, subscription, usage, cell, session, call, ready,
//                           campaigns, today, month), loading, refresh }   fast = poll every 2 s (the Dialer page)
//   quote()  subscribe()  cancel()  start(via)  pause()  resume()  stop()  next(callId, outcome)
// Sample: nobody is called and nothing is charged. A session plays out on timers: your phone connects, one machine is
// skipped, then someone picks up. ?dialer=none = no add-on yet; ?dialer=80 / ?dialer=100 = the usage warnings.
import { DEFAULT_RULES } from '../lib/callZones.js'
import { zonedTimeToUtcIso } from '../lib/timezones.js'
import { useSyncExternalStore } from 'react'
import { sampleListModes } from './reactivation.js'
import { sampleCell, subscribeSampleCell } from './deedstone.js'
import { openPay, sampleCard, weeklyThen } from '../lib/payHere.js'

const q = () => { try { return new URLSearchParams(window.location.search).get('dialer') } catch { return null } }
const iso = d => d.toISOString().slice(0, 10)
const weekday = d => d.toLocaleDateString('en-US', { weekday: 'long' })
const today = new Date()
const PEOPLE = [
  { name: 'Marcus Webb', state: 'TX', age: 44, mortgage_cents: 21500000, lead_type: 'mortgage_protection', lead_date: '2024-03', source: 'Web form', machine: true },
  { name: 'Denise Carter', state: 'TX', age: 51, mortgage_cents: 18900000, lead_type: 'mortgage_protection', lead_date: '2024-05', source: 'Web form', phone: '(512) 555-0148',
    texts: [{ from: 'us', body: 'Hi Denise, this is Kinward Protection for Sam. You asked about mortgage protection. Still looking?', at: '2026-12-01T16:02:00Z' }] },
  { name: 'Ray Holloway', state: 'AZ', age: 38, mortgage_cents: 32000000, lead_type: 'mortgage_protection', lead_date: '2023-11', source: 'Vendor list', machine: true },
  { name: 'Lena Ortiz', state: 'FL', age: 60, mortgage_cents: 14500000, lead_type: 'mortgage_protection', lead_date: '2024-08', source: 'Web form', phone: '(305) 555-0172',
    texts: [{ from: 'us', body: 'Hi Lena, this is Kinward Protection for Sam about the mortgage protection you asked about.', at: '2026-12-02T15:10:00Z' },
            { from: 'them', body: 'what does it cost', at: '2026-12-02T18:44:00Z' }] },
  { name: 'Grant Fuller', state: 'GA', age: 47, mortgage_cents: 26000000, lead_type: 'mortgage_protection', lead_date: '2024-01', source: 'Web form', phone: '(404) 555-0119' },
]
const NONE = q() === 'none'
// P1011: ?dialer=wait = nobody callable yet (the first person's state opens later today).
const WAIT = q() === 'wait'
const used = q() === '100' ? 1520 : q() === '80' ? 1230 : 645
let state = {
  live: true,
  settings: { max_tries: 3 },
  texting_live: true,    // P1220: sms_live is on in the real portal (Dec 19); false shows "Texting turns on soon"
  price: { team: false, cents: 14900, included_minutes: 1500, overage_cents_per_hour: 500, texts_included: 2000, text_block: 1000, text_block_cents: 1000 },
  subscription: NONE ? null : { status: 'active', price_cents: 14900, included_minutes: 1500, overage_cents_per_hour: 500,
    texts_included: 2000, text_block: 1000, text_block_cents: 1000, weekday: weekday(new Date(today.getTime() + 4 * 864e5)),
    period_start: iso(new Date(today.getTime() - 3 * 864e5)), period_end: iso(new Date(today.getTime() + 4 * 864e5)), cancel_at: null },
  usage: { minutes: NONE ? 0 : used, included: 1500, pct: NONE ? 0 : Math.round(used / 15) },
  texts: { sent: 0, included: 2000, pct: 0 },
  cell: '(512) 555-0101',
  session: null, call: null, lines: [], ready: WAIT ? 0 : PEOPLE.length,
  campaigns: [],
  // P1212: texts_sent / replies (migration 353) feed Outreach's combined Today row.
  today: { dials: 0, connects: 0, talk_secs: 0, sold: 0, texts_sent: 0, replies: 0 },
  month: { dials: 214, connects: 37, talk_secs: 21960, sold: 4, texts_sent: 0, replies: 0 },
}
const subs = new Set()
const put = patch => { state = { ...state, ...patch }; subs.forEach(f => f()) }
const subscribe = f => { subs.add(f); return () => subs.delete(f) }
const snap = () => state
let timers = []
const later = (ms, f) => { timers.push(setTimeout(f, ms)) }
const clear = () => { timers.forEach(clearTimeout); timers = [] }
let idx = 0
let connectedAt = 0

function campaigns() { return sampleListModes() }
function dialOne() {
  if (!state.session || state.session.status !== 'live') return
  if (idx >= PEOPLE.length) { put({ call: null, lines: [], ready: 0 }); return }
  const p = PEOPLE[idx]
  const id = `dc-${Date.now()}`
  // P1182: two lines ring, and the Dialer says who: the person we mean to connect and a second lead whose upload had no name.
  const l1 = { call_id: `${id}-1`, status: 'dialing', name: p.name, state: p.state, last4: p.phone ? p.phone.slice(-4) : '0148' }
  const l2 = { call_id: `${id}-2`, status: 'dialing', name: null, state: 'OK', last4: '4461' }
  put({ call: { call_id: id, status: 'dialing', name: null, ringing: 2, lead_type: p.lead_type, campaign: (campaigns().find(c => c.mode !== 'texts') || {}).name || '2024 mortgage leads', tries: 1 },
    lines: [l1, l2], today: { ...state.today, dials: state.today.dials + 2 }, ready: PEOPLE.length - idx - 1 })   // P1137: two lines ring
  later(1500, () => { if (state.call?.call_id === id) put({ lines: [l1, { ...l2, status: 'no_answer' }] }) })
  later(2600, () => {
    if (state.call?.call_id !== id) return
    idx += 1
    if (p.machine) { put({ lines: [{ ...l1, status: 'machine' }, { ...l2, status: 'no_answer' }] }); later(1100, () => { if (state.call?.call_id === id) { put({ call: null, lines: [] }); later(300, dialOne) } }); return }
    connectedAt = Date.now()
    put({ lines: [], call: { ...state.call, status: 'connected', ringing: 0, name: p.name, state: p.state, connected_at: new Date().toISOString(), lead_id: `dl-${idx}`, phone: p.phone || '(512) 555-0148', age: p.age,
      mortgage_cents: p.mortgage_cents, lead_date: p.lead_date, source: p.source, tries: 1 + (idx % 2), texts: p.texts || [] },
      today: { ...state.today, connects: state.today.connects + 1 } })
  })
}

export const SAMPLE_DIALER = {
  source: 'sample',
  useDialer() {
    const d = useSyncExternalStore(subscribe, snap)
    const cell = useSyncExternalStore(subscribeSampleCell, sampleCell)
    return { data: { ...d, cell: cell || null, campaigns: campaigns() }, loading: false, refresh: () => {} }
  },
  async quote() { return { ...state.price, today_cents: state.price.cents, then_cents: state.price.cents, weekday: weekday(today), team_pays: false } },
  // P1160: ?card=none (a new agent) pays the first week in the sample payment window first; closing it starts nothing.
  async subscribe() {
    if (!sampleCard.saved) {
      const end = new Date(today.getTime() + 7 * 864e5)
      const md = x => x.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      await openPay({ title: 'Dialer + Text campaign', amount_cents: 14900, words: `Dialer + Text campaign, ${md(today)} to ${md(end)} · 25 hours + 2,000 texts`, then: weeklyThen(14900, iso(end)), line: 'Cancel any time.' })
      sampleCard.saved = true
    }
    put({ subscription: { status: 'active', price_cents: 14900, included_minutes: 1500, overage_cents_per_hour: 500,
    texts_included: 2000, text_block: 1000, text_block_cents: 1000, weekday: weekday(today),
    period_start: iso(today), period_end: iso(new Date(today.getTime() + 7 * 864e5)), cancel_at: null }, usage: { minutes: 0, included: 1500, pct: 0 }, texts: { sent: 0, included: 2000, pct: 0 } }); return { status: 'active', sample: true } },
  async hours() { return { rules: DEFAULT_RULES } },
  // P1011: the next person when nobody's ready: Marcus Webb (TX), when Texas next opens (9 AM in El Paso's time).
  async nextUp() {
    if (state.ready) return null
    // Texas: 9 AM Mon–Sat, noon on Sunday, in El Paso's (Mountain) time.
    let at = NaN
    for (let i = 0; i < 3 && !(at > Date.now()); i++) {
      const day = new Date(Date.now() + i * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Denver' })
      at = Date.parse(zonedTimeToUtcIso(`${day}T${new Date(`${day}T12:00:00Z`).getUTCDay() === 0 ? '12:00' : '09:00'}`, 'America/Denver'))
    }
    return { name: PEOPLE[0].name, state: 'TX', at: new Date(at).toISOString(), called_today: false }
  }, // P1136: the seeded calling rules; the next-open time comes from the panel
  async cancel() { put({ subscription: { ...state.subscription, status: 'canceling', cancel_at: state.subscription.period_end } }); return { status: 'canceling' } },
  async start(via = 'desktop') {
    clear(); idx = 0
    put({ lines: [], session: { id: 'ds-1', status: via === 'app' ? 'dial_wait' : 'ringing_agent', via, dial: via === 'app' ? '(512) 555-0120' : null }, call: null, ready: PEOPLE.length })
    later(1800, () => { put({ session: { ...state.session, status: 'live', live_at: new Date().toISOString() } }); later(600, dialOne) })
    return { session_id: 'ds-1', via, dial: via === 'app' ? '+15125550120' : null, sample: true }
  },
  async pause() { put({ session: { ...state.session, status: 'paused' } }) },
  async resume() { put({ session: { ...state.session, status: 'live' } }); if (!state.call) later(400, dialOne) },
  // P1011: Stop never saves a result: an answered call with none is kept (owed) and the page asks for it.
  async stop() { clear(); const c = state.call; put({ session: null, call: null, lines: [], owed: c && c.status !== 'dialing' && c.connected_at ? { ...c, status: 'completed', session_id: 'ds-1' } : state.owed || null }) },
  // P1011 (Dec 19): End call hangs up both sides and ends the session; the answered call waits for its result.
  async hangup(callId) {
    const c = state.call
    if (c?.call_id !== callId) return { ok: true, ended: false }
    clear(); put({ session: null, call: null, lines: [], owed: { ...c, status: 'completed', session_id: 'ds-1', talk_secs: c.connected_at ? Math.round((Date.now() - Date.parse(c.connected_at)) / 1000) : 0 } })
    return { ok: true, ended: true }
  },
  async pending() { return state.session ? null : state.owed || null },
  async result(c, outcome) {
    if (state.owed?.call_id === c?.call_id) put({ owed: null, today: { ...state.today, sold: state.today.sold + (outcome === 'sold' ? 1 : 0) } })
    return { ok: true }
  },
  async next(callId, outcome) {
    if (callId && state.call?.call_id === callId) {
      const secs = connectedAt ? Math.round((Date.now() - connectedAt) / 1000) : 0
      put({ call: null, today: { ...state.today, talk_secs: state.today.talk_secs + secs, sold: state.today.sold + (outcome === 'sold' ? 1 : 0) } })
    }
    if (state.session?.status === 'live') later(500, dialOne)
    return { ok: true }
  },
}
export const sampleDialerNow = () => state // P1011: tests read the sample's state
export const resetSampleDialer = () => { clear(); idx = 0; put({ session: null, call: null, lines: [], owed: null, ready: PEOPLE.length }) }
