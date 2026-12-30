// P1223 — reading an Eterna export (Contracting Status or Agent 360) or the team's Onboarding sheet for the Tracker.
// Pure: file text in, a preview out (new / changed / same / ask). Nothing is saved here.
// Only the columns below are ever read. Commissions, balances, tiers, debt, reserves, clients and writing numbers are
// never picked up, so they can't be stored or shown by accident.
import { CARRIERS, STEPS, stepWord } from './tracker1223.js'
import { isoDate } from './bookImport.js'

const BOM = new RegExp('^' + String.fromCharCode(0xfeff))
// CSV (or tabs from a sheet) to rows of cells; quoted cells may hold commas, quotes and line breaks.
export function readCells(text) {
  const s = String(text || '').replace(BOM, '')
  const first = s.slice(0, s.search(/\r?\n|$/))
  const sep = first.includes('\t') ? '\t' : ','
  const rows = []; let row = []; let cell = ''; let quoted = false
  const push = () => { row.push(cell.trim()); cell = '' }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c; continue }
    if (c === '"' && cell.trim() === '') { cell = ''; quoted = true } else if (c === sep) push()
    else if (c === '\n') { push(); rows.push(row); row = [] } else if (c !== '\r') cell += c
  }
  push(); rows.push(row)
  return rows.filter(r => r.some(Boolean))
}
const key = h => String(h || '').toLowerCase().replace(/[^a-z0-9%]/g, '')

export const KINDS = { contracting: 'Contracting Status', agent360: 'Agent 360', sheet: 'Onboarding sheet' }
const SHEET = {
  name: ['name', 'agent', 'agentname', 'fullname', 'recruit', 'recruitname'], first: ['firstname', 'first'], last: ['lastname', 'last'],
  phone: ['phone', 'phonenumber', 'cell', 'number'], email: ['email', 'emailaddress'], npn: ['npn', 'agentnpn', 'npnnumber'],
  step: ['status', 'stage', 'step', 'phase'], pct: ['course%', 'coursepct', 'courseprogress', 'course', '%', 'progress', 'prelicensing%'],
  start: ['coursestart', 'coursestartdate', 'startdate', 'start', 'datestarted', 'started'], exam: ['examdate', 'testdate', 'exambooked', 'testbooked', 'exam', 'test'],
  leader: ['leader', 'handling', 'assignedto', 'recruiter', 'upline', 'owner'],
}
export function kindOf(head) {
  const h = head.map(key)
  if (h.includes('agentnpn') && h.some(x => x.endsWith('status'))) return 'contracting'
  if (h.includes('closing%')) return 'agent360'
  if (SHEET.name.some(k => h.includes(k)) || (h.includes('firstname') && h.includes('lastname'))) return 'sheet'
  return null
}

const CODES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')
const NAMES = 'Alabama Alaska Arizona Arkansas California Colorado Connecticut Delaware District_of_Columbia Florida Georgia Hawaii Idaho Illinois Indiana Iowa Kansas Kentucky Louisiana Maine Maryland Massachusetts Michigan Minnesota Mississippi Missouri Montana Nebraska Nevada New_Hampshire New_Jersey New_Mexico New_York North_Carolina North_Dakota Ohio Oklahoma Oregon Pennsylvania Rhode_Island South_Carolina South_Dakota Tennessee Texas Utah Vermont Virginia Washington West_Virginia Wisconsin Wyoming'.toLowerCase().split(' ').map(s => s.replaceAll('_', ' '))
export function statesIn(text) {
  let t = String(text || '')
  const out = new Set((t.match(/\b[A-Z]{2}\b/g) || []).filter(c => CODES.includes(c)))
  t = t.toLowerCase()
  // longest names first, taken out as found, so "West Virginia" isn't also Virginia
  for (const n of [...NAMES].sort((a, b) => b.length - a.length)) if (t.includes(n)) { out.add(CODES[NAMES.indexOf(n)]); t = t.replaceAll(n, ' ') }
  return [...out].sort()
}
const num = v => { const m = /-?\d+(\.\d+)?/.exec(String(v ?? '').replace(/,/g, '')); return m ? Number(m[0]) : null }
const digits = v => String(v || '').replace(/\D/g, '')
export const cleanName = v => String(v || '').replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim()
const nameKey = v => cleanName(v).toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()
const dateOf = v => isoDate(String(v || '').trim().split(/[ T](?=\d{1,2}:)/)[0])

function stepFromWords(v) {
  const s = String(v || '').toLowerCase()
  if (!s) return null
  const hit = STEPS.find(([k, w]) => s === k || s === w.toLowerCase())
  if (hit) return hit[0]
  if (/sell|live|active/.test(s)) return 'selling'
  if (/orientation|sign.?off|mock/.test(s)) return 'signoff'
  if (/academy|training/.test(s)) return 'academy'
  if (/contract/.test(s)) return 'contracting'
  if (/npn|finger/.test(s)) return 'npn'
  if (/pass/.test(s)) return 'passed'
  if (/(exam|test).*(book|sched)/.test(s)) return 'exam'
  if (/stud|course|pre.?lic/.test(s)) return 'studying'
  if (/call|interview/.test(s)) return 'call'
  return /new|appl|lead/.test(s) ? 'applied' : null
}

