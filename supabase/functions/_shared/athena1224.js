// P1224 — Athena (the Team AI): what she asks, when, what each tap changes, and what needs a confirm tap.
// Pure: no React, no network, no AI. Shared by the chat (src/template/Athena1224.jsx), the sample portal, the tests and
// the server (supabase/functions/_shared/athena1224.js is a copy; a test fails if they differ).
// Nothing here is Saint Imperial's own: steps and rules come from the team's Tracker settings, timings from DEFAULT_CFG.
import { CHECKLIST, STEPS, STEP_KEYS, stepWord, stepIndex, daysSince, toDate, shortDate, dayDate, withRules, waitingCarriers, carrierState, DEFAULT_RULES, carriersMet, carrierNeeds, examDay, failedExam, isItemDone, applyChange, statusOf, closeRateLow, setZone, beforeCarriers } from './tracker1223.js'
import { needsOf } from './path1234.js'
import { fixOf, howKnown } from './packet1301.js'
import { readyOf } from './ready1301.js'

export const DEFAULT_CFG = {
  name: 'Athena',
  max: 5,                       // questions in one check-in; the rest roll over
  bulk_over: 5,                 // more people than this in one message = a confirm tap
  start_day: 1, week_day: 7, warn_day: 10,   // days since they joined (the cutoff itself is the Tracker's exam_off)
  exam_after_hours: 3,          // ask "Did they pass?" this long after the exam time
  exam_no_time_hour: 17,        // no time on file: ask at 5 PM
  npn_every: 3, blocker_every: 7, carrier_every: 4, stale: 7, again: 1,
  training_days: [1, 2, 3, 4, 5], training_hour: 15,  // live training days (0 = Sunday) and the hour today's is over
  orientation_from: 4,          // from Thursday: registered by Monday 9 AM ET?
  wrap_day: 0, wrap_hour: 18,   // Sunday 6 PM
  clear_names: true,            // two people who could be mixed up are named in full (athenaWho1224.js named())
}
export const withCfg = c => ({ ...DEFAULT_CFG, ...(c || {}) })
export const DEFAULT_PREFS = { hour: 9, quiet_from: 21, quiet_to: 8, days: [1, 2, 3, 4, 5, 6], on: true, voice: false }
export const withPrefs = p => ({ ...DEFAULT_PREFS, ...(p || {}) })

export const firstOf = n => String(n || '').trim().split(/\s+/)[0] || 'They'
// What she calls somebody in full: their name, plus what tells them apart when the name alone can't (named() sets call).
export const fullOf = p => p.call || p.name
const poss = n => `${n}${/s$/i.test(n) ? '’' : '’s'}`
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
export const clock = v => { const m = /T(\d{2}):(\d{2})/.exec(String(v || '')); if (!m) return ''; const h = +m[1]; return `${h % 12 || 12}${m[2] === '00' ? '' : `:${m[2]}`} ${h < 12 ? 'AM' : 'PM'}` }
export const whenWord = v => `${dayDate(String(v).slice(0, 10))}${clock(v) ? `, ${clock(v)}` : ''}`

// The wall clock where the leader is: { day: 'YYYY-MM-DD', hour, min, dow }.
export function localParts(now = new Date(), tz = undefined) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(now).map(x => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, min: +p.minute, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) }
}
// The server's clock is UTC, a day ahead every evening: count days where the leader is. fn must not wait for anything.
export const inZone = (tz, fn) => { setZone(tz || null); try { return fn() } finally { setZone(null) } }
export const addDays = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const gap = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)

