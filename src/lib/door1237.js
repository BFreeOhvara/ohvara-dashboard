// P1237 — Eterna updates itself. A Grok Bot reads the Eterna portal and drops the rows at one door (the eterna-door function).
// This file is everything the door decides, pure: what it reads, what it refuses, who a row is about, what would change, and
// when a run is odd enough to hold. supabase/functions/eterna-door/door.js is packed from it (npm run sync:athena).
// Everything that arrives is data. Nothing in it is ever run, followed or shown as anything but text.
import { CARRIERS } from './tracker1223.js'
import { cleanName, matchRow, readCells, statesIn } from './trackerImport1223.js'
import { isoDate } from './bookImport.js'
import { readPolicies } from './doorPolicies1240.js'
export { planPolicies } from './doorPolicies1240.js'
export { compareAsk, readDocs, readParts } from './handbookDoor1229.js'

export const KINDS = { contracting: 'Contracting', onboarding: 'Onboarding', calls: 'Calls', policies: 'Policies' }
export const MAX_BYTES = 400000, MAX_ROWS = 500, OKS = 3
export const CARRIER_WORDS = ['Not Started', 'Sent to Producer', 'Sent to Carrier', 'Partial', 'Completed', 'Rejected', 'Discarded', 'N/A']
export const ONBOARD_WORDS = ['Deferred Agents', 'Pending Agent Action', 'Awaiting Common Questions', 'Awaiting Appointments', 'Awaiting Carrier Questions', 'Awaiting Financial Info', 'DocuSign Generating',
  'DocuSign Sent to Agent', 'DocuSign Failed', 'DocuSign Signed', 'Apps Submitted to Carriers', 'Pending Admin Review', 'Agent Creation Failed', 'Needs Agent Correction', 'Approved', 'Onboarding Complete', 'Invalid']

const key = h => String(h ?? '').toLowerCase().replace(/[^a-z0-9%]/g, '')
const digits = v => String(v ?? '').replace(/\D/g, '')
export const nameKey = v => cleanName(v).toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()
const text = v => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '')

// ── Refused outright: the whole drop, nothing kept. Named by its heading, never its value. ─────────────────────────
export const NEVER = /^ssn|ssn$|socialsec|routing|bankacc|bankname|accountnumber|cardnumber|dateofbirth|^dob$|birthdate|password|passcode|onetimecode|taxid/
// ── Left out: the column is never read. Pay, clients and policies aren't ours to keep. ──────────────────────────────
const SKIP = /commission|^comp$|complevel|^tier|balance|debt|reserve|client|policy|writingnumber|notes?$|editrequest|^rcb(?!%$|percent$|pct$)/
const SSN = /(^|[^\d-])\d{3}[- ]\d{2}[- ]\d{4}(?![\d-])/
const LONG = /(?:\d[ -]?){13,}/   // a card or bank number
export const leaks = v => SSN.test(v) || LONG.test(v)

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
    const program = first(r, ['programtype', 'program'])
    return { cars, states: states.length ? states : null, program: /^[\p{L}\d &'.+-]{2,40}$/u.test(program) ? program : null, odd }
  },
  onboarding(r, day) {
    const cell = first(r, ['status']), status = wordIn(cell, ONBOARD_WORDS)
    let at = dayOf(r.lastupdated, day)
    const n = number(r.daysinstatus, 0, 2000)
    if (n != null) at = new Date(Date.parse(`${day}T12:00:00Z`) - Math.floor(n) * 86400000).toISOString().slice(0, 10)   // the day this status began, not the last edit
    return { onb: status ? { status, at } : null, odd: cell && !status ? ['Status'] : [] }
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
    const { odd: o, ...x } = READ[type](r, day)
    for (const k of o) odd[k] = (odd[k] || 0) + 1
    const email = first(r, ['email', 'emailaddress']).toLowerCase(), phone = digits(first(r, ['phone', 'phonenumber', 'cell'])).slice(-10)
    rows.push({ name, npn: npnOf(first(r, ['npn', 'agentnpn'])) || npnOf((/\d{4,}/.exec(cell) || [''])[0]), email: /^[^\s@<>"]{1,80}@[^\s@<>"]{1,80}\.[a-z]{2,20}$/.test(email) ? email : null, phone: phone.length === 10 ? phone : null, ...x })
  }
  const notes = []
  if (bad) notes.push(`${bad} ${bad === 1 ? 'row' : 'rows'} skipped: no name we could read`)
  for (const [k, n] of Object.entries(odd)) notes.push(`${k}: ${n} with a word we don’t know, left as it was`)
  if (left.size) notes.push('Pay, client and policy columns were left out')
  const total = Number.isInteger(b.total) && b.total >= 0 && b.total <= 5000 ? b.total : null
  return { type, run, day, rows, got: raw.length, total, notes }
}

