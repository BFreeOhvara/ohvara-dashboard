// P1223 — the Agent Tracker's rules, shared by the page, the tests and (later) the server jobs that read the same data.
// Pure: no React, no network. A person has one step on one path, one status and one plain reason.
// Source of the rules: Nate's SIG Onboarding Rules (Dec 19). Every number, tier and state list below is a setting a
// Team Leader can change (DEFAULT_RULES), never a constant in the page.

const DAY = 86400000
export const STEPS = [
  ['applied', 'Applied'], ['call', 'Call booked'], ['studying', 'Studying'], ['exam', 'Exam booked'], ['passed', 'Passed'],
  ['npn', 'NPN + fingerprints'], ['contracting', 'Contracting'], ['academy', 'Academy'], ['signoff', 'Orientation + sign-off'], ['selling', 'Selling'],
]
export const STEP_KEYS = STEPS.map(([k]) => k)
const STEP_WORD = Object.fromEntries(STEPS)
export const stepWord = k => STEP_WORD[k] || 'Applied'
export const stepIndex = k => Math.max(0, STEP_KEYS.indexOf(k))
export const nextStep = k => STEP_KEYS[stepIndex(k) + 1] || null

// The Recruiting tab's stages on this path (one person, one list): what a stage there means here.
export const stepOfStage = (stage, path) => ({ new: 'applied', contacted: 'applied', booked: 'call', interview: 'call', contracting: 'contracting' }[stage]
  || (stage === 'joined' ? (path === 'getting_licensed' ? 'studying' : 'contracting') : STEP_KEYS.includes(stage) ? stage : 'applied'))

export const CARRIERS = ['TransAmerica', 'Mutual of Omaha', 'Americo', 'Corebridge', 'Ethos', 'Fidelity Life', 'Fidelity & Guaranty', 'American Amicable', 'Foresters', 'NLG', 'SBLI', 'Augustar', 'North American']

// Only the upline can send this one, and Eterna takes orientation sign-ups only after it.
export const UPLINE_FORM = 'https://signoff.eternaops.com/upline'
export const DEFAULT_RULES = {
  exam_watch: 10, exam_off: 14,          // days since the course started with no exam booked
  carrier_watch: 5, carrier_off: 14,     // days a carrier has been waiting
  carriers_needed_only: false,           // true: only while they still need carriers
  deal_watch: 7, deal_off: 14,           // days since the last approved deal
  same_step: 14,                         // days in any other step before Watch (0 = off)
  close_goal: 15, close_min_calls: 30,   // % and the calls before the close rate counts
  stale_import: 7,                       // days before Eterna data is called old
  tier1: ['Mutual of Omaha', 'TransAmerica', 'Americo'], tier2: ['Corebridge', 'Ethos'], carriers_total: 3,
  partial_counts: ['Mutual of Omaha'],
  states: 'AL AZ CO FL GA MD MI MS NV NM NC OH PA SC TN TX VA'.split(' '), states_now: 10, states_later: 15,
  program: 'Spark',
  discord_daily: false,
}
export const withRules = r => ({ ...DEFAULT_RULES, ...(r || {}) })