// ── What changed, in words ─────────────────────────────────────────────────────────────────────────────────────────
const DATE_WORDS = { course_start: 'Course started', exam_at: 'Exam', retake_at: 'Retake', fingerprints_at: 'Fingerprints', license_at: 'License bought', npn_applied_at: 'NPN applied', npn_at: 'NPN in', eterna_at: 'Onboarded in Eterna', orientation_at: 'Orientation', signoff_at: 'Signed off', live_at: 'First day' }
const RESULT = { passed: 'Passed the exam', failed: 'Failed the exam', no_show: 'Missed the exam' }
const itemWord = k => (CHECKLIST.find(i => i.key === k)?.label || (k === 'program' ? 'Confirm program' : k)).split(':')[0]
// before/after = the person as the Tracker holds them. Reads the difference, so what she repeats back is what is saved.
export function diffWords(before, after, leaders = []) {
  const b = before || {}; const a = after || {}; const out = []
  const bd = b.dates || {}; const ad = a.dates || {}
  if (ad.exam_result && (ad.exam_result !== bd.exam_result || ad.exam_result_at !== bd.exam_result_at)) out.push(RESULT[ad.exam_result])
  if (a.step !== b.step && !(a.step === 'passed' && ad.exam_result === 'passed' && ad.exam_result !== bd.exam_result)) out.push(`${stepWord(b.step)} → ${stepWord(a.step)}`)
  const dated = new Set()
  for (const [k, w] of Object.entries(DATE_WORDS)) {
    if (ad[k] === bd[k]) continue
    if (k === 'live_at' && a.step === 'selling' && b.step !== 'selling') continue
    dated.add(k)
    out.push(ad[k] ? `${w} ${whenWord(ad[k])}` : `${w}: cleared`)
  }
  const keys = new Set([...Object.keys(b.done || {}), ...Object.keys(a.done || {})])
  for (const k of keys) {
    const was = !!b.done?.[k]; const is = !!a.done?.[k]
    if (was === is || (k === 'exam_passed' && is) || dated.has(CHECKLIST.find(i => i.key === k)?.date) || (k === 'exam_booked' && ad.exam_result !== bd.exam_result)) continue
    out.push(is ? `${itemWord(k)}: done` : `${itemWord(k)}: not done`)
  }
  if (a.course_pct !== b.course_pct && a.course_pct != null) out.push(`Course ${a.course_pct}%`)
  if ((a.blocker?.note || null) !== (b.blocker?.note || null)) out.push(a.blocker ? `Blocker: ${a.blocker.note}` : 'Blocker cleared')
  if ((a.handler || null) !== (b.handler || null)) out.push(a.handler ? `${leaders.find(l => l.id === a.handler)?.name || a.handler_name || 'A leader'} is handling them` : 'Nobody handling them')
  if ((a.check_at || null) !== (b.check_at || null)) out.push(a.check_at ? `Check on them ${dayDate(a.check_at)}` : 'No check date')
  if ((a.out || null) !== (b.out || null)) out.push(a.out ? 'Removed from the Agents list' : 'Back on the Agents list')
  for (const c of a.carriers || []) { const was = (b.carriers || []).find(x => x.name === c.name); if (was?.status !== c.status) out.push(`${c.name}: ${c.status}`); else if (c.on && was.on !== c.on) out.push(`${c.name}: still ${carrierState(c, DEFAULT_RULES) === 'waiting' ? 'waiting' : c.status.toLowerCase()}`) }
  const bt = b.training || []; for (const d of a.training || []) if (!bt.includes(d)) out.push(`At training ${shortDate(d)}`)
  for (const d of bt) if (!(a.training || []).includes(d)) out.push(`Not at training ${shortDate(d)}`)
  return out
}

// One change on top of the Tracker's own: a carrier. What a leader says is the main source; each fact keeps who said it and
// when (src, by, on), or the Eterna file's date. Saying the same again keeps the day it was sent. `file` = a newer Eterna
// file that disagrees (she asks); `file_no` = what the file said when a leader overruled it. team_ai_apply does the same.
export const CARRIER_STATUS = ['Completed', 'Partial', 'Sent to Carrier', 'Sent to Producer', 'Rejected', 'Not Started']
export function applyOne(p, c, by, at = new Date().toISOString()) {
  if (!c.carrier) return applyChange(p, c, by, at)
  const { name, status } = c.carrier
  const day = at.slice(0, 10); const { file, file_no, ...old } = (p.carriers || []).find(x => x.name === name) || {}
  const same = old.status === status; const no = file?.status || file_no
  const fact = { ...(same ? old : { name, status, at: day }), src: 'leader', by, on: day, ...(no && no !== status ? { file_no: no } : {}) }
  return { ...applyChange(p, { note: `${name}: ${same ? 'still ' : ''}${status}` }, by, at), carriers: [...(p.carriers || []).filter(x => x.name !== name), fact] }
}
export const applyAll = (p, changes, by, at) => changes.reduce((x, c) => applyOne(x, c, by, at), p)
// Taking someone off is never done on her word alone.
export const needsConfirm = changes => changes.some(c => c.out === 'left')

