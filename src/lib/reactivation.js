// P952 — Reactivate old leads: the rules in one place. Plain JS, no imports, so the portal (agent import, admin view),
// the edge functions (Deno) and node --test run the same code. The database repeats the cleaning and the money
// (migration 267_reactivation.sql) and is the one that counts; this file is what the agent sees before they pay.
//
// How it works (brain/ohvara/Reactivation.md): an agent uploads or pastes an aged-lead list on Leads → we clean it
// (duplicates, people already theirs, states they aren't licensed in, bad numbers, our do-not-call list) → they tick
// the responsibility line → a card check ($1 hold, released) starts it free → (P1109: no outside DNC/litigator scrub,
// the list starts at once; it waits for one only if scrub_required is switched on) → our AI calls each person from the separate reactivation numbers, day 1, 2, 4, 7 and 14, 8 AM–8 PM
// their time → each booked appointment or live call (30 s+) is charged (P1116: $15), and only then does that person land on
// the Leads board tagged Reactivated (P957, migration 269). No cold texts: only someone who booked AND said yes to
// "Can I text you the confirmation?" gets the booking texts.
//
// P1100 (Nov 29, migration 286): reactivation is now a TEXT campaign (Ohvara's own texting engine), not AI calls.
// Every list is mortgage protection (P1108); we text days 0, 1, 3, 7, 14 and 21 and stop on any reply. An interested reply goes to
// the agent as a hot lead ("call now") if they can call now, otherwise the person gets one booking link. $15 per
// delivered = a booking or a hot lead, once per person. The AI-caller rules below stay for channel 'ai_call' (off).

export const REACT_DEFAULTS = {
  deliveredCents: 0,        // P1157: no per-appointment / hot-lead charge (was $15, P1116). Included in the weekly plan.
  transferMinSecs: 30,      // a live call counts once the agent was connected this long
  newUntilPaid: 3,          // new accounts: limits until this many appointments are paid (admin settings)
  newMaxCallable: 300,      // new accounts: callable people across their lists
  newDailyCalls: 100,       // new accounts: AI calls a day
  maxRows: 5000,            // per upload
  cadenceDays: [0, 1, 3, 6, 13], // day 1, 2, 4, 7, 14 (days after the list starts)
  maxAttempts: 5,           // admin setting, 1 to 5
  callStart: '08:00',       // in the lead's own time zone, every zone of their state
  callEnd: '20:00',
  pauseStopRate: 0.05,      // stop/complaint share of people reached that pauses a list
  pauseMinReached: 20,      // reached people before the rate counts
}

// The responsibility line the agent ticks before paying (wording is Brayden's; ship note).
// P1132: approved (Brayden, Dec 7), now covers calls for the Dialer. 310 stores the same words and version on each list;
// lists accepted earlier keep p1100-draft.
export const REACT_ATTEST = 'These people asked to be contacted about life insurance, and they agreed to be contacted by phone and text. I have the right to have Kinward Protection call and text them for me, and I’m responsible for this list.'
export const REACT_ATTEST_VERSION = 'p1132-v1'
export const REACT_ATTEST_CALLS_P957 = 'These people asked to be contacted about life insurance, and I have the right to have them contacted by phone. I’m responsible for this list.'

// The one price line, everywhere (site, sign-up, Billing, the upload screen). P1157: no per-appointment charge any more;
// campaigns run on the weekly Dialer + Text campaign ($149 a week; $129 agency, $109 our team).
export const REACT_PRICE_LINE = 'Free to upload. Campaigns run on your weekly Dialer + Text campaign. No charge per appointment or hot lead.'
export const reactPriceLine = () => REACT_PRICE_LINE

// Texts on these days after the first one; any reply stops them (reactivation_settings.text_days).
export const TEXT_DAYS = [0, 1, 3, 7, 14, 21]
export const HOT_WAIT_MINS = 15
// What the AI asks after booking (ai-caller/reactivation.js says the same). Only a yes sends the booking texts.
export const TEXT_ASK = 'Can I text you the confirmation?'

