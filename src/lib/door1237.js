// P1237 — Eterna updates itself. A Grok Bot reads the Eterna portal and drops the rows at one door (the eterna-door function).
// This file is everything the door decides, pure: what it reads, what it refuses, who a row is about, what would change, and
// when a run is odd enough to hold. supabase/functions/eterna-door/door.js is packed from it (npm run sync:athena).
// Everything that arrives is data. Nothing in it is ever run, followed or shown as anything but text.
import { CARRIERS } from './tracker1223.js'
import { cleanName, readCells, statesIn } from './trackerImport1223.js'
import { isoDate } from './bookImport.js'
import { readPolicies } from './doorPolicies1240.js'
import { bossIn, isOwner, ownerNames, payLevelOf, whoIn } from './payWho1284.js'
import { freshOf, joinsOf, tagOf, tooMany, whoAll } from './doorPeople1289.js'
export { whoIs } from './doorPeople1289.js'
export { planPolicies } from './doorPolicies1240.js'
export { answerAsk, compareAsk, linkOf, readAnswer, readDocs, readParts, readRates, readReply } from './handbookDoor1229.js'
export { onlyOnce, readPay } from './payDoor1243.js' // P1284: what Eterna paid comes through this door too

export const KINDS = { contracting: 'Contracting', onboarding: 'Onboarding', calls: 'Calls', policies: 'Policies' }
export const MAX_BYTES = 600000, MAX_ROWS = 500, OKS = 3
export const CARRIER_WORDS = ['Not Started', 'Sent to Producer', 'Sent to Carrier', 'Partial', 'Completed', 'Rejected', 'Discarded', 'N/A']
export const ONBOARD_WORDS = ['Deferred Agents', 'Pending Agent Action', 'Awaiting Common Questions', 'Awaiting Appointments', 'Awaiting Carrier Questions', 'Awaiting Financial Info', 'DocuSign Generating',
  'DocuSign Sent to Agent', 'DocuSign Failed', 'DocuSign Signed', 'Apps Submitted to Carriers', 'Pending Admin Review', 'Agent Creation Failed', 'Needs Agent Correction', 'Approved', 'Onboarding Complete', 'Invalid']

const key = h => String(h ?? '').toLowerCase().replace(/[^a-z0-9%]/g, '')
const digits = v => String(v ?? '').replace(/\D/g, '')
// Remembered: one read compares the same few hundred names thousands of times.
const remember = f => { const m = new Map(); return v => { let k = m.get(v); if (k === undefined) { k = f(v); if (m.size > 5000) m.clear(); m.set(v, k) } return k } }
export const nameKey = /* @__PURE__ */ remember(v => cleanName(v).toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim())
// P1289: a name with a word that has no a-z letters in it ("李 小龙", "Иван Smith") goes by how it's written, so it's still somebody, and never two people at once.
export const keyOf = /* @__PURE__ */ remember(v => { const k = nameKey(v), w = cleanName(v); return k && !w.split(' ').some(x => /\p{L}/u.test(x) && !/[a-z]/i.test(x.normalize('NFD'))) ? k : (w || String(v || '').trim()).toLowerCase().slice(0, 120) })
const text = v => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '')