// ── Who is meant ───────────────────────────────────────────────────────────────────────────────────────────────────
export const bare = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s\b/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
// Letters to fix to turn one word into the other (two swapped letters = one).
export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}
// → every person the words could mean, best kind of match only (exact name, then a name word, then a typo).
export function whoIs(said, people = []) {
  const q = bare(said)
  if (!q) return []
  const names = p => [p.name, ...(p.aliases || [])].map(bare).filter(Boolean)
  const exact = people.filter(p => names(p).includes(q))
  if (exact.length) return exact
  const words = q.split(' ')
  const near = (w, t, fuzzy) => w === t || (w.length === 1 && t[0] === w) || (fuzzy && Math.min(w.length, t.length) >= 4 && editDistance(w, t) <= (Math.max(w.length, t.length) >= 8 ? 2 : 1))
  for (const fuzzy of [false, true]) {
    const hit = people.filter(p => names(p).some(n => { const t = n.split(' '); return words.every(w => t.some(x => near(w, x, fuzzy))) }))
    if (hit.length) return hit
  }
  return []
}

// ── What she asks ──────────────────────────────────────────────────────────────────────────────────────────────────
// A question: { key, person_id, topic, text, urgent (0 first), today?, multi?, answers }. An answer: { id, label, changes?,
//   date? (a day to pick: its key), time?, words? (a line to type), again? (days until she asks again), draft?, tone?,
//   unsure? (that leader doesn't know: it stays open for the others) }. With rows (one per carrier), each row takes one of
//   `choices`: { id, label, status } (no status = the row's own: still waiting).
// key changes when the thing itself changes, so an answered question never comes back for the same date.
const again = (label, n, id = 'not_yet') => ({ id, label, again: n })
const unsure = (label, n) => ({ ...again(label, n), unsure: true })
const remove = { id: 'remove', label: 'Remove', changes: [{ out: 'left' }], tone: 'rose' }
const doneDate = (id, label, key, x = {}) => ({ id, label, date: key, ahead: true, ...x })

const CHOICE = { done: { id: 'done', label: 'Done', status: 'Completed' }, partial: { id: 'partial', label: 'Partial', status: 'Partial' }, no: { id: 'no', label: 'Rejected', status: 'Rejected' } }
// what was answered, in a line: "Mutual of Omaha done, Ethos waiting"
export const saidWords = (ask, said = ask.said) => (ask.rows ? String(said || '').replace(/: (.)/g, (_, x) => ` ${x.toLowerCase()}`) : said)
export const carWord = s => (s === 'Completed' ? 'Done' : s)
// a short name for a set of facts: changes when any of them does
const short = s => { let h = 5381; for (const x of s) h = ((h * 33) ^ x.codePointAt(0)) >>> 0; return h.toString(36) }