// The AI's first words on a reactivation call (P940 script otherwise unchanged; {first} = first name).
export const REACT_OPENER = 'Hey {first}, this is Max with Kinward Protection. A while back you’d asked about mortgage protection, I’m just following up to see if that’s still something you’re looking into.'
export const reactOpener = first => REACT_OPENER.replace('{first}', String(first || '').trim() || 'there')

// ── CSV / paste ─────────────────────────────────────────────────────────────────────────────────────────────────
// Comma, tab or semicolon separated (a paste from a spreadsheet is tab separated); quotes, "" inside quotes, CRLF.
export function sniffDelimiter(text) {
  const first = String(text || '').split(/\r?\n/).find(l => l.trim()) || ''
  const count = ch => first.split(ch).length - 1
  const tabs = count('\t'), commas = count(','), semis = count(';')
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t'
  if (semis > commas) return ';'
  return ','
}

export function parseCsv(text, delim = sniffDelimiter(text)) {
  const s = String(text || '').replace(/^\uFEFF/, '')
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else q = false }
      else cell += ch
    } else if (ch === '"' && cell === '') q = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(c => c.trim() !== '')) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some(c => c.trim() !== '')) rows.push(row)
  return rows.map(r => r.map(c => c.trim()))
}

// Columns an upload can map to. name OR first (+ last), phone and state are required.
export const REACT_FIELDS = [
  { key: 'name', label: 'Full name', hint: /^(full ?name|name|contact|lead ?name|client)$/i },
  { key: 'first', label: 'First name', hint: /^(first|first ?name|fname|given)/i },
  { key: 'last', label: 'Last name', hint: /^(last|last ?name|lname|surname|family)/i },
  { key: 'phone', label: 'Phone', hint: /(phone|mobile|cell|number|tel)/i },
  { key: 'state', label: 'State', hint: /^(state|st|province|region)$/i },
  { key: 'age', label: 'Age', hint: /^(age|dob|birth)/i },
  { key: 'mortgage', label: 'Mortgage amount', hint: /(mortgage|loan|balance)/i },
  { key: 'lead_date', label: 'Lead date', hint: /(lead ?date|date|created|submitted)/i },
  { key: 'source', label: 'Source', hint: /(source|vendor|company|campaign)/i },
]
export const REACT_REQUIRED = ['phone', 'state']

// Best guess of which column holds what, from the header row. { field: columnIndex }.
export function guessMapping(header = []) {
  const map = {}
  const used = new Set()
  for (const f of REACT_FIELDS) {
    const i = header.findIndex((h, j) => !used.has(j) && f.hint.test(String(h || '').trim()))
    if (i >= 0) { map[f.key] = i; used.add(i) }
  }
  if (map.name != null && map.first != null) delete map.name // first/last win over a single name column
  return map
}

// Is the first row a header? (no cell in it is a phone number)
export const looksLikeHeader = row => Array.isArray(row) && row.length > 0 && !row.some(c => normalizePhone(c))

export function mappingMissing(map = {}) {
  const miss = REACT_REQUIRED.filter(k => map[k] == null)
  if (map.name == null && map.first == null) miss.unshift('name')
  return miss
}