// ── Who a row is about: license number, phone, email, then name (the same name rules as the file upload). ────────────
// answers: what a leader said about a name before, { key, npn, person_id | null }. null = nobody of ours.
export function whoIs(row, people, answers = []) {
  for (const [k, same] of [['npn', p => p.npn === row.npn], ['phone', p => digits(p.phone).slice(-10) === row.phone], ['email', p => String(p.email || '').toLowerCase() === row.email]]) {
    if (!row[k]) continue
    const hit = people.filter(same)
    if (hit.length === 1) return { id: hit[0].id, by: k }
    if (hit.length > 1) return { ask: hit.map(p => p.id) }
  }
  const told = answers.filter(a => a.key === nameKey(row.name) && (a.npn || null) === (row.npn || null))[0]
  if (told) return told.person_id && people.some(p => p.id === told.person_id) ? { id: told.person_id, by: 'told' } : { id: null }
  const m = matchRow({ name: row.name, npn: row.npn }, people)
  // the same name is also somebody a leader said isn't ours, and this row has no license number to tell them apart
  if (m.id && !row.npn && answers.some(a => a.key === nameKey(row.name) && !a.person_id)) return { ask: [m.id] }
  return m.id ? { ...m, by: 'name' } : m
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
  } else if (type === 'calls' && row.calls) {
    const c = row.calls
    words.push([c.calls != null && `${c.calls} calls this month`, c.close != null && `closes ${c.close}%`, c.ap_call != null && `$${Math.round(c.ap_call)} AP a call`, c.hours != null && `${c.hours} hours a week`, c.d30 != null && `${c.d30}% at 30 days`, c.m3 != null && `${c.m3}% at 3 months`, c.rcb != null && `${c.rcb}% charged back`].filter(Boolean).join(', ') || 'Numbers')
  }
  return { words, moved, seen }
}

// The whole run: items to save, names to ask about, people who aren't ours, and why it should wait (odd), if it should.
// ctx: { people, answers, leaders: [names], last: [person ids the last run of this kind was about] }
export function planDrop(drop, ctx) {
  const people = ctx.people || [], lead = new Set((ctx.leaders || []).map(nameKey))
  const who = drop.rows.map(r => whoIs(r, people, ctx.answers))
  const hits = {}
  who.forEach(m => { if (m.id) hits[m.id] = (hits[m.id] || 0) + 1 })
  const items = [], asks = [], others = [], found = []; let same = 0, moved = 0, seen = 0
  drop.rows.forEach((row, i) => {
    const m = who[i]
    const keep = { ...row }; delete keep.phone
    if (m.ask || (m.id && hits[m.id] > 1 && m.by === 'name')) { asks.push({ key: nameKey(row.name), name: row.name, npn: row.npn, options: (m.ask || [m.id]).slice(0, 6), row: keep }); return }
    if (!m.id) { if (!lead.has(nameKey(row.name))) others.push({ key: nameKey(row.name), name: row.name, npn: row.npn, status: row.onb?.status || null }); return }
    const p = people.find(x => x.id === m.id)
    found.push(p.id)
    if (p.out) { same++; return }
    const c = changesOf(drop.type, row, p, drop.day)
    moved += c.moved; seen += c.seen
    if (c.words.length) items.push({ p: p.id, name: p.name, words: c.words.slice(0, 14), row: keep }); else same++
  })
  const last = ctx.last || [], gone = last.filter(id => !found.includes(id) && !asks.some(a => a.options.includes(id))).length
  const odd = !drop.got ? 'It sent no rows.'
    : drop.total != null && drop.got < drop.total ? `Eterna shows ${drop.total} people and only ${drop.got} came in.`
      : last.length >= 2 && gone * 2 >= last.length ? `${gone} of the ${last.length} people from last time are missing.`
        : moved >= 4 && moved * 3 > seen ? `${moved} of ${seen} statuses changed at once.` : null
  return { items, asks, others, found: [...new Set(found)], same, odd }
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
    if (leaks(all) || /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(all) || /(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}/.test(all)) return no('Refused, nothing was kept: no phone numbers, emails or private numbers in an idea.', 422)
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