export const asksFor = (p, rules, cfg, now = new Date(), tz = undefined) => inZone(tz, () => asksIn(p, rules, cfg, now, tz))
function asksIn(p, rules, cfg, now, tz) {
  if (p.out || p.leader) return [] // P1244: a Team Leader is never asked about
  const r = withRules(rules); const c = withCfg(cfg); const L = localParts(now, tz)
  const d = p.dates || {}; const f = p.call || firstOf(p.name); const out = []
  const add = (urgent, key, topic, text, answers, x = {}) => out.push({ key, person_id: p.id, name: p.name, ...(p.call ? { call: p.call } : {}), topic, text, urgent, answers, ...x })
  const since = v => (v ? gap(String(v).slice(0, 10), L.day) : null)
  const has = k => !!p.done?.[k]
  const booked = (id = 'booked', label = 'Booked') => doneDate(id, label, 'exam_booked', { time: true })
  const blocker = { id: 'blocker', label: 'Real blocker', words: 'What’s in the way?', as: 'blocker' }

  if (p.step === 'studying' && failedExam(p)) {
    if (!d.retake_at) add(3, `retake:${d.exam_result_at}`, 'exam', `When is ${poss(f)} retake?`, [booked('booked', 'Pick the day'), again('Not booked yet', 2)])
  } else if (p.step === 'studying') {
    const n = since(d.course_start); const set = !!examDay(p) // booked while they still study (their own portal lets them): nothing about booking
    if (n == null) add(9, 'nostart', 'course', `When did ${f} start the course?`, [doneDate('started', 'Pick the day', 'course_start', { ahead: false }), again('Not started', 2)])
    else if (!set && n >= r.exam_off) {
      if (p.blocker?.note) {
        const age = since(String(p.blocker.at || d.course_start).slice(0, 10))
        if (age >= c.blocker_every) add(4, `blocker:${Math.floor(age / c.blocker_every)}:${String(p.blocker.at).slice(0, 10)}`, 'exam', `Is this still holding ${f} up: ${p.blocker.note}?`, [again('Still is', c.blocker_every, 'still'), booked(), { id: 'clear', label: 'All clear', changes: [{ blocker: null }] }, remove])
      } else add(1, `cutoff:${d.course_start}`, 'exam', `${f} is past the cutoff, day ${n} with no exam. Remove, or a real blocker?`, [booked(), blocker, remove, again('Give them a day', 1)])
    } else if (!set && n >= c.warn_day) add(4, `warn:${d.course_start}`, 'exam', `${r.exam_off - n} ${r.exam_off - n === 1 ? 'day' : 'days'} left before ${poss(f)} cutoff. Is the exam booked?`, [booked(), again('Not yet', 2), blocker])
    else if (!set && n >= c.week_day) add(7, `week:${d.course_start}`, 'course', `How far along is ${f}, and is the exam booked?`, [booked('booked', 'Exam booked'), ...[25, 50, 75, 100].map(x => ({ id: `pct${x}`, label: `${x}%`, changes: [{ course_pct: x }] }))])
    else if (n >= c.start_day && !has('course_start') && p.course_pct == null) add(8, `start:${d.course_start}`, 'course', `Did ${f} start the course?`, [{ id: 'yes', label: 'Yes', changes: [{ done: 'course_start', date: d.course_start }] }, again('Not yet', 1)])
  }
  const examAt = examDay(p)
  if (p.step === 'exam' && !d.exam_at) add(3, 'noexamdate', 'exam', `What day is ${poss(f)} exam?`, [booked('booked', 'Pick the day'), unsure('Not sure yet', 2)])
  if (examAt) {
    const n = since(examAt); const at = clock(examAt); const h = at ? +examAt.slice(11, 13) + +examAt.slice(14, 16) / 60 + c.exam_after_hours : c.exam_no_time_hour
    if (n === -1) add(2, `luck:${examAt}`, 'exam', `${f} tests tomorrow${at ? ` at ${at}` : ''}. Want a good-luck text to send?`, [{ id: 'draft', label: 'Write it', draft: 'luck' }, { id: 'no', label: 'No need' }])
    else if (n > 0 || (n === 0 && L.hour + L.min / 60 >= h)) add(0, `result:${examAt}`, 'exam', n > 0 ? `${f} tested ${n === 1 ? 'yesterday' : dayDate(examAt.slice(0, 10))}. Did they pass?` : `Did ${f} pass?`, [
      { id: 'passed', label: 'Passed', changes: [{ result: 'passed' }], tone: 'green' }, { id: 'failed', label: 'Failed', changes: [{ result: 'failed' }], then: 'retake' },
      { id: 'no_show', label: 'Didn’t show', changes: [{ result: 'no_show' }], then: 'retake' }, booked('moved', 'Moved')], { today: true })
  }
  if (['passed', 'npn'].includes(p.step)) {
    const left = [['fingerprints_booked', 'Fingerprints booked', true], ['license', 'License bought'], ['npn_applied', 'NPN applied']]
      .filter(([k]) => !has(k) && !d[CHECKLIST.find(i => i.key === k).date] && !(k === 'fingerprints_booked' && (d.fingerprints_done || has('fingerprints_done'))) && !(k === 'npn_applied' && p.npn))
    if (left.length) add(3, `after:${left.map(([k]) => k).join('+')}`, 'license', `${f} passed. Which of these are done?`, [...left.map(([k, label, dated]) => (dated ? doneDate(k, label, k) : { id: k, label, changes: [{ done: k }] })), again('None yet', 1)], { multi: true })
    if (d.fingerprints_at && since(d.fingerprints_at) >= 1 && !d.fingerprints_done && !has('fingerprints_done')) add(3, `prints:${d.fingerprints_at}`, 'license', `Did ${f} get the fingerprints done?`, [{ id: 'yes', label: 'Done', changes: [{ done: 'fingerprints_done' }], tone: 'green' }, again('Not yet', 2), doneDate('moved', 'Moved', 'fingerprints_booked')])
    const inHand = !!p.npn || !!d.npn_at || has('npn_issued'); const prints = !!d.fingerprints_done || has('fingerprints_done')
    if (!inHand && prints && !left.length) { const w = Math.max(0, since(d.npn_applied_at || d.fingerprints_done || String(p.step_at).slice(0, 10)) ?? 0); if (w >= c.npn_every) add(6, `npn:${Math.floor(w / c.npn_every)}`, 'license', `Is ${poss(f)} NPN in yet?`, [{ id: 'yes', label: 'It’s in', changes: [{ done: 'npn_issued' }], tone: 'green' }, again('Not yet', c.npn_every)]) }
    if (inHand && prints) add(3, 'eterna', 'license', `${f} has the NPN and fingerprints. Ready to be onboarded in Eterna. Is that done?`, [{ id: 'yes', label: 'Onboarded', changes: [{ done: 'eterna' }, { step: 'contracting' }], tone: 'green' }, again('Not yet', 1)])
  }
  // One question for all of a person's open carriers: the ones waiting and, in Contracting, the needed ones nobody has said a
  // word about. What a leader told her in the last few days isn't asked again. P1301: and nothing while their start in Eterna is still open.
  const cars = p.carriers || []; const met = carriersMet(p, r); const lately = x => since(x.on || x.at) != null && since(x.on || x.at) < c.carrier_every
  const w = r.carriers_needed_only && met ? [] : waitingCarriers(p, r, now).filter(x => !x.file && !(x.src === 'leader' && lately(x)))
  const blank = p.step === 'contracting' && !met && !beforeCarriers(p, r) ? [...new Set([...r.tier1, ...r.tier2])].filter(x => !cars.some(k => k.name === x)) : []
  const stuck = w.some(x => x.days > r.carrier_watch)
  if (stuck || (blank.length && !cars.some(lately))) {
    const ago = n => (n == null ? '' : n < 1 ? 'today' : n === 1 ? '1 day' : `${n} days`)
    const rows = [...w.map(x => ({ id: x.name, label: x.name, note: ago(x.days), status: x.status })), ...blank.map(x => ({ id: x, label: x, note: cars.length ? 'nothing on file' : '', status: 'Sent to Carrier' }))]
    add(stuck ? (w[0].days > r.carrier_off ? 4 : 6) : 5, cars.length ? `carriers:${short([...w.map(x => [x.name, x.status, x.at, x.on].join('.')), ...blank].join('|'))}` : 'nocarriers', 'carrier',
      !cars.length ? `Where is ${f} with carriers? Nothing is on file yet.` : rows.length === 1 && w.length ? `Any news on ${w[0].name} for ${f}? It’s been ${ago(w[0].days)}.` : `Any news on ${poss(f)} carriers?`,
      rows.length > 1 || !w.length ? [again(cars.length ? 'Nothing new' : 'None sent yet', c.carrier_every, 'none')] : [], { multi: true, rows, choices: [CHOICE.done, CHOICE.partial, { id: 'waiting', label: 'Waiting' }, CHOICE.no] })
  }
  for (const x of (p.carriers || []).filter(x => x.file)) add(2, `file:${x.name}:${x.file.status}:${x.file.on}`, 'carrier', `Eterna’s ${shortDate(x.file.on)} file has ${x.name} as ${carWord(x.file.status)} for ${f}. ${p.leads?.[x.by] || firstOf(x.by)} said ${carWord(x.status)} on ${shortDate(x.on)}. Which is right?`,
    [{ id: 'leader', label: carWord(x.status), changes: [{ carrier: { name: x.name, status: x.status } }] }, { id: 'file', label: carWord(x.file.status), changes: [{ carrier: { name: x.name, status: x.file.status } }] }])
  if (p.step === 'signoff') {
    if (!d.orientation_at && !has('orientation') && isItemDone(p, 'upline') && (L.dow === 0 || L.dow >= c.orientation_from)) add(3, `orient:${addDays(L.day, L.dow === 0 ? 0 : 7 - L.dow)}`, 'training', `Is ${f} registered for orientation? It closes Monday at 9 AM ET.`, [doneDate('yes', 'Registered', 'orientation'), again('Not yet', 1)])
    else if (d.orientation_at && since(d.orientation_at) > 0 && !has('mocks')) add(6, `mocks:${d.orientation_at}`, 'training', `Did ${f} pass all 8 mock calls?`, [{ id: 'yes', label: 'All 8', changes: [{ done: 'mocks' }], tone: 'green' }, again('Not yet', 2)])
  }
  if (p.step === 'selling') {
    const live = since(d.live_at); const last = p.sales?.last ? localParts(new Date(p.sales.last), tz).day : null
    if (!last && live != null && live >= 0 && live <= 2) add(5, `day1:${d.live_at}`, 'selling', live === 0 ? `Today is ${poss(f)} first day. How did it go?` : `How did day 1 go for ${f}?`, [{ id: 'good', label: 'Good', changes: [{ note: 'Day 1: went well' }] }, { id: 'rough', label: 'Rough', words: 'What happened?', as: 'note' }, { id: 'none', label: 'Didn’t start', changes: [{ note: 'Day 1: didn’t start' }], again: 1 }])
    const quiet = since(last || d.live_at)
    if (quiet >= r.deal_watch) add(5, `quiet:${last || d.live_at}:${quiet >= r.deal_off ? 2 : 1}`, 'selling', `${f} hasn’t posted a deal since ${quiet < 7 ? dayDate(last || d.live_at).split(' ')[0] : shortDate(last || d.live_at)}. Everything ok?`, [{ id: 'ok', label: 'All good', changes: [{ confirm: true }] }, { id: 'help', label: 'Needs help', words: 'What do they need?', as: 'note' }, remove])
  }
  // nobody ever confirmed them: counted from the day they came to this step. P1301: or from the day Eterna last moved their start
  const seen = p.confirmed_at || p.step_at; const seenOn = seen ? localParts(new Date(seen), tz).day : null; const moved = seenOn && p.packet?.at > seenOn ? p.packet.at : null; const conf = since(moved || seenOn)
  if (!out.length && conf != null && conf >= c.stale && !(p.sales?.last && since(localParts(new Date(p.sales.last), tz).day) < c.stale)) {
    add(8, `still:${moved || String(seen).slice(0, 10)}`, 'still', `Is ${f} still in? Nobody has said anything in ${conf} days.`, [{ id: 'yes', label: 'Still in', changes: [{ confirm: true }], tone: 'green' }, unsure('Not sure', 2), remove])
  }
  return out
}