// P1185: match the columns ourselves so nobody has to. Row 1 is headings when it has no phone number in it (a row with a
// state in it and no heading we know is a person, not headings). Phone and state are also found by what's in the column;
// names only when there are no headings. Whatever is still missing is the one thing the screen asks for.
const HEADING = /^(id|name|full ?name|first( ?name)?|last( ?name)?|phone( ?number)?|state|st|age)$/i
// A cell that is only a phone number (a note that mentions one isn't a phone column).
const bareNumber = c => /^[\d\s()+.\-]+$/.test(c) && !!normalizePhone(c)
const WORDS_ONLY = /^\p{L}[\p{L} .,'’-]*$/u
export function autoMap(rows = []) {
  const top = rows[0] || []
  const named = guessMapping(top)
  const head = looksLikeHeader(top) && (top.some(c => HEADING.test(c)) || !top.some(c => normalizeState(c)))
  const map = head ? named : {}
  const body = (head ? rows.slice(1) : rows).slice(0, 200)
  const cols = [...Array(Math.max(0, ...rows.slice(0, 200).map(r => r.length))).keys()]
  const share = (i, test) => {
    const v = body.map(r => r[i]).filter(Boolean)
    return v.length ? v.filter(c => test(c)).length / v.length : 0
  }
  const free = () => { const used = new Set(Object.values(map)); return cols.filter(i => !used.has(i)) }
  if (map.phone == null || !share(map.phone, normalizePhone)) {
    const i = free().filter(j => share(j, bareNumber) > 0.5).sort((a, b) => share(b, bareNumber) - share(a, bareNumber))[0]
    if (i != null) map.phone = i
  }
  if (map.state == null) {
    const found = free().filter(j => share(j, normalizeState) > 0.5)
    const i = found.filter(j => share(j, c => c.trim().length === 2) > 0.5).pop() ?? found.pop()
    if (i != null) map.state = i
  }
  if (!head && map.name == null && map.first == null) {
    const [a, b] = free().filter(j => share(j, c => WORDS_ONLY.test(c)) > 0.5)
    if (a != null) {
      if (b === a + 1 && !(share(a, c => /\s/.test(c.trim())) > 0.5)) { map.first = a; map.last = b } else map.name = a
    }
  }
  return { head, map }
}

// ── Values ──────────────────────────────────────────────────────────────────────────────────────────────────────
// A dialable US number as +1XXXXXXXXXX, or null: 10 digits (or 11 with a leading 1), area code and exchange 2–9,
// not 555-01xx (fiction), not N11 area codes, not all one digit.
export function normalizePhone(raw) {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.length === 11 && d[0] === '1') d = d.slice(1)
  if (d.length !== 10) return null
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null
  if (/^(\d)\1{9}$/.test(d)) return null
  if (d[1] === '1' && d[2] === '1') return null               // 211, 311 … 911
  if (d.slice(3, 6) === '555' && d.slice(6, 8) === '01') return null
  return `+1${d}`
}

const STATE_NAMES = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
}
const STATE_CODES = new Set(Object.values(STATE_NAMES))
export function normalizeState(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const up = s.toUpperCase().replace(/\./g, '')
  if (up.length === 2 && STATE_CODES.has(up)) return up
  return STATE_NAMES[s.toLowerCase().replace(/\s+/g, ' ')] || null
}

const clip = (v, n) => { const s = String(v ?? '').trim(); return s ? s.slice(0, n) : null }

// One row → a contact, or null fields where the row didn't have them.
export function rowToContact(row, map) {
  const at = k => (map[k] == null ? '' : row[map[k]] ?? '')
  let first = clip(at('first'), 60), last = clip(at('last'), 60)
  if (!first && map.name != null) {
    const parts = String(at('name')).trim().split(/\s+/).filter(Boolean)
    first = clip(parts[0], 60); last = clip(parts.slice(1).join(' '), 60)
  }
  const ageN = Number(String(at('age')).replace(/[^\d.]/g, ''))
  const mort = Number(String(at('mortgage')).replace(/[^\d.]/g, ''))
  return {
    first, last,
    phone: normalizePhone(at('phone')), rawPhone: clip(at('phone'), 40),
    state: normalizeState(at('state')), rawState: clip(at('state'), 40),
    age: ageN >= 18 && ageN <= 110 ? Math.round(ageN) : null,
    mortgage_cents: mort > 0 && mort < 100000000 ? Math.round(mort * 100) : null,
    lead_date: clip(at('lead_date'), 40),
    source: clip(at('source'), 80),
  }
}

// ── Cleaning ────────────────────────────────────────────────────────────────────────────────────────────────────
// The reasons a row is taken off, in the order they're checked. Removed rows are never charged.
export const REMOVED_ORDER = ['bad_number', 'duplicate', 'existing', 'unlicensed', 'dnc']
export const REMOVED_LABEL = {
  bad_number: 'Bad or missing numbers',
  duplicate: 'Duplicates (twice in the list or already in a campaign)',
  existing: 'Already your leads or clients',
  unlicensed: 'States you’re not licensed in',
  dnc: 'On our do-not-call list',
  national_dnc: 'On the national Do Not Call list',
  litigator: 'Known TCPA litigators',
  over_limit: 'Past your limit for now (kept off, not texted)',
}