// ── Dates ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// Whole calendar days between two moments, in the viewer's zone (a date-only value is that day, not midnight UTC).
export const toDate = v => (v instanceof Date ? v : /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? new Date(`${v}T12:00:00`) : new Date(v))
// The Discord bot runs in UTC, so it counts days in a named zone; the page leaves this alone (the viewer's own zone).
let zone = null
export const setZone = z => { zone = z }
const dayNo = v => {
  const d = toDate(v)
  if (zone && !/^\d{4}-\d{2}-\d{2}/.test(String(v).length <= 16 ? String(v) : '')) return Math.floor(Date.parse(`${d.toLocaleDateString('en-CA', { timeZone: zone })}T00:00:00Z`) / DAY)
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY)
}
export const daysSince = (v, now = new Date()) => (v == null || v === '' || Number.isNaN(+toDate(v)) ? null : dayNo(now) - dayNo(v))
export const shortDate = v => toDate(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const dayDate = v => toDate(v).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')
const days = n => `${n} ${n === 1 ? 'day' : 'days'}`
const agoWord = n => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`)

// ── Carriers ───────────────────────────────────────────────────────────────────────────────────────────────────────
// Nate: Mutual of Omaha "Partial" counts as done. N/A, Rejected, Discarded and Not Started are never "stuck".
export function carrierState(c, rules = DEFAULT_RULES) {
  const s = String(c?.status || '').trim().toLowerCase()
  if (s === 'completed') return 'done'
  if (s === 'partial') return rules.partial_counts.includes(c.name) ? 'done' : 'waiting'
  if (s === 'sent to carrier' || s === 'sent to producer') return 'waiting'
  if (s === 'not started') return 'open'
  return 'none'
}
export function carrierNeeds(p, rules = DEFAULT_RULES) {
  const done = (p.carriers || []).filter(c => carrierState(c, rules) === 'done').map(c => c.name)
  const has = list => done.some(n => list.includes(n))
  return { done, tier1: has(rules.tier1), tier2: has(rules.tier2), total: done.length >= rules.carriers_total }
}
export const carriersMet = (p, rules) => { const n = carrierNeeds(p, rules); return n.tier1 && n.tier2 && n.total }
export function waitingCarriers(p, rules = DEFAULT_RULES, now = new Date()) {
  return (p.carriers || []).filter(c => carrierState(c, rules) === 'waiting')
    .map(c => ({ ...c, days: daysSince(c.at, now) })).sort((a, b) => (b.days ?? -1) - (a.days ?? -1))
}

// ── Status: one color, one reason ──────────────────────────────────────────────────────────────────────────────────
export const STATUS = { off: { word: 'Off Track', tone: 'rose' }, watch: { word: 'Watch', tone: 'warn' }, on: { word: 'On Track', tone: 'green' }, none: { word: 'No data yet', tone: 'mute' }, lead: { word: 'Team Leader', tone: 'blue' } }
const ORDER = { off: 0, watch: 1, none: 2, on: 3, lead: 4 }
const S = (status, reason, weight = 0) => ({ status, reason, weight })

export function closeRateLow(p, rules = DEFAULT_RULES) {
  const s = p.stats
  return !!s && s.close != null && s.calls != null && s.calls >= rules.close_min_calls && s.close < rules.close_goal
}

function stepStatus(p, r, now) {
  const d = p.dates || {}
  const inStep = daysSince(p.step_at, now)
  const slow = () => (inStep == null ? S('none', 'No data yet')
    : r.same_step > 0 && inStep >= r.same_step ? S('watch', `${stepWord(p.step)} for ${days(inStep)}`, inStep)
      : S('on', inStep <= 0 ? 'New in this step today' : `Day ${inStep} in this step`))
  if (p.step === 'studying') {
    if (['failed', 'no_show'].includes(d.exam_result)) {
      const what = d.exam_result === 'failed' ? 'Failed the exam' : 'Missed the exam'
      return d.retake_at ? (daysSince(d.retake_at, now) > 0 ? S('watch', `Retake was ${shortDate(d.retake_at)}. Result?`) : S('on', `Retake ${dayDate(d.retake_at)}`))
        : S('watch', `${what}, no retake booked`, 5)
    }
    const n = daysSince(d.course_start, now)
    // P1276: booked while they still study. The date is safe; the course has its own day to be done by.
    if (examDay(p)) {
      const t = daysSince(d.exam_at, now)
      if (t > 0) return S('watch', `Exam was ${shortDate(d.exam_at)}. Did they pass?`, 20 + t)
      if (t < 0 && n >= r.exam_off) return S('off', `Course not done, day ${n}`, n)
      if (t < 0 && p.blocker?.note && n >= r.exam_watch) return S('watch', `Blocker: ${p.blocker.note}`, n)
      return S('on', t === 0 ? 'Exam today' : n > 0 ? `Day ${n}, exam ${dayDate(d.exam_at)}` : `Exam ${dayDate(d.exam_at)}`)
    }
    if (n == null) return S('none', 'No course start date yet')
    if (n < 0) return S('on', `Course starts ${dayDate(d.course_start)}`)
    if (p.blocker?.note && n >= r.exam_watch) return S('watch', `Blocker: ${p.blocker.note}`, n)
    if (n >= r.exam_off) return S('off', r.exam_off === 14 ? 'Past week-2 cutoff, no exam' : `No exam booked, day ${n}`, n)
    if (n >= r.exam_watch) return S('watch', `No exam booked, day ${n}`, n)
    return S('on', `${p.course_pct != null ? `Course ${p.course_pct}%, d` : 'D'}ay ${n}, exam not booked`)
  }
  if (p.step === 'exam') {
    const n = daysSince(d.exam_at, now)
    if (n == null) return S('none', 'No exam date yet')
    return n > 0 ? S('watch', `Exam was ${shortDate(d.exam_at)}. Did they pass?`, 20 + n) : S('on', n === 0 ? 'Exam today' : `Exam ${dayDate(d.exam_at)}`)
  }
  if (p.step === 'selling') {
    const last = p.sales?.last || d.live_at
    const n = daysSince(last, now)
    if (n == null) return S('none', 'No deals or first day yet')
    const why = p.sales?.last ? `No deal in ${days(n)}` : `Live ${days(n)}, no deal yet`
    if (n >= r.deal_off) return S('off', why, n)
    if (n >= r.deal_watch) return S('watch', why, n)
    if (closeRateLow(p, r)) return S('watch', `Close rate ${p.stats.close}%, goal ${r.close_goal}%`)
    return S('on', p.sales?.last ? `Last deal ${agoWord(n)}` : `Live ${n <= 0 ? 'since today' : days(n)}`)
  }
  // P1301: Eterna sent their form back. That comes first, whichever carrier moved already.
  const k = r.eterna !== false && p.packet?.st === 'Needs Agent Correction' ? p.packet : null
  if (k) return saidFixed(k) ? S('on', 'Eterna is looking at their fix') : S('watch', 'Eterna wants something fixed', Math.max(0, daysSince(k.at, now) ?? 0))
  const at = p.step === 'contracting' && startSays(p, r, now)
  if (at) return at
  if (p.step === 'contracting' && !(p.carriers || []).length) return S('none', NO_DATA(r))
  return slow()
}
// P1301: new at Eterna, and no carrier has moved for them yet: it waits for their form, their agreement or Eterna itself, so nobody is asked about carriers.
export const beforeCarriers = (p, rules) => rules?.eterna !== false && !!p.packet?.st && !p.done?.contracts && !anyMoved(p)
// When they said "I fixed it" about what Eterna asks now. null = not said, Eterna asked for something after that, or it still shows it three days later.
export const AGAIN_DAYS = 3
export const saidFixed = k => { const s = k?.fixed && !(k.asked && Date.parse(k.asked) > Date.parse(k.fixed)) ? k.fixed : null; return s && !(k.kept && Date.parse(k.kept) - Date.parse(s) >= AGAIN_DAYS * 86400000) ? s : null }
// What My Requests says about their start, instead of "No Eterna data yet". Watch once the link may have run out, or once something waits longer than a
// carrier may. null = nothing to say here.
function startSays(p, r, now) {
  const k = p.packet
  if (!beforeCarriers(p, r)) return null
  const since = v => Math.max(0, daysSince(v, now) ?? 0), n = since(k.at)
  const open = (what, late, max) => (n >= max ? S('watch', `${late} ${days(n)}`, n) : S('on', `${what}, ${n ? `day ${n}` : 'since today'}`))

  if (FORM_OPEN.includes(k.st)) return isItemDone(p, 'eterna_form') ? null : open('Eterna’s form is open', 'Eterna’s form open for', LINK_DAYS)
  if (SIGN_OPEN.includes(k.st)) return isItemDone(p, 'eterna_sign') ? null : open('Eterna’s agreement to sign', 'Eterna’s agreement not signed in', r.carrier_watch + 1)
  if (ETERNA_OK.includes(k.st)) { const s = since(k.signed || k.at); return s > r.carrier_watch ? S('watch', `No carrier has moved in ${days(s)}`, s) : S('on', 'In at Eterna, no carrier yet') }
  return SIGNED.includes(k.st) ? open('Eterna is checking their form', 'Eterna still checking after', r.carrier_watch + 1) : S('none', `Eterna says “${k.st}”`)
}

// P1244: a Team Leader who sells is on the list but is never judged, counted or asked about.
export function statusOf(p, rules, now = new Date()) {
  if (p.leader) return { status: 'lead', reason: 'Team Leader', weight: 0 }
  const r = withRules(rules)
  const all = [stepStatus(p, r, now)]
  if (!r.carriers_needed_only || !carriersMet(p, r)) {
    const w = waitingCarriers(p, r, now)[0]
    if (w?.days > r.carrier_off) all.push(S('off', `${w.name} stuck ${days(w.days)}`, w.days))
    else if (w?.days > r.carrier_watch) all.push(S('watch', `${w.name} stuck ${days(w.days)}`, w.days))
  }
  // Nate: nobody is onboarded in Eterna before NPN + fingerprints.
  if ((p.dates?.eterna_at || p.carriers?.length) && stepIndex(p.step) < stepIndex('contracting')) all.push(S('watch', 'In Eterna before NPN + fingerprints'))
  const best = [...all].sort((a, b) => ORDER[a.status] - ORDER[b.status])[0]
  return { status: best.status, reason: best.reason, weight: best.weight }
}

// The next thing with a date on it, shown on the row ("Exam Tue Dec 29").
export function nextDate(p, now = new Date()) {
  const d = p.dates || {}
  const at = [[failedExam(p) ? 'Retake' : 'Exam', examDay(p)], ['Fingerprints', d.fingerprints_done ? null : d.fingerprints_at],
    ['Orientation', d.orientation_done ? null : d.orientation_at], ['First day', p.step === 'selling' && p.sales?.last ? null : d.live_at], ['Check', p.check_at]]
    .filter(([, v]) => v && daysSince(v, now) <= 0).sort((a, b) => toDate(a[1]) - toDate(b[1]))[0]
  return at ? { what: at[0], at: at[1], text: `${at[0]} ${daysSince(at[1], now) === 0 ? 'today' : dayDate(at[1])}` } : null
}

// ── The list ───────────────────────────────────────────────────────────────────────────────────────────────────────
export function buildRows(people = [], rules, now = new Date()) {
  return people.filter(p => !p.out).map(p => ({ ...p, ...statusOf(p, rules, now), next: nextDate(p, now) }))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.weight - a.weight || a.name.localeCompare(b.name))
}
export const countRows = rows => rows.reduce((c, r) => { if (r.status in c) c[r.status]++; return c }, { off: 0, watch: 0, on: 0, none: 0 })
export function filterRows(rows, { status = 'all', step = 'all', leader = 'all', q = '' } = {}) {
  const n = q.trim().toLowerCase()
  return rows.filter(r => (status === 'all' || r.status === status) && (step === 'all' || r.step === step)
    && (leader === 'all' || (leader === 'none' ? !r.handler : r.handler === leader)) && (!n || r.name.toLowerCase().includes(n)))
}
// The one quiet line for leaders-chat. Nothing to say = no line.
export function dailyLine(rows) {
  const n = countRows(rows).off + countRows(rows).watch
  return n ? `${n} ${n === 1 ? 'agent needs' : 'agents need'} a look` : null
}

// ── What they need next ────────────────────────────────────────────────────────────────────────────────────────────
// One ordered list. `auto` items answer themselves from Eterna data; the rest are one tap. `date` = Done asks for a
// date (it's what the next step or check hangs on). Anything from a step they're already past counts as done, except
// auto items, which stay until the data says so.
// P1276: this is the one order. The recruit's portal (path1234.js), an agent's own next step (own1245.js), Athena, the emails and
// the bot follow it, and src/p1276.test.js fails when one of them doesn't. Orientation waits for the upline form, and the
// clearing for everything before it.
export const NIPR = 'https://nipr.com/licensing-center/apply-for-a-license' // where a license is bought, the first one and every next state
export const CHECKLIST = [
  { key: 'course_start', step: 'studying', label: 'Start the course', date: 'course_start' },
  { key: 'exam_booked', step: 'studying', label: 'Book the exam', date: 'exam_at', ahead: true, time: true, link: 'https://www.pearsonvue.com', linkWord: 'Pearson VUE' },
  { key: 'exam_passed', step: 'exam', label: 'Pass the exam' },
  { key: 'fingerprints_booked', step: 'passed', label: 'Book fingerprints', date: 'fingerprints_at', ahead: true },
  { key: 'license', step: 'passed', label: 'Buy the state license', date: 'license_at', link: NIPR, linkWord: 'NIPR' },
  { key: 'npn_applied', step: 'passed', label: 'Apply for the NPN', date: 'npn_applied_at', link: 'https://nipr.com', linkWord: 'NIPR' },
  { key: 'fingerprints_done', step: 'npn', label: 'Get fingerprints done' },
  { key: 'npn_issued', step: 'npn', label: 'NPN issued', date: 'npn_at' },
  { key: 'eterna', step: 'contracting', label: 'Onboard in Eterna', date: 'eterna_at', link: 'https://agent.goeterna.com/onboard', linkWord: 'Eterna' },
  { key: 'eterna_form', step: 'contracting', label: 'Fill in Eterna’s form', hint: 'Eterna emails them a link, and it runs out', link: 'https://agent.goeterna.com/my-requests', linkWord: 'My Requests' },
  { key: 'eterna_sign', step: 'contracting', label: 'Sign Eterna’s agreement', hint: 'It comes to them from DocuSign', link: 'https://agent.goeterna.com/my-requests', linkWord: 'My Requests' },
  { key: 'vtr', step: 'contracting', label: 'Fill out VTR’s form', hint: 'At least 7 days before training', link: 'https://vtrcontracting.netlify.app', linkWord: 'VTR’s form' },
  { key: 'program', step: 'contracting', auto: true },
  { key: 'tier1', step: 'contracting', auto: true }, { key: 'tier2', step: 'contracting', auto: true }, { key: 'third', step: 'contracting', auto: true },
  { key: 'prework', step: 'academy', label: 'Finish Academy pre-work', link: 'https://academy.eternaops.com', linkWord: 'Academy' },
  { key: 'expectations', step: 'academy', label: 'Sign Expectations', link: 'https://academy.eternaops.com', linkWord: 'Academy' },
  { key: 'carrier_proof', step: 'academy', label: 'Upload carrier proof', link: 'https://academy.eternaops.com', linkWord: 'Academy' },
  { key: 'academy_exam', step: 'academy', label: 'Pass the Academy exam, 80%+', link: 'https://academy.eternaops.com', linkWord: 'Academy' },
  { key: 'roleplay', step: 'academy', label: 'Roleplay: 3 to 5 short a day, 2 recordings reviewed' },
  { key: 'crm', step: 'signoff', label: 'Set up CRM + Dialpad' },
  { key: 'upline', step: 'signoff', label: 'Send Eterna the upline form', hint: 'The day they pass the Academy exam. Orientation waits for it.', link: UPLINE_FORM, linkWord: 'Eterna’s form' },
  { key: 'orientation', step: 'signoff', label: 'Register for orientation (by Mon 9 AM ET)', date: 'orientation_at', ahead: true },
  { key: 'states', step: 'signoff', auto: true },
  { key: 'state_proof', step: 'signoff', label: 'Upload state proof' },
  { key: 'mocks', step: 'signoff', label: 'Pass 8 mock calls (80+ on 1 to 7, 70+ on 8)' },
  { key: 'signoff', step: 'signoff', label: 'Final sign-off', date: 'signoff_at' },
  { key: 'cleared', step: 'signoff', label: 'Clear them for calls' },
]
// ── P1301: what Eterna itself shows ──
// Some steps answer themselves from Eterna. p.packet = the bare facts the server sends (packet_json in the database, which has the same rules as
// here: scripts/p1300-fuzz.mjs compares them): st = their word on My Requests · at = since when · kept = the last Onboarding update that was kept and had them ·
// read = the same for Contracting · signed = the first day it was signed · outside = carriers they still have somewhere else · call = their first day in
// Agent 360 · mail = their email is on My Requests · npn = Eterna has their license number.
export const FORM_OPEN = ['Pending Agent Action', 'Awaiting Common Questions', 'Awaiting Appointments', 'Awaiting Carrier Questions', 'Awaiting Financial Info']
export const SIGN_OPEN = ['DocuSign Generating', 'DocuSign Sent to Agent', 'DocuSign Failed']
export const SIGNED = ['DocuSign Signed', 'Apps Submitted to Carriers', 'Pending Admin Review', 'Agent Creation Failed', 'Needs Agent Correction', 'Approved', 'Onboarding Complete']
export const ETERNA_OK = ['Approved', 'Onboarding Complete']
export const LINK_DAYS = 10 // the link to Eterna's form may have run out by then. "Resend invite" gives it five more days
const MOVED = ['sent to producer', 'sent to carrier', 'partial', 'completed', 'rejected']
export const anyMoved = p => (p?.carriers || []).some(c => MOVED.includes(String(c?.status || '').trim().toLowerCase()))
// true = done, false = not yet, null = it says nothing: they aren't there, or the word (Deferred Agents, Invalid) is about something else.
export function eternaSays(p, key) {
  const k = p?.packet || {}
  if (key === 'old_contracts') return k.outside == null ? null : k.outside === 0
  if (key !== 'eterna_form' && key !== 'eterna_sign') return null
  return anyMoved(p) || SIGNED.includes(k.st) ? true : SIGN_OPEN.includes(k.st) ? key === 'eterna_form' : FORM_OPEN.includes(k.st) ? false : null
}
// A tick by hand counts, until an update that was kept and came in later still says no. In hours: Eterna shows its own form and signature the same
// day, and a carrier somewhere else takes about a week to let go. No update, or one that's held = nothing changes.
export const BELIEVE = { eterna_form: 12, eterna_sign: 12, old_contracts: 168 }
export function eternaSaysNo(p, key) {
  if (!(key in BELIEVE) || eternaSays(p, key) !== false) return false
  const tick = p.done?.[key], read = key === 'old_contracts' ? p.packet.read : p.packet.kept
  return !tick || (!!tick.at && Date.parse(read) - Date.parse(tick.at) >= BELIEVE[key] * 3600000)
}
function packetDone(p, key) {
  if (eternaSays(p, key) || (p.done?.[key] && !eternaSaysNo(p, key))) return 'yes'
  // Eterna says nothing, and they have contracts there or said they signed them: then the two before it are behind them
  return key !== 'old_contracts' && eternaSays(p, key) === null && (p.carriers?.length || p.has_carriers || p.done?.contracts) ? 'shown' : ''
}
const onFile = (p, key) => (key === 'npn_issued' ? p.npn : key === 'license' ? p.packet?.npn && p.states?.length : key === 'fingerprints_done' ? p.packet?.npn && ETERNA_OK.includes(p.packet.st)
  : key === 'eterna' ? p.packet?.st && p.packet.st !== 'Invalid' : key === 'crm' ? p.packet?.call : key === 'new_email' ? p.packet?.mail : null)
// Is it done? One answer for the leader's list, the recruit's portal, Athena and the bot. 'yes' = ticked, dated or on file.
// 'shown' = a later thing proves it: the Academy gives the exam only after the lessons and the carrier proof, and Eterna takes
// nobody for orientation before the leader's form.
const SHOWN_BY = { prework: ['expectations', 'carrier_proof', 'academy_exam'], carrier_proof: ['academy_exam'], upline: ['orientation', 'signoff', 'cleared'] }
export function isItemDone(p, key) {
  if (key in BELIEVE) return packetDone(p, key)
  const date = CHECKLIST.find(i => i.key === key)?.date
  if (p.done?.[key] || (date && p.dates?.[date]) || onFile(p, key) || (['eterna', 'vtr'].includes(key) && (p.carriers?.length || p.has_carriers))) return 'yes'
  return (SHOWN_BY[key] || []).some(k => isItemDone(p, k)) ? 'shown' : ''
}
// How many states somebody starts with and has to get to, and how many they have. The portal's own rules carry `states` as the number.
export function statesOf(p, rules) {
  const r = withRules(rules), lead = Array.isArray(r.states) ? r.states : r.lead_states || DEFAULT_RULES.states
  const now = typeof rules?.states === 'number' ? rules.states : r.states_now, have = (p.states || []).filter(s => lead.includes(s)).length
  return { have, now, later: Math.max(now, r.states_later), done: have >= now || !!p.done?.states, from: lead }
}
const CONTRACT_LINK = { link: 'https://agent.goeterna.com/contracting', linkWord: 'Eterna' }
// P1300: a team without Eterna (rules.eterna === false): nothing that's only Eterna's or VTR's on its list, and nothing says Eterna. The same
// keys as team_steps_rows in the database and the lines with eterna: true in path1234.js.
const ETERNA_ONLY = ['eterna_form', 'eterna_sign', 'vtr', 'program', 'prework', 'expectations', 'carrier_proof', 'academy_exam', 'crm', 'upline', 'orientation', 'state_proof']
export const OWN_CONTRACTS = { key: 'eterna', step: 'contracting', date: 'eterna_at', label: 'Start their carrier contracts' }
const listFor = rules => (rules?.eterna !== false ? CHECKLIST : CHECKLIST.filter(i => !ETERNA_ONLY.includes(i.key)).map(i => (i.key === 'eterna' ? OWN_CONTRACTS : i)))
function NO_DATA(r) { return r.eterna === false ? 'No carriers yet' : 'No Eterna data yet' }
const orList = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}`)