// "Who made it today?" — one question for everybody who should be at live training.
export function trainingAsk(people, cfg, now = new Date(), tz = undefined) {
  const c = withCfg(cfg); const L = localParts(now, tz)
  if (!c.training_days.length) return null
  // before today's training is over, the last one before it
  let n = L.hour >= c.training_hour ? 0 : 1
  while (n < 8 && !c.training_days.includes((L.dow - n + 7) % 7)) n++
  const day = addDays(L.day, -n)
  if (n > 3) return null
  const who = people.filter(p => !p.out && !p.leader && ['academy', 'signoff'].includes(p.step) && !(p.training || []).includes(day) && localParts(new Date(p.step_dates?.academy || p.step_at), tz).day <= day)
  return who.length ? { key: `training:${day}`, person_id: null, topic: 'training', text: `Who made it to training ${n === 0 ? 'today' : n === 1 ? 'yesterday' : `on ${dayDate(day).split(' ')[0]}`}?`, urgent: 6, multi: true,
    answers: [...who.map(p => ({ id: p.id, label: fullOf(p), person_id: p.id, changes: [{ train: day }] })), { id: 'nobody', label: 'Nobody' }] } : null
}

// ── One check-in ───────────────────────────────────────────────────────────────────────────────────────────────────
// Every question goes to all of the team's leaders; the first real answer settles it for everyone (Brayden, Dec 21).
export const askId = a => `${a.person_id || 'team'}|${a.key}`
// asked: { askId: { status: 'open'|'answered'|'snoozed'|'unconfirmed', next: 'YYYY-MM-DD'|null } }
export const isDue = (a, asked, day) => { const s = asked?.[askId(a)]; return !s || (s.status === 'snoozed' && (!s.next || s.next <= day)) }
export function checkin(people, team, { asked = {}, now = new Date(), tz, due } = {}) {
  const c = withCfg(team.cfg); const L = localParts(now, tz)
  const here = people.filter(p => !p.out)
  const all = [...here.flatMap(p => asksFor(p, team.rules, c, now, tz)), ...[trainingAsk(here, c, now, tz)].filter(Boolean)]
    .filter(due || (a => isDue(a, asked, L.day))).sort((a, b) => a.urgent - b.urgent || String(a.name).localeCompare(String(b.name)))
  return { asks: all.slice(0, c.max), more: Math.max(0, all.length - c.max) }
}
export const quietNow = (prefs, now = new Date(), tz) => { const p = withPrefs(prefs); const h = localParts(now, tz).hour; return p.quiet_from > p.quiet_to ? h >= p.quiet_from || h < p.quiet_to : h >= p.quiet_from && h < p.quiet_to }
// A question the Tracker has since answered by itself (or a leader changed the thing): it closes, nobody taps it.
export const stillOpen = (ask, p, rules, cfg, now, tz) => !ask.person_id || (!!p && !p.out && asksFor(p, rules, cfg, now, tz).some(a => a.key === ask.key))
export function hello(name, n, now = new Date(), tz) {
  const h = localParts(now, tz).hour
  return `${h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening'}, ${firstOf(name)}. ${n === 1 ? '1 thing' : `${n} things`} today.`
}
// What a tap does. date / text come from the leader. → { changes, again, draft, then, error }
export function answerOf(ask, id, { date, text, is } = {}) {
  const row = ask.rows?.find(x => x.id === id)
  if (row) { const c = ask.choices.find(x => x.id === is); return c ? { changes: [{ carrier: { name: row.id, status: c.status || row.status } }], a: { id, label: `${row.label}: ${c.label}` } } : { error: 'Pick an answer' } }
  const a = ask.answers.find(x => x.id === id)
  if (!a) return { error: 'That answer is gone' }
  if (a.date) {
    const ok = a.time ? /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/ : /^\d{4}-\d{2}-\d{2}$/
    return ok.test(String(date || '')) ? { changes: [{ done: a.date, date }], a } : { error: 'Pick a day' }
  }
  if (a.words) { const t = String(text || '').trim().slice(0, a.as === 'blocker' ? 120 : 1000); return t ? { changes: [a.as === 'blocker' ? { blocker: t } : { note: t }], a } : { error: a.words } }
  return { changes: a.changes || [], again: a.again || null, draft: a.draft || null, then: a.then || null, a }
}
export const luckText = p => `Hey ${firstOf(p.name)}, big day tomorrow${clock(examDay(p)) ? ` at ${clock(examDay(p))}` : ''}. Get some rest, read each question twice, and trust the work you put in. Text me as soon as you’re out!`