export function parseFile(text) {
  const [head, ...body] = readCells(text)
  const kind = head && kindOf(head)
  if (!kind) return { kind: null, rows: [], error: 'That file isn’t one we know. Use Eterna’s Contracting Status or Agent 360 export, or the Onboarding sheet.' }
  const h = head.map(key)
  const at = (r, k) => { const i = h.indexOf(k); return i < 0 ? '' : r[i] || '' }
  const more = (r, k, col) => (h.includes(col) ? { [k]: num(at(r, col)) } : null) // P1270: only when the file has that column
  const pick = (r, list) => { for (const k of list) { const v = at(r, k); if (v) return v } return '' }
  const rows = body.map(r => {
    if (kind === 'contracting') {
      const carriers = CARRIERS.map(name => ({ name, status: at(r, `${key(name)}status`), at: dateOf(at(r, `${key(name)}date`)) })).filter(c => c.status && !/^n\/?a$/i.test(c.status))
      const detail = at(r, 'licensedstatesdetail')
      return { name: cleanName(at(r, 'agentname')), npn: digits(at(r, 'agentnpn')) || null, program: at(r, 'programtype') || null, states: statesIn(detail || at(r, 'licensedstates')), carriers }
    }
    if (kind === 'agent360') return { name: cleanName(at(r, 'agent')), npn: null, stats: { close: num(at(r, 'closing%')), calls: num(at(r, 'inboundcalls')), m3: num(at(r, '3mo%')), ...more(r, 'd30', '30d%'), ...more(r, 'rcb', 'rcb%') } }
    const exam = dateOf(pick(r, SHEET.exam)); const pct = num(pick(r, SHEET.pct))
    return {
      name: cleanName(pick(r, SHEET.name) || `${pick(r, SHEET.first)} ${pick(r, SHEET.last)}`), npn: digits(pick(r, SHEET.npn)) || null, phone: pick(r, SHEET.phone) || null, email: pick(r, SHEET.email) || null,
      step: stepFromWords(pick(r, SHEET.step)) || (exam ? 'exam' : null), course_pct: pct != null && pct <= 1 && /\./.test(pick(r, SHEET.pct)) ? Math.round(pct * 100) : pct,
      course_start: dateOf(pick(r, SHEET.start)), exam_at: exam, leader: pick(r, SHEET.leader) || null,
    }
  }).filter(r => r.name)
  const known = kind === 'sheet' ? new Set(Object.values(SHEET).flat()) : null
  return { kind, rows, error: rows.length ? null : 'No people in that file.', ignored: known ? head.filter((x, i) => x && !known.has(h[i])) : [] }
}

// ── Matching: NPN, then the full name. Anything less than sure is asked. ───────────────────────────────────────────
export function near(a, b) {
  const x = nameKey(a).split(' '); const y = nameKey(b).split(' ')
  if (!x[0] || !y[0]) return false
  const [fx, lx, fy, ly] = [x[0], x[x.length - 1], y[0], y[y.length - 1]]
  if (x.length < 2 || y.length < 2) return fx === fy
  if (lx === ly) return fx[0] === fy[0]
  return fx === fy && (lx[0] === ly[0] || x.includes(ly) || y.includes(lx))
}
export function matchRow(row, people) {
  if (row.npn) { const hit = people.filter(p => p.npn === row.npn); if (hit.length === 1) return { id: hit[0].id } }
  const same = people.filter(p => [p.name, ...(p.aliases || [])].some(n => nameKey(n) === nameKey(row.name)))
  if (same.length === 1 && !(row.npn && same[0].npn && row.npn !== same[0].npn)) return { id: same[0].id }
  const maybe = same.length ? same : people.filter(p => near(p.name, row.name))
  return maybe.length ? { ask: maybe.map(p => p.id) } : { id: null }
}

// P1224: what the carriers become. Each keeps where it came from (src, on). A leader's word is never overwritten by a file: an
// older file is ignored, a newer one that disagrees is kept beside it (file) and Athena asks; once a leader overruled it
// (file_no) it isn't asked again. team_tracker_import (migration 360) does the same on the server.
export function mergeCarriers(was, cars, on) {
  const old = Object.fromEntries((was || []).map(c => [c.name, c]))
  return [...cars.map(n => {
    const o = old[n.name]
    if (o?.src !== 'leader' || o.status === n.status) return { ...n, at: n.at || o?.at || null, src: 'eterna', on }
    if (on < o.on || o.file_no === n.status) return o
    return { ...o, file: { status: n.status, at: n.at || null, on: o.file?.status === n.status ? o.file.on : on } }
  }), ...(was || []).filter(c => c.src === 'leader' && !cars.some(n => n.name === c.name)).map(c => { const x = { ...c }; delete x.file; return x })]
}