// P1185: the file card's words. "312 people ready · 4 skipped" and, under it, why.
const SKIP_WORDS = {
  bad_number: 'no phone or a bad number', duplicate: 'duplicate', existing: 'already your lead or client',
  unlicensed: 'not in a state you’re licensed in', dnc: 'on our do-not-call list', over_limit: 'past your limit for now',
}
export const peopleWords = n => `${n.toLocaleString('en-US')} ${n === 1 ? 'person' : 'people'}`
export const readyLine = (ready, total) => `${peopleWords(ready)} ready${total > ready ? ` · ${(total - ready).toLocaleString('en-US')} skipped` : ''}`
export function skippedWhy(counts = {}) {
  const hit = Object.entries(counts || {}).filter(([, n]) => n > 0)
  if (!hit.length) return ''
  const word = k => SKIP_WORDS[k] || 'can’t be texted'
  return `Skipped: ${hit.length === 1 ? word(hit[0][0]) : hit.map(([k, n]) => `${n.toLocaleString('en-US')} ${word(k)}`).join(', ')}`
}

// rows: parsed rows WITHOUT the header. ctx: { licensed: ['TX', …], existing: Set|array of +1 phones,
// dnc: Set|array of +1 phones (our internal list + people who opted out) }.
export function cleanList(rows, map, ctx = {}) {
  const licensed = new Set((ctx.licensed || []).map(s => String(s).toUpperCase()))
  const existing = ctx.existing instanceof Set ? ctx.existing : new Set(ctx.existing || [])
  const dnc = ctx.dnc instanceof Set ? ctx.dnc : new Set(ctx.dnc || [])
  const seen = new Set()
  const kept = [], removed = []
  const counts = Object.fromEntries(REMOVED_ORDER.map(k => [k, 0]))
  for (const row of rows) {
    const c = rowToContact(row, map)
    let why = null
    if (!c.phone) why = 'bad_number'
    else if (seen.has(c.phone)) why = 'duplicate'
    else if (existing.has(c.phone)) why = 'existing'
    else if (!c.state || !licensed.has(c.state)) why = 'unlicensed'
    else if (dnc.has(c.phone)) why = 'dnc'
    if (c.phone) seen.add(c.phone)
    if (why) { counts[why]++; removed.push({ ...c, why }) } else kept.push(c)
  }
  return { total: rows.length, kept, removed, counts, callable: kept.length }
}

// ── Money ───────────────────────────────────────────────────────────────────────────────────────────────────────
// P957: nothing is charged for a list. limits = reactivation_limits() ({ room, max_callable, is_new, … }); people past
// the room are kept off the list (over_limit) and never called.
export function listFit(callable, limits = null) {
  const n = Math.max(0, Math.floor(callable || 0))
  const room = limits && limits.room != null && Number.isFinite(Number(limits.room)) ? Math.max(0, Number(limits.room)) : Infinity
  const fits = Math.min(n, room)
  return { n, fits, over: n - fits, empty: fits === 0 }
}
export const usd0 = c => `$${(Math.round(c) / 100).toLocaleString('en-US', { minimumFractionDigits: (c % 100) ? 2 : 0, maximumFractionDigits: 2 })}`
// Billing lines. A delivery: "Reactivation · appointment booked · $15" / "· live call · $15" (+ "· paid back" when a
// live call turned out under 30 s). Old P952 per-list charges keep their own line.
export const deliveryLine = d => `Your own leads · ${d.kind === 'transferred' ? 'live call' : d.kind === 'hot_lead' ? 'hot lead' : 'appointment booked'} · ${d.amount_cents ? usd0(d.amount_cents) : 'included'}${d.refunded_cents ? ' · paid back' : ''}`
export const billingLine = l => (l.kind === 'booked' || l.kind === 'transferred' || l.kind === 'hot_lead' ? deliveryLine(l)
  : `Your own leads · ${l.callable ?? l.n} leads · ${usd0(l.amount_cents ?? l.cents)}${l.refunded_cents ? ` · ${usd0(l.refunded_cents)} back` : ''}`)
// The limits in words for a new account.
export const limitsLine = (lim = {}) => (lim.is_new
  ? `New accounts: up to ${lim.max_callable ?? REACT_DEFAULTS.newMaxCallable} people in campaigns until ${lim.until_paid ?? REACT_DEFAULTS.newUntilPaid} appointments are paid.`
  : '')