// ── Sunday evening ─────────────────────────────────────────────────────────────────────────────────────────────────
// weeks: { this: ap, last: ap } from the team's own deals, or null. Under 10 lines.
export function wrapUp(rows, rules, now = new Date(), tz, weeks = null) {
  const r = withRules(rules); const L = localParts(now, tz); const from = addDays(L.day, -6)
  const inWeek = v => { const x = String(v || '').slice(0, 10); return x >= from && x <= L.day }
  const moved = rows.filter(p => inWeek(p.step_at && localParts(new Date(p.step_at), tz).day) && stepIndex(p.step) > 0)
  const off = rows.filter(p => p.status === 'off'); const watch = rows.filter(p => p.status === 'watch').length
  const exams = rows.map(p => ({ p, at: examDay(p) })).filter(x => x.at && gap(L.day, x.at.slice(0, 10)) > 0 && gap(L.day, x.at.slice(0, 10)) <= 7).sort((a, b) => a.at.localeCompare(b.at))
  const rate = rows.filter(p => p.stats?.close != null && p.stats.calls >= r.close_min_calls); const low = rate.filter(p => closeRateLow(p, r))
  const money = n => `$${Math.round(n).toLocaleString('en-US')}`
  const some = (a, n = 4) => (a.length > n ? `${a.slice(0, n).map(fullOf).join(', ')} and ${a.length - n} more` : list(a.map(fullOf)))
  return [
    moved.length ? `Moved forward: ${moved.length}. ${some(moved)}.` : 'Nobody changed step this week.',
    off.length ? `Off Track: ${off.length}. ${off.slice(0, 3).map(p => `${fullOf(p)} (${p.reason})`).join(', ')}${off.length > 3 ? ` and ${off.length - 3} more` : ''}.` : 'Nobody is Off Track.',
    watch ? `On Watch: ${watch}.` : null,
    exams.length ? `Exams this week: ${exams.slice(0, 5).map(x => `${fullOf(x.p)} ${whenWord(x.at)}`).join('; ')}.` : 'No exams booked this week.',
    rate.length ? `Close rate: ${rate.length - low.length} of ${rate.length} at ${r.close_goal}% or better${low.length ? `. Under: ${some(low, 3)}` : ''}.` : null,
    weeks ? `Sold ${money(weeks.this)} this week, ${money(weeks.last)} last week.` : null,
  ].filter(Boolean)
}