// What a row would change on a person: { patch, words }.
export function changesFor(row, p, kind, asOf = null) {
  const patch = {}; const words = []
  if (row.npn && row.npn !== p?.npn) { patch.npn = row.npn; words.push('NPN') }
  if (kind === 'contracting') {
    if (row.program && row.program !== p?.program) { patch.program = row.program; words.push(`Program: ${row.program}`) }
    if (row.states.length && row.states.join() !== [...(p?.states || [])].sort().join()) { patch.states = row.states; words.push(`${row.states.length} ${row.states.length === 1 ? 'state' : 'states'}`) }
    const old = Object.fromEntries((p?.carriers || []).map(c => [c.name, c]))
    // P1224: what a leader said is never changed by a file. One that disagrees is asked about; one made before they said it is ignored (migration 360).
    const told = c => old[c.name]?.src === 'leader' && old[c.name].status !== c.status
    const settled = c => told(c) && (old[c.name].file_no === c.status || old[c.name].file?.status === c.status || (asOf && asOf < old[c.name].on))
    const moved = row.carriers.filter(c => !settled(c) && (old[c.name]?.status !== c.status || (old[c.name]?.at || null) !== c.at))
    const gone = (p?.carriers || []).filter(c => c.src !== 'leader' && !row.carriers.some(x => x.name === c.name))
    if (moved.length || gone.length) {
      patch.carriers = row.carriers
      if (asOf) patch.as_of = asOf
      words.push(...(!p || moved.length > 3 || !moved.length ? [`${moved.length || row.carriers.length} carriers`] : moved.map(c => (told(c) ? `${c.name}: file says ${c.status}, a leader said ${old[c.name].status}. We’ll ask` : `${c.name}: ${c.status}`))))
    }
  } else if (kind === 'agent360') {
    const s = p?.stats || {}
    if (['close', 'calls', 'm3', ...['d30', 'rcb'].filter(k => k in row.stats)].some(k => (row.stats[k] ?? null) !== (s[k] ?? null))) {
      patch.stats = row.stats
      if (row.stats.close != null) words.push(`Close rate ${row.stats.close}%`)
      if (row.stats.m3 != null) words.push(`3-month ${row.stats.m3}%`)
      if (!words.length) words.push('Calls')
    }
  } else {
    // The sheet fills blanks only: what a leader already set in the Tracker wins.
    for (const [k, w] of [['phone', 'Phone'], ['email', 'Email']]) if (row[k] && !p?.[k]) { patch[k] = row[k]; words.push(w) }
    if (row.step && !p) { patch.step = row.step; words.push(stepWord(row.step)) }
    if (row.course_pct != null && p?.course_pct == null) { patch.course_pct = row.course_pct; words.push(`Course ${row.course_pct}%`) }
    for (const [k, w] of [['course_start', 'Course start'], ['exam_at', 'Exam date']]) if (row[k] && !p?.dates?.[k]) { patch.dates = { ...patch.dates, [k]: row[k] }; words.push(w) }
  }
  return { patch, words }
}

// The preview. `answers`: { rowIndex: personId | 'new' | 'skip' } for the ones we asked about. Two rows that land on
// the same person are both asked, never merged by guess.
// `leaders`: names left out (Team Leaders aren't tracked).
export function previewImport(parsed, people, answers = {}, leaders = []) {
  const out = { fresh: [], changed: [], same: [], ask: [], skipped: [] }
  const lead = new Set(leaders.map(nameKey))
  const auto = parsed.rows.map(r => { const m = matchRow(r, people); return !m.id && lead.has(nameKey(r.name)) ? { lead: true } : m })
  const taken = {}
  auto.forEach(m => { if (m.id) taken[m.id] = (taken[m.id] || 0) + 1 })
  // the same new person twice in one file
  const seenNew = {}
  parsed.rows.forEach((r, i) => { if (!auto[i].id && !auto[i].ask && !auto[i].lead) { const k = r.npn || nameKey(r.name); seenNew[k] = (seenNew[k] || 0) + 1 } })
  parsed.rows.forEach((row, i) => {
    const m = auto[i]; const a = answers[i]
    const twice = m.id ? taken[m.id] > 1 : !m.ask && seenNew[row.npn || nameKey(row.name)] > 1
    if (a === 'skip' || (m.lead && !a)) { out.skipped.push({ i, row }); return }
    if (!a && (m.ask || twice)) { out.ask.push({ i, row, options: m.ask || (m.id ? [m.id] : []), twice }); return }
    const id = a && a !== 'new' ? a : a === 'new' ? null : m.id
    const p = id ? people.find(x => x.id === id) : null
    const c = changesFor(row, p, parsed.kind, parsed.asOf)
    // an answered name is remembered, so the next file doesn't ask again
    if (p && a && ![p.name, ...(p.aliases || [])].some(n => nameKey(n) === nameKey(row.name))) { c.patch.aliases = [...(p.aliases || []), row.name]; c.words.push(`Also ${row.name}`) }
    const item = { i, row, id: p?.id || null, name: p?.name || row.name, ...c }
    if (!p) out.fresh.push(item); else if (c.words.length) out.changed.push(item); else out.same.push(item)
  })
  return out
}