// The card check's refusals, in words (lead-spend reactivation_start codes).
export const CARD_WORDS = {
  prepaid: 'Prepaid and gift cards can’t be used. Add a credit or debit card.',
  shared_card: 'This card is already on another Ohvara account. Use a different card, or contact us.',
  declined: 'Your card was declined. Try another card.',
  no_card: 'Start your Dialer + Text campaign first. Paying for it saves your card.',
  needs_action: 'Your bank wants you to confirm the card.',
  card_owed: 'A charge on your card failed. Update your card in Billing and your lists start again.',
  over_limit: 'You’ve reached your limit for now. It goes up once 3 appointments are paid.',
  reactivation_off: 'Importing opens soon. Nothing was charged.',
}

// ── Calling ─────────────────────────────────────────────────────────────────────────────────────────────────────
// When attempt k (1-based) is due, from the list's start. Past the last attempt → null (stop).
export function attemptDueAt(startIso, k, s = REACT_DEFAULTS) {
  const days = s.cadenceDays || REACT_DEFAULTS.cadenceDays
  const max = Math.min(s.maxAttempts ?? REACT_DEFAULTS.maxAttempts, days.length)
  if (k < 1 || k > max) return null
  return new Date(new Date(startIso).getTime() + days[k - 1] * 86400000).toISOString()
}

// What a call's result does to the person (the database's reactivation_after_call does the same).
//   done: no more calls · dnc: on our do-not-call list for good · board: lands on the agent's Leads board
export function afterCall(outcome, attempt, s = REACT_DEFAULTS) {
  const max = Math.min(s.maxAttempts ?? REACT_DEFAULTS.maxAttempts, (s.cadenceDays || REACT_DEFAULTS.cadenceDays).length)
  switch (outcome) {
    case 'booked': return { status: 'booked', done: true, board: true }
    case 'transferred': return { status: 'transferred', done: true, board: true }
    case 'hard_no': return { status: 'not_interested', done: true, dnc: true }
    case 'opt_out': return { status: 'stop', done: true, dnc: true }
    case 'wrong_number': return { status: 'wrong_number', done: true }
    case 'not_now': return attempt >= max ? { status: 'not_now', done: true, reached: true } : { status: 'queued', reached: true }
    default: return attempt >= max ? { status: 'no_answer', done: true } : { status: 'queued' }
  }
}

// Inside 8 AM–8 PM (and the state's own stricter hours) in the given zone? hours = { start:'08:00', end:'20:00' }.
export function inWindow(localHHMM, hours = { start: REACT_DEFAULTS.callStart, end: REACT_DEFAULTS.callEnd }) {
  return localHHMM >= hours.start && localHHMM < hours.end
}

// ── Progress and quality ────────────────────────────────────────────────────────────────────────────────────────
// people: [{ status, attempts }]. worked = called at least once; reached = someone answered (booked, transferred,
// not now, not interested, stop); remaining = still to be called.
export function listProgress(people = []) {
  const p = { total: people.length, worked: 0, reached: 0, booked: 0, transferred: 0, stop: 0, wrong: 0, remaining: 0 }
  for (const x of people) {
    if ((x.attempts || 0) > 0) p.worked++
    if (['booked', 'transferred', 'not_now', 'not_interested', 'stop'].includes(x.status) || x.reached) p.reached++
    if (x.status === 'booked') p.booked++
    if (x.status === 'transferred') p.transferred++
    if (x.status === 'stop' || x.complaint) p.stop++
    if (x.status === 'wrong_number') p.wrong++
    if (['queued', 'calling', 'waiting_scrub', 'texting'].includes(x.status)) p.remaining++
  }
  return p
}

const pct = (a, b) => (b > 0 ? a / b : 0)
// Contact rate (reached ÷ worked), booked rate (booked + transferred ÷ reached), stop rate (stop ÷ reached).
// A list pauses itself once enough people were reached and the stop rate is over the limit.
export function listQuality(p, s = REACT_DEFAULTS) {
  const contact = pct(p.reached, p.worked)
  const booked = pct(p.booked + p.transferred, p.reached)
  const stop = pct(p.stop, p.reached)
  const minR = s.pauseMinReached ?? REACT_DEFAULTS.pauseMinReached
  const lim = s.pauseStopRate ?? REACT_DEFAULTS.pauseStopRate
  return { contact, booked, stop, pause: p.reached >= minR && stop > lim }
}
export const pctText = r => `${Math.round(r * 100)}%`