function autoItem(key, p, r, now) {
  const seen = !!p.imported_at || (p.carriers || []).length > 0
  const need = carrierNeeds(p, r), link = r.eterna === false ? {} : CONTRACT_LINK
  const none = r.eterna === false || !p.packet?.st ? NO_DATA(r) : ETERNA_OK.includes(p.packet.st) ? 'Nothing from a carrier yet' : 'Starts once Eterna says yes' // P1301
  const on = list => { const w = waitingCarriers(p, r, now).find(c => !list || list.includes(c.name)); return w ? `${w.name}: ${String(w.status).toLowerCase()}${w.days != null ? `, ${days(w.days)}` : ''}` : null }
  if (key === 'program') return { done: !p.program || p.program === r.program || !!p.done?.program, skip: !p.program, tick: true, label: 'Confirm program', hint: `Eterna says ${p.program}, we use ${r.program}`, ...CONTRACT_LINK }
  if (key === 'tier1') return { done: need.tier1, label: `Tier 1 carrier: ${orList(r.tier1)}`, hint: seen ? on(r.tier1) : none, ...link }
  if (key === 'tier2') return { done: need.tier2, label: `Tier 2 carrier: ${orList(r.tier2)}`, hint: seen ? on(r.tier2) : none, ...link }
  if (key === 'third') return { done: need.total, label: `${r.carriers_total} carriers in total`, hint: seen ? [`${need.done.length} done`, on(null)].filter(Boolean).join('. ') : none, ...link }
  const s = statesOf(p, r)
  return { done: s.done, label: `${s.now}+ lead states licensed`, hint: p.states ? `${s.have} of ${s.now} now, ${s.later} within 30 days` : r.eterna === false ? 'No states yet' : NO_DATA(r), link: NIPR, linkWord: 'NIPR' }
}
export function checklist(p, rules, now = new Date()) {
  const r = withRules(rules)
  const at = stepIndex(p.step)
  const items = listFor(rules).map(i => {
    const s = stepIndex(i.step)
    if (i.auto) { const a = autoItem(i.key, p, r, now); return a.skip ? null : { ...i, ...a, later: s > at && !a.done } }
    const mark = p.done?.[i.key]
    const known = isItemDone(p, i.key)
    const again = i.key === 'exam_booked' && failedExam(p)
    if (again) return { ...i, label: 'Book the retake', date: 'retake_at', done: !!p.dates.retake_at, later: false }
    const past = s < at && !eternaSaysNo(p, i.key) // a later step proves it, unless Eterna itself still waits for it (P1301)
    return { ...i, done: !!known || past, by: mark?.by, at: mark?.at, assumed: known !== 'yes' && (!!known || past), later: s > at }
  }).filter(Boolean)
  const is = k => items.find(i => i.key === k)
  if (is('upline') && !is('upline').done) is('orientation').later = true
  if (items.some(i => i.key !== 'cleared' && !i.done)) is('cleared').later = true
  return { now: items.filter(i => !i.done && !i.later), later: items.filter(i => !i.done && i.later), done: items.filter(i => i.done) }
}