// ── Rules she may propose (a leader confirms) ──────────────────────────────────────────────────────────────────────
export const RULE_WORDS = {
  exam_watch: 'Watch: days with no exam booked', exam_off: 'Off Track: days with no exam booked', carrier_watch: 'Watch: days a carrier is waiting', carrier_off: 'Off Track: days a carrier is waiting',
  deal_watch: 'Watch: days with no deal', deal_off: 'Off Track: days with no deal', same_step: 'Watch: days in the same step', close_goal: 'Close rate goal (%)', close_min_calls: 'Calls before close rate counts',
  stale_import: 'Eterna data is old after (days)', carriers_total: 'Carriers needed in total', states_now: 'Lead states needed now', states_later: 'Lead states within 30 days',
  tier1: 'Tier 1 carriers', tier2: 'Tier 2 carriers', partial_counts: 'Partial counts as done for', states: 'Lead states', program: 'Program', carriers_needed_only: 'Only count carriers they still need',
}
export const ruleShow = v => (Array.isArray(v) ? v.join(', ') || 'None' : v === true ? 'Yes' : v === false ? 'No' : String(v ?? ''))
// { rule, op: 'set'|'add'|'remove', value } → { key, before, after } or { error }
export function ruleChange(rules, { rule, op, value }) {
  const r = withRules(rules); const cur = r[rule]
  if (!RULE_WORDS[rule]) return { error: 'That isn’t one of the status rules' }
  let next
  if (Array.isArray(cur)) {
    const v = String(value).split(',').map(x => x.trim()).filter(Boolean)
    next = op === 'add' ? [...cur, ...v.filter(x => !cur.includes(x))] : op === 'remove' ? cur.filter(x => !v.includes(x)) : v
  } else if (typeof cur === 'number') { next = Number(value); if (!Number.isInteger(next) || next < 0 || next > 999) return { error: 'That needs a whole number' } } else if (typeof cur === 'boolean') next = /^(true|yes|on)$/i.test(String(value))
  else next = String(value).trim().slice(0, 40)
  if (JSON.stringify(next) === JSON.stringify(cur)) return { error: `It’s already ${ruleShow(cur)}` }
  return { key: rule, label: RULE_WORDS[rule], before: cur, after: next }
}