// List statuses in words (agent and admin).
// statusOf(list): the [tone, word] for a list, card pauses included.
export const statusOf = l => (l?.status === 'paused' && l?.pause_kind === 'card' ? LIST_STATUS.card : LIST_STATUS[l?.status] || ['mute', l?.status])
export const LIST_STATUS = {
  draft: ['mute', 'Not started'],
  waiting_payment: ['warn', 'Paying'],     // P952 lists only
  payment_failed: ['rose', 'Card declined'],
  waiting_scrub: ['blue', 'Getting ready'],
  working: ['green', 'Texting'],          // P1100: reactivation is a text campaign
  paused: ['warn', 'Paused'],
  card: ['rose', 'Paused: card declined'], // P957: pause_kind 'card'
  done: ['mute', 'Finished'],
  cancelled: ['mute', 'Cancelled'],
}

// P1123: an agent's own list can be any of these lead types (one per list, picked on upload). Each type has its own
// text set (migration 300). Only switched-on types are texted (upload_lead_types.texts_live; mortgage protection now):
// a list of another type uploads and starts, then waits until Ohvara turns its texts on. Fresh leads from our ads stay
// mortgage protection only (P1108).
export const LEAD_TYPES = [
  { key: 'mortgage_protection', label: 'Mortgage protection', short: 'Mortgage protection' },
  { key: 'final_expense', label: 'Final expense', short: 'Final expense' },
  { key: 'term_life', label: 'Term life', short: 'Term life' },
  { key: 'iul', label: 'IUL', short: 'IUL' },
  { key: 'veterans', label: 'Veterans', short: 'Veterans' },
  { key: 'truckers', label: 'Truckers', short: 'Truckers' },
  { key: 'general_life', label: 'General life insurance / not sure', short: 'General life' },
]
export const LIVE_LEAD_TYPES = ['mortgage_protection']
export const leadTypeLabel = (k, short = false) => { const t = LEAD_TYPES.find(x => x.key === k); return t ? (short ? t.short : t.label) : '' }
// Server rows ({ key, label, texts_live }) over our list; our list (mortgage protection on) when the table isn't there.
export const mergeLeadTypes = (rows = null) => LEAD_TYPES.map(t => {
  const r = (rows || []).find(x => x.key === t.key)
  return { ...t, live: r ? !!r.texts_live : LIVE_LEAD_TYPES.includes(t.key) }
})
export const TEXTS_WAIT = 'Texts start once approved'
export const textsWaitLine = k => `${leadTypeLabel(k)} texts start once approved. You can upload and start this list now; nobody is texted or charged until then.`
// The list's status words, with a list of a type whose texts aren't on yet saying so.
export const listStatusOf = (l, live = true, now = new Date()) => (!live && ['working', 'waiting_scrub'].includes(l?.status) ? ['blue', TEXTS_WAIT]
  : startsLine(l, now) ? ['blue', 'Getting ready'] : statusOf(l))
// P1168: a started list texts from the next morning, 9 AM in each lead's time zone. Before its first text the card says
// when, and while its local numbers are still being bought, that too. null once it's texting (or not started).
export function startsLine(l, now = new Date()) {
  if (l?.status !== 'working' || !l?.starts_at) return null
  const at = new Date(l.starts_at)
  if (!(at.getTime() > now.getTime())) return null
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const gap = Math.round((day(at) - day(now)) / 864e5)
  const when = gap <= 0 ? 'today' : gap === 1 ? 'tomorrow' : at.toLocaleDateString('en-US', { weekday: 'long' })
  return `${l.numbers_ready === false ? 'Getting your local numbers ready · ' : ''}Starts ${when} at 9 AM`
}
export const STARTS_HINT = 'The first texts go at 9 AM in each person’s own time zone.'
export const waitCardLine = k => `${leadTypeLabel(k)} texts start once approved. Nobody on this list is texted or charged until then.`