// Failed or missed: back at Studying until the retake is passed.
export const failedExam = p => p.step === 'studying' && ['failed', 'no_show'].includes(p.dates?.exam_result)
// The day of the test that counts right now. P1276: somebody can pick it while they still study, so it isn't only "Exam booked".
export const examDay = p => { const d = p.dates || {}; return (failedExam(p) ? d.retake_at : p.step === 'exam' || (p.step === 'studying' && !d.exam_result) ? d.exam_at : null) || null }
// With their own portal somebody can book the test and go on with the course: they stay in Studying until the course exam is done.
export const courseOpen = p => !!p.path_link && p.path !== 'licensed' && !p.done?.course_exam
// The exam day is here (or past) and nobody said how it went.
export const wantsResult = (p, now = new Date()) => { const at = examDay(p); return at ? daysSince(at, now) >= 0 : p.step === 'exam' || failedExam(p) }

// ── One change to one person ───────────────────────────────────────────────────────────────────────────────────────
// Every change is dated, logged with who made it, and counts as "a person confirmed this today".
export const TRAIN_KEEP = 40
export function applyChange(p, c, by, at = new Date().toISOString()) {
  const n = { ...p, dates: { ...p.dates }, done: { ...p.done }, step_dates: { ...p.step_dates }, log: [...(p.log || [])], confirmed_at: at, confirmed_by: by }
  const log = (kind, text) => n.log.unshift({ at, by, kind, text })
  const go = (step, why) => { if (step === n.step) return; log('step', why || `${stepWord(n.step)} → ${stepWord(step)}`); n.step = step; n.step_at = at; n.step_dates[step] = at; if (step === 'selling' && !n.dates.live_at) n.dates.live_at = at.slice(0, 10) }
  if (c.done) {
    const item = CHECKLIST.find(i => i.key === c.done)
    const retake = c.done === 'exam_booked' && failedExam(p)
    if (!retake) n.done[c.done] = { at, by }
    const dk = retake ? 'retake_at' : item?.date
    if (dk) n.dates[dk] = c.date || at.slice(0, 10)
    if (c.done === 'exam_booked') delete n.dates.said_result // a new date: their page asks how that one went
    log('done', `${retake ? 'Retake booked' : item?.label || (c.done === 'program' ? 'Program confirmed' : c.done)}${dk && c.date ? `: ${dayDate(c.date)}` : ''}`)
    if (c.done === 'exam_booked' && !retake && n.step === 'studying' && !courseOpen(p)) go('exam')
    if (c.done === 'exam_passed') { n.dates.exam_result = 'passed'; go('passed') }
    if (c.done === 'fingerprints_done') n.dates.fingerprints_done = at.slice(0, 10)
  }
  if (c.undo) {
    const item = CHECKLIST.find(i => i.key === c.undo)
    delete n.done[c.undo]
    if (item?.date) delete n.dates[item.date]
    if (c.undo === 'fingerprints_done') delete n.dates.fingerprints_done
    log('done', `Not done: ${item?.label || c.undo}`)
  }
  if (c.result) {
    n.dates.exam_result = c.result
    n.dates.exam_result_at = at.slice(0, 10)
    if (c.result === 'passed') { n.done.exam_passed = { at, by }; go('passed') } else {
      delete n.done.exam_booked; delete n.dates.retake_at
      const what = c.result === 'failed' ? 'Failed the exam' : 'Missed the exam'
      if (n.step === 'studying') log('step', what); else go('studying', `${what}, back to Studying`)
    }
  }
  if (c.step) go(c.step)
  if ('course_pct' in c) { n.course_pct = c.course_pct; log('note', `Course ${c.course_pct}%`) }
  if ('blocker' in c) { n.blocker = c.blocker ? { note: c.blocker, at, by } : null; log('note', c.blocker ? `Blocker: ${c.blocker}` : 'Blocker cleared') }
  if ('handler' in c) { n.handler = c.handler || null; n.handler_name = c.handler_name || null; log('assign', c.handler ? `${c.handler_name} is handling them` : 'Nobody handling them') }
  if ('out' in c) { n.out = c.out || null; log('step', c.out ? 'Left the team' : 'Back on the team') }
  if ('check_at' in c) { n.check_at = c.check_at || null; log('note', c.check_at ? `Check on them ${dayDate(c.check_at)}` : 'No check date') }
  if (c.train) { const t = new Set(p.training || []); if (c.came === false) t.delete(c.train); else t.add(c.train); n.training = [...t].sort().slice(-TRAIN_KEEP) }
  if (c.note) log('note', c.note)
  if (c.confirm) log('confirm', 'Still true')
  return n
}

// The path with the date each step was reached.
export const pathOf = p => STEPS.map(([key, label], i) => ({ key, label, state: i < stepIndex(p.step) ? 'done' : i === stepIndex(p.step) ? 'now' : 'next', at: p.step_dates?.[key] || (key === p.step ? p.step_at : null) }))