// ── What she's told about the team (names and progress only: no phone, email, NPN, commissions, balances or clients) ─
export function brief(p, rules, now = new Date()) {
  const s = statusOf(p, rules, now); const d = p.dates || {}; const next = needsOf(p, rules, now).now.map(i => i.label.split(':')[0])
  const dates = [['course start', d.course_start], [failedExam(p) ? 'retake' : 'exam', examDay(p)], ['fingerprints', d.fingerprints_done ? null : d.fingerprints_at], ['orientation', d.orientation_at], ['first day', d.live_at]].filter(([, v]) => v && !(stepIndex(p.step) > 5 && v === d.course_start)).map(([k, v]) => `${k} ${v}`)
  return [fullOf(p), stepWord(p.step), `${daysSince(p.step_at, now) ?? '?'}d in step`, `${{ off: 'OFF TRACK', watch: 'WATCH', on: 'on track', none: 'no data' }[s.status]}: ${s.reason}`,
    p.handler_name ? `handled by ${p.handler_name}` : 'no leader is handling them', next.length ? `needs: ${next.join('; ')}` : null, dates.join(', ') || null,
    p.sales ? `sold this week $${Math.round(p.sales.week?.ap || 0)} (${p.sales.week?.deals || 0}), month $${Math.round(p.sales.month?.ap || 0)} (${p.sales.month?.deals || 0})` : null,
    p.stats?.close != null ? `close rate ${p.stats.close}% on ${p.stats.calls ?? '?'} calls` : null].filter(Boolean).join(' | ')
}
export function detail(p, rules, now = new Date()) {
  const l = needsOf(p, rules, now); const n = carrierNeeds(p, rules ? withRules(rules) : undefined), door = readyOf(p, rules, { now }), fix = fixOf(p, rules) // P1301
  return { name: fullOf(p), step: stepWord(p.step), status: statusOf(p, rules, now), needs_now: l.now.map(i => i.label + (i.hint ? ` (${i.hint})` : '')), later: l.later.map(i => i.label), done: l.done.filter(i => !i.assumed).map(i => { const how = howKnown(p, i.key, rules); return i.label.split(':')[0] + (how ? ` (${how})` : '') }),
    ...(door ? { next_door: `${door.title}. ${door.line}` } : {}), ...(fix ? { eterna_wants_fixed: { words: fix.text || 'the note didn’t come along', ...(fix.said ? { they_said_fixed: String(fix.said).slice(0, 10) } : {}) } } : {}),
    dates: p.dates, course_pct: p.course_pct, blocker: p.blocker?.note || null, carriers: (p.carriers || []).map(c => `${c.name}: ${c.status}${c.at ? ` since ${c.at}` : ''}${c.src === 'leader' ? `, told by ${p.leads?.[c.by] || firstOf(c.by)} ${c.on}` : ''}`), carriers_ok: { tier1: n.tier1, tier2: n.tier2, total: n.total }, lead_states: p.states ? p.states.length : null,
    trainings: (p.training || []).slice(-5), last_confirmed: p.confirmed_at ? `${String(p.confirmed_at).slice(0, 10)} by ${p.confirmed_by}` : null, eterna_data_from: p.imported_at ? String(p.imported_at).slice(0, 10) : null,
    recent_notes: (p.log || []).slice(0, 8).map(g => `${String(g.at).slice(0, 10)} ${g.by || ''}: ${String(g.text || '').slice(0, 200)}`) }
}
export { STEPS, STEP_KEYS, toDate }