// ── Refused outright: the whole drop, nothing kept. Named by its heading, never its value. ─────────────────────────
export const NEVER = /^ssn|ssn$|socialsec|routing|bankacc|bankname|accountnumber|cardnumber|dateofbirth|^dob$|birthdate|password|passcode|onetimecode|taxid/
// ── Left out: the column is never read. Pay, clients and policies aren't ours to keep. ──────────────────────────────
// P1284: all but one. Commission Tier is lifted out first, for that agent's own Pay page: see TIER. "You" marks the person the bot is signed in as.
const SKIP = /commission|^comp$|complevel|^tier|balance|debt|reserve|client|policy|writingnumber|notes?$|editrequest|^rcb(?!%$|percent$|pct$)/
const TIER = 'commissiontier'
const SSN = /(^|[^\d-])\d{3}[- ]\d{2}[- ]\d{4}(?![\d-])/
const LONG = /(?:\d[ -]?){13,}/   // a card or bank number
export const leaks = v => SSN.test(v) || LONG.test(v)
// ── P1301: "Fix", what Eterna wants changed (only with Needs Agent Correction) ──
// Eterna's own words, for that one person and their leaders. Raven's call: one with a phone number, an email, an address or a long number in it is left
// out, and the rest of the run is kept. In every other cell that refuses the whole run.
export const FIX = 'Needs Agent Correction'
const MAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i, PHONE = /(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}/, NUMBER = /\d(?:[ .-]?\d){4,}/
const STREET = /\b\d{1,6}\s+(?:[\p{L}.'’]+\s+){1,4}(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|ct|court|way|pl|place|cir|circle|hwy|highway|pkwy|parkway|ter|terrace)\b|\bp\.?\s?o\.?\s+box\b/iu
const HELLO = /^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))(?:\s+[\p{L}'’.]+){0,3}\s*[,!:;]+\s*/iu, BYE = /([.!?])\s+(?:thank you|thanks|best regards|kind regards|regards|sincerely)\b[^.!?]{0,40}[.!]?$/i
// → the words, '' when there's nothing in it, or null when it has to stay out.
export function fixIn(v, name = '') {
  const s = text(v)
  if (!s || /^[-–—]+$/.test(s)) return ''
  if (leaks(s) || MAIL.test(s) || PHONE.test(s) || NUMBER.test(s) || STREET.test(s)) return null
  const call = String(name).trim().split(/\s+/)[0].toLowerCase(), own = w => (call && w.toLowerCase().startsWith(call) && /^\s*[,!:]/.test(w.slice(call.length)) ? w.slice(call.length).replace(/^\s*[,!:]\s*/, '') : w)   // "Dana, your check is blurry"
  const t = own(s.replace(/https?:\/\/\S+|\bwww\.\S+/gi, '(link)').replace(HELLO, '')).replace(BYE, '$1').trim()
  if (!/\p{L}{2}/u.test(t)) return ''
  const cut = t.length > 600 ? `${t.slice(0, 600).replace(/\s+\S*$/, '')}…` : t
  return cut[0].toUpperCase() + cut.slice(1)
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
export function dayOf(v, today) {
  const s = text(v)
  let d = isoDate((/\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.exec(s) || [''])[0])
  if (!d) { const m = /\b([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})\b/i.exec(s); const i = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1; if (i >= 0) d = isoDate(`${m[3]}-${i + 1}-${m[2]}`) }
  return d && d >= '2015-01-01' && (!today || d <= today) ? d : null
}
const wordIn = (v, words) => { const s = text(v).toLowerCase(); return words.filter(w => s.startsWith(w.toLowerCase())).sort((a, b) => b.length - a.length)[0] || null }
const number = (v, min, max) => { const m = /-?\d+(\.\d+)?/.exec(text(v).replace(/,/g, '')); const n = m ? Number(m[0]) : null; return n != null && n >= min && n <= max ? Math.round(n * 100) / 100 : null }
export const nameOf = v => {
  let s = cleanName(text(v).normalize('NFC')).replace(/\bNPN\b.*$/i, '').replace(/[\s#:]*\d{4,}\s*$/, '').trim()
  const m = /^([^,]+), ([^,]+)$/.exec(s)
  if (m && !/^(jr|sr|ii|iii|iv)\.?$/i.test(m[2])) s = `${m[2]} ${m[1]}`
  return /^[\p{L}\p{M}'’. ,-]{2,80}$/u.test(s) && /\p{L}/u.test(s) ? s : null
}
// 9 digits is a Social Security number, not an NPN
export const npnOf = v => { const d = digits(v); return /^\d{4,8}$|^\d{10}$/.test(d) ? d : null }

// "100", "100%" and "Tier 100" are 100. Not one of Pay's levels (50 to 145, by 5): nothing.
export const levelOf = v => { const m = /^\D*(\d{2,3})(?:\.0+)?\D*$/.exec(text(v)), n = m ? Number(m[1]) : 0; return n >= 50 && n <= 145 && n % 5 === 0 ? n : null }
// Eterna's Program Type, the way Pay says it.
export const programOf = v => ({ limitless: 'Limitless', spark: 'Spark', 'spark+': 'Spark+', sparkplus: 'Spark+', sparkx: 'SparkX' })[text(v).toLowerCase().replace(/[\s_-]+/g, '')] || null

const first = (r, ks) => { for (const k of ks) if (text(r[k])) return text(r[k]); return '' }
const NAME = ['agentname', 'agent', 'agentnamewithnpn', 'name']
const CALL = { calls: ['inboundcalls', 'calls', 'calls30d'], close: ['closing%', 'closing', 'closerate', 'close%'], ap_call: ['apcall', 'appercall'], hours: ['hrswk', 'hoursperweek', 'hourswk', 'hrsperweek'], subs: ['subs', 'submissions'], m3: ['3mo%', '3mopersist', '3month%', '3mopersist%'],
  d30: ['30d%', '30dpersist', '30dpersist%', '30day%', '30daypersist', '30daypersist%'], rcb: ['rcb%', 'rcbpercent', 'rcbpct'] } // P1270: 30-day persistency and rapid chargebacks, the percents only

const READ = {
  contracting(r, day) {
    const cars = []; const odd = []
    for (const name of CARRIERS) {
      const k = key(name), cell = first(r, [`${k}status`, k])
      if (!cell || /^[-–—]+$/.test(cell)) continue
      const status = wordIn(cell, CARRIER_WORDS)
      if (!status) odd.push(name)
      else cars.push({ name, status, at: dayOf(r[`${k}date`], day) || dayOf(cell, day) })
    }
    const states = statesIn(first(r, ['licensedstatesdetail', 'licensedstates', 'states']))
    const program = first(r, ['programtype', 'program']), away = first(r, ['outsidecarriers', 'outsidecarrier'])
    const outside = /^(none|no)$/i.test(away) ? 0 : /^\D*\d{1,2}\D*$/.test(away) ? number(away, 0, 60) : null   // P1301: how many they still have with their last agency. 0 = none left
    return { cars, ...(outside != null ? { outside: Math.round(outside) } : {}), states: states.length ? states : null, program: /^[\p{L}\d &'.+-]{2,40}$/u.test(program) ? program : null, odd }
  },
  onboarding(r, day, name) {
    const cell = first(r, ['status']), status = wordIn(cell, ONBOARD_WORDS)
    let at = dayOf(r.lastupdated, day)
    const n = number(r.daysinstatus, 0, 2000)
    if (n != null) at = new Date(Date.parse(`${day}T12:00:00Z`) - Math.floor(n) * 86400000).toISOString().slice(0, 10)   // the day this status began, not the last edit
    // P1301: who invited them, and what Eterna wants fixed. noFix = a note came and had to stay out.
    const upline = nameOf(first(r, ['upline', 'uplinename'])), fix = status === FIX && r.fix != null ? fixIn(r.fix, name) : ''
    return { onb: status ? { status, at } : null, ...(upline ? { upline } : {}), ...(fix ? { fix } : fix === null ? { noFix: true } : {}), odd: cell && !status ? ['Status'] : [] }
  },
  calls(r) {
    const c = { calls: number(first(r, CALL.calls), 0, 20000), close: number(first(r, CALL.close), 0, 100), ap_call: number(first(r, CALL.ap_call), 0, 100000), hours: number(first(r, CALL.hours), 0, 168), subs: number(first(r, CALL.subs), 0, 5000), m3: number(first(r, CALL.m3), 0, 100), d30: number(first(r, CALL.d30), 0, 100), rcb: number(first(r, CALL.rcb), 0, 100) }
    for (const k of ['calls', 'subs']) if (c[k] != null) c[k] = Math.round(c[k])
    return { calls: Object.values(c).some(v => v != null) ? c : null, odd: [] }
  },
}
const NEEDS = {
  contracting: h => [!NAME.some(k => h.has(k)) && 'Agent Name', !CARRIERS.some(c => h.has(key(c)) || h.has(`${key(c)}status`)) && 'the carriers'],
  onboarding: h => [!NAME.some(k => h.has(k)) && 'Agent Name', !h.has('status') && 'Status'],
  calls: h => [!NAME.some(k => h.has(k)) && 'Agent', ![...CALL.calls, ...CALL.close, ...CALL.subs].some(k => h.has(k)) && 'Inbound calls, Closing % or Subs'],
}
export const no = (error, status = 400) => ({ error, status })

// One drop, read. day = today in Central time. { error, status } or { type, run, day, rows, total, notes }.
export function readDrop(b, day) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return no('Send one JSON object with type, run and rows.')
  const type = text(b.type).toLowerCase()
  if (type === 'xcel') return no('xcel isn’t open yet. Send contracting, onboarding, calls, policies, ideas or stopped.')
  if (!KINDS[type]) return no('type is contracting, onboarding, calls, policies, ideas or stopped.')
  const run = text(b.run)
  if (!/^[\w:.-]{4,60}$/.test(run)) return no('run is a name for this run, 4 to 60 letters, numbers or dashes, like 2026-12-24-0805. Use a new one each time.')
  if (type === 'policies') return readPolicies(b, day, run) // P1240
  let raw = b.rows
  if (raw == null && typeof b.csv === 'string') { const [head = [], ...body] = readCells(b.csv); raw = body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))) }
  if (!Array.isArray(raw) || raw.some(r => !r || typeof r !== 'object' || Array.isArray(r))) return no('rows is a list, one object per person, with Eterna’s own column names.')
  if (raw.length > MAX_ROWS) return no(`At most ${MAX_ROWS} rows in one drop.`, 413)
  const heads = new Set(), left = new Set()
  const rows0 = []
  for (const r of raw) {
    const o = {}
    for (const [h, v] of Object.entries(r)) {
      const k = key(h)
      if (NEVER.test(k)) return no(`Refused, nothing was kept: “${text(h).slice(0, 40).replace(/[^\p{L}\d %/#-]/gu, '')}” is private. Never send that column.`, 422)
      if (type === 'contracting' && k === TIER) { o[TIER] = levelOf(v); continue }
      if (type === 'contracting' && k === 'you') { if (v === true || /^(y|yes|true|1)$/i.test(text(v))) o.you = true; continue }
      if (type === 'onboarding' && k === 'fix') { o.fix = v; continue }   // P1301: its own checks, one row at a time (fixIn)
      if (SKIP.test(k)) { left.add(k); continue }
      if (leaks(text(v))) return no('Refused, nothing was kept: a cell looks like a Social Security, card or bank number.', 422)
      heads.add(k); o[k] = v
    }
    rows0.push(o)
  }
  const missing = raw.length ? NEEDS[type](heads).filter(Boolean) : []
  if (missing.length) return no(`Missing ${missing.join(' and ')}. Nothing was kept. Use Eterna’s own column names.`)
  const rows = [], odd = {}; let bad = 0
  for (const r of rows0) {
    const cell = first(r, NAME), name = nameOf(cell)
    if (!name) { bad++; continue }
    const { odd: o, ...x } = READ[type](r, day, name)
    for (const k of o) odd[k] = (odd[k] || 0) + 1
    const email = first(r, ['email', 'emailaddress']).toLowerCase(), phone = digits(first(r, ['phone', 'phonenumber', 'cell'])).slice(-10)
    rows.push({ name, npn: npnOf(first(r, ['npn', 'agentnpn'])) || npnOf((/\d{4,}/.exec(cell) || [''])[0]), email: /^[^\s@<>"]{1,80}@[^\s@<>"]{1,80}\.[a-z]{2,20}$/.test(email) ? email : null, phone: phone.length === 10 ? phone : null, ...x, ...(r[TIER] ? { tier: r[TIER] } : {}), ...(r.you === true ? { you: true } : {}) })
  }
  const notes = []
  if (bad) notes.push(`${bad} ${bad === 1 ? 'row' : 'rows'} skipped: no name we could read`)
  for (const [k, n] of Object.entries(odd)) notes.push(`${k}: ${n} with a word we don’t know, left as it was`)
  const shut = rows.filter(r => r.noFix).length
  if (shut) notes.push(`${shut === 1 ? 'One note' : `${shut} notes`} about what to fix left out: a phone number, an email, an address or a long number was in it`)
  if (left.size) notes.push('Pay, client and policy columns were left out')
  const total = Number.isInteger(b.total) && b.total >= 0 && b.total <= 5000 ? b.total : null
  return { type, run, day, rows, got: raw.length, total, notes }
}

// ── Who a row is about, and who is new: doorPeople1289.js ─────────────────────────────────────────────────────────────────

// ── P1283: Eterna lists some people twice. Put together before anything else looks at them, so the last row never wins by luck. ──
// The one written order of Eterna's steps is ONBOARD_WORDS; Invalid only counts when there's nothing else.
export const stepNo = o => (!o?.status ? -2 : o.status === 'Invalid' ? -1 : ONBOARD_WORDS.indexOf(o.status))
const CAR_ORDER = ['N/A', 'Discarded', 'Not Started', 'Sent to Producer', 'Sent to Carrier', 'Partial', 'Rejected', 'Completed']
const later = (a, b) => String(a || '').localeCompare(String(b || ''))
const newest = r => (r.cars || []).reduce((t, c) => (later(c.at, t) > 0 ? c.at : t), '')
const top = (l, cmp) => l.reduce((a, b) => (cmp(b, a) > 0 ? b : a))
function together(type, list) {
  if (list.length === 1) return list[0]
  const win = type === 'onboarding' ? top(list, (a, b) => stepNo(a.onb) - stepNo(b.onb) || later(a.onb?.at, b.onb?.at))
    : type === 'calls' ? top(list, (a, b) => (a.calls?.calls ?? -1) - (b.calls?.calls ?? -1) || (a.calls?.subs ?? -1) - (b.calls?.subs ?? -1)) : top(list, (a, b) => later(newest(a), newest(b)))
  const out = { ...win }, order = [win, ...list.filter(r => r !== win)], fill = k => { for (const r of order) if (out[k] == null && r[k] != null) out[k] = r[k] }
  for (const k of ['npn', 'email', 'phone', 'upline']) fill(k)
  if (win.onb?.status === FIX && !win.noFix) fill('fix')
  if (type === 'contracting') {
    fill('states'); fill('program'); fill('outside'); const by = new Map()
    for (const c of order.flatMap(r => r.cars || [])) { const o = by.get(c.name); if (!o || (later(c.at, o.at) || CAR_ORDER.indexOf(c.status) - CAR_ORDER.indexOf(o.status)) > 0) by.set(c.name, c) }
    out.cars = [...by.values()]
    const tiers = [...new Set(order.map(r => r.tier).filter(Boolean))]; delete out.tier   // P1284: two different ones say nothing
    if (tiers.length > 1 || order.some(r => r.clash)) out.clash = true; else if (tiers.length) out.tier = tiers[0]
    if (order.some(r => r.you)) out.you = true
  }
  out.also = [...new Set(order.flatMap(r => [r.name, ...(r.also || [])]))].filter(n => n !== win.name)
  return out
}
// Same license number = the same person. No number: the same name, unless that name has two numbers here or the emails differ. Those stay apart and are asked about.
export function tidyRows(type, rows) {
  const groups = [], has = (g, r) => g.some(x => keyOf(x.name) === keyOf(r.name)), clash = (g, r) => r.email && g.some(x => x.email) && !g.some(x => x.email === r.email)
  for (const r of rows.filter(r => r.npn)) { const g = groups.find(x => x[0].npn === r.npn); if (g) g.push(r); else groups.push([r]) }
  for (const r of rows.filter(r => !r.npn)) { const near = groups.filter(g => has(g, r)); if (near.length === 1 && !clash(near[0], r)) near[0].push(r); else groups.push([r]) }
  return groups.sort((a, b) => rows.indexOf(a[0]) - rows.indexOf(b[0])).map(g => together(type, g))
}
// A name that's short for the other: the same last name, and one first name begins the other ("Roos" and "Roosens"). Only ever a question.
export function shortFor(a, b) {
  const x = nameKey(a).split(' '), y = nameKey(b).split(' '); if (x.length < 2 || y.length < 2 || x[x.length - 1] !== y[y.length - 1]) return false
  const [s, l] = x[0].length <= y[0].length ? [x[0], y[0]] : [y[0], x[0]]
  return s.length >= 2 && l.startsWith(s)
}

const isLead = c => c?.src === 'leader'
// What one row would change, in words, against how the person is now. moved / seen: statuses, for the odd-run check.
export function changesOf(type, row, p, day) {
  const words = []; let moved = 0, seen = 0
  if (row.npn && !p.npn) words.push('License number added')
  if (row.email && !p.email) words.push('Email added')
  if (type === 'contracting') {
    const old = Object.fromEntries((p.carriers || []).map(c => [c.name, c]))
    if (row.program && row.program !== p.program) words.push(`Program: ${row.program}`)
    if (row.states && row.states.join() !== [...(p.states || [])].sort().join()) words.push(`${row.states.length} ${row.states.length === 1 ? 'state' : 'states'}`)
    if (row.outside != null && row.outside !== (p.more?.outside ?? null)) words.push(row.outside ? `${row.outside} outside ${row.outside === 1 ? 'carrier' : 'carriers'}` : 'No outside carriers')
    for (const c of row.cars) {
      const o = old[c.name]
      if (o && !isLead(o)) { seen++; if (o.status !== c.status) moved++ }
      if (c.status === 'N/A') { if (o && !isLead(o)) words.push(`${c.name}: no longer needed`); continue }
      if (o?.status === c.status) { if (c.at && c.at !== o.at) words.push(`${c.name}: ${c.status}, new date`); continue }
      if (isLead(o)) {
        if (c.at && c.at > o.on) words.push(`${c.name}: ${c.status} (a leader said ${o.status} before that)`)
        else if (!(day < o.on || o.file_no === c.status || o.file?.status === c.status)) words.push(`${c.name}: Eterna says ${c.status}, a leader said ${o.status}. We’ll ask`)
      } else words.push(`${c.name}: ${c.status}${o ? ` (was ${o.status})` : ''}`)
    }
  } else if (type === 'onboarding' && row.onb) {
    if (p.eterna?.status) { seen++; if (p.eterna.status !== row.onb.status) moved++ }
    if (p.eterna?.status !== row.onb.status) words.push(`Onboarding: ${row.onb.status}${p.eterna?.status ? ` (was ${p.eterna.status})` : ''}`)
    else if (row.onb.at && !p.eterna.at) words.push('Onboarding: since when')   // P1289: somebody who came in before the date did
    // P1301: never the note itself here, only that there is one
    if (row.fix ? row.fix !== (p.eterna?.status === FIX ? p.eterna.fix : null) : row.noFix && p.eterna?.status === FIX && p.eterna.fix) words.push('What Eterna wants fixed')
    if (row.upline && nameKey(row.upline) !== nameKey(p.more?.upline || '')) words.push(`Invited by ${row.upline}`)
  } else if (type === 'calls' && row.calls) {
    const c = row.calls
    words.push([c.calls != null && `${c.calls} calls this month`, c.close != null && `closes ${c.close}%`, c.ap_call != null && `$${Math.round(c.ap_call)} AP a call`, c.hours != null && `${c.hours} hours a week`, c.d30 != null && `${c.d30}% at 30 days`, c.m3 != null && `${c.m3}% at 3 months`, c.rcb != null && `${c.rcb}% charged back`].filter(Boolean).join(', ') || 'Numbers')
  }
  return { words, moved, seen }
}

// What a row keeps in a run: how we knew them, and what's for Pay alone, stay out of it.
const keepOf = row => { const k = { ...row }; for (const x of ['phone', 'also', 'tier', 'clash', 'you']) delete k[x]; return k }
// The whole run: items to save (new = somebody who comes in with it), names to ask about, people who stay out (others), and why it should wait (odd), if it should.
// ctx: { people, answers, team: accounts on the team without a row, last: [person ids the last run of this kind was about], id: makes one, for the tests }
// tags: what this run proved about each person. full: the whole page came, so somebody who isn't on it is gone. joins: two rows that turned out to be one person.
export function planDrop(drop, ctx) {
  const people = ctx.people || [], type = drop.type
  // P1284: the owner is nobody's teammate: their row is in no list, question or count here. What a page says for Pay is kept apart (page), and never goes into the run
  const tidy = tidyRows(type, drop.rows), all = tidy.length, boss = bossIn(ctx)
  let rows = tidy.filter(row => !boss || !isOwner(boss, row))
  let who = whoAll(rows, ctx)
  const page = [...tidy.filter(row => !rows.includes(row)).map(row => ({ row, id: null })), ...rows.map((row, i) => ({ row, id: who[i].id || null }))]
  // the same person under two spellings, each surely them: put together too
  const sure = {}, n0 = rows.length
  who.forEach((m, i) => { if (m.id) (sure[m.id] = sure[m.id] || []).push(i) })
  for (const l of Object.values(sure).filter(x => x.length > 1)) { rows[l[0]] = together(type, l.map(i => rows[i])); for (const i of l.slice(1)) rows[i] = who[i] = null }
  rows = rows.filter(Boolean); who = who.filter(Boolean)
  const twice = drop.rows.length - all + (n0 - rows.length), full = drop.total != null && drop.got > 0 && drop.got >= drop.total
  const items = [], asks = [], others = [], found = [], tags = {}, levels = []; let same = 0, moved = 0, seen = 0, fresh = 0
  const level = (row, id) => { if (ctx.pay && type === 'contracting') levels.push(payLevelOf(drop, row, id, ctx)) }   // P1286: for Pay, and like the rest of it never in the run
  rows.forEach((row, i) => {
    const m = who[i], keep = keepOf(row), k = { key: keyOf(row.name), name: row.name, npn: row.npn }
    if (m.ask) { asks.push({ ...k, options: m.ask, who: m.who || [], row: keep, ...(m.again ? { again: true } : {}) }); return }
    // P1289: everybody on Contracting comes in, and everybody Eterna is onboarding. Never an Invalid one, and never from the calls alone.
    if (!m.id && (m.no || !(type === 'contracting' || (type === 'onboarding' && row.onb?.status !== 'Invalid')))) { others.push({ ...k, status: row.onb?.status || null }); return }
    if (!m.id) {
      const n = freshOf(row, ctx, m); fresh++; found.push(n.id); tags[n.id] = tagOf(row); level(row, n.id)
      items.push({ p: n.id, new: n, name: row.name, words: ['New from Eterna', ...changesOf(type, { ...row, npn: null, email: null }, { carriers: [] }, drop.day).words].slice(0, 14), row: keep }); return
    }
    const p = people.find(x => x.id === m.id)
    // Only Policies or the calls had them so far, by name alone. Contracting has everybody with their license number, so it goes first: this waits until it came in whole since.
    const last = p.seen?.policies || p.seen?.calls
    if (type === 'onboarding' && m.by === 'eterna' && row.npn && !p.npn && last && !p.seen.contracting && !p.seen.onboarding && !(ctx.whole?.contracting > last)) { others.push({ ...k, status: row.onb?.status || null }); return }
    found.push(p.id); tags[p.id] = tagOf(row, p)
    // Somebody a leader took off the team stays off. Only their license number is kept, so two people with one name aren't mixed up.
    if (p.out === 'left') { if (row.npn && !p.npn) items.push({ p: p.id, name: p.name, words: ['License number added'], row: { name: row.name, npn: row.npn } }); else same++; return }
    level(row, p.id)
    const c = changesOf(type, row, p, drop.day)
    moved += c.moved; seen += c.seen
    if (c.words.length) items.push({ p: p.id, name: p.name, words: c.words.slice(0, 14), row: keep }); else same++
  })
  const last = ctx.last || [], gone = last.filter(id => !found.includes(id) && !asks.some(a => a.options.includes(id))).length
  const odd = !drop.got ? 'It sent no rows.'
    : drop.total != null && drop.got < drop.total ? `Eterna shows ${drop.total} people and only ${drop.got} came in.`
      : last.length >= 2 && gone * 2 >= last.length ? `${gone} of the ${last.length} people from last time are missing.`
        : moved >= 4 && moved * 3 > seen ? `${moved} of ${seen} statuses changed at once.` : tooMany(fresh, type, ctx)
  return { items, asks, others, found: [...new Set(found)], same, odd, twice, fresh, tags, full, ...(type === 'contracting' && full ? { joins: joinsOf(rows, who, ctx) } : {}), ...(ctx.pay ? { pay: { who: whoIn(drop, page, ctx), gone: ownerNames(page, ctx), ...(levels.length ? { levels } : {}) } } : {}) }
}

// ── Ideas and problems Grok noticed. They go on the same list as Athena's, marked "from Grok", for Raven to read. ───────
export function readIdeas(b) {
  if (!Array.isArray(b?.rows) || !b.rows.length || b.rows.length > 10) return no('Send 1 to 10 ideas in rows.')
  const out = []
  for (const r of b.rows) {
    const g = (k, n) => text(r?.[k]).slice(0, n)
    const x = { title: g('title', 120), saw: g('saw', 600), where: g('where', 200), why: g('why', 300), fix: g('fix', 600) }
    if (x.title.length < 4 || x.saw.length < 4) return no('Each idea needs title and saw (what you saw). where, why and fix help.')
    const all = Object.values(x).join(' ')
    if (leaks(all) || MAIL.test(all) || PHONE.test(all)) return no('Refused, nothing was kept: no phone numbers, emails or private numbers in an idea.', 422)
    out.push(x)
  }
  return { ideas: out }
}

// ── Words on the screens ───────────────────────────────────────────────────────────────────────────────────────────
export function whenWord(at, now = new Date()) {
  const d = new Date(at), day = x => x.toLocaleDateString('en-CA'), t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const n = Math.round((Date.parse(day(now)) - Date.parse(day(d))) / 86400000)
  return n === 0 ? `today ${t}` : n === 1 ? `yesterday ${t}` : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${t}`
}
export const isStale = (at, now = Date.now()) => now - Date.parse(at) > 26 * 3600000
