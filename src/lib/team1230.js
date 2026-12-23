import { phoneMasked } from './recruit1210.js'
import { STEPS, stepIndex, daysSince, dayDate, shortDate, toDate, carrierState, waitingCarriers, checklist, failedExam } from './tracker1223.js'

// P1230 — the Team page's one people list: everyone on the team, with an Ohvara account or only in the team WhatsApp,
// each person once. The numbers are the ones the two old lists showed: an agent's own (their linked WhatsApp deals are
// already in them), and a WhatsApp-only person's posted deals.

// AP for the phone's one line: whole dollars, or $126.8K once it's six figures (the full number is in the sheet).
export function apShort(v) {
  const n = Math.round(Number(v) || 0)
  if (Math.abs(n) < 100000) return `$${n.toLocaleString('en-US')}`
  const [d, u] = Math.abs(n) >= 999950 ? [1e6, 'M'] : [1e3, 'K']
  return `$${(n / d).toFixed(1).replace(/\.0$/, '')}${u}`
}

// agents = team_page agents with live status (withLive); roster = team_wa_roster rows (null while loading / not house).
export function peopleOf(agents = [], roster = null, period = 'month') {
  const wa = id => (roster || []).filter(r => r.agent_id === id) // someone can post from two numbers
  const rows = (agents || []).map(a => ({
    id: a.agent_id, name: a.name, agent: a, wa: wa(a.agent_id)[0] || null, numbers: wa(a.agent_id), account: true, needsName: false,
    ap: Number(a[period]?.ap) || 0, sales: Number(a[period]?.sales) || 0, appts: Number(a[period]?.appointments) || 0,
  }))
  const here = new Set(rows.map(r => r.id))
  for (const r of roster || []) {
    if (r.agent_id && here.has(r.agent_id)) continue
    rows.push({ id: `wa:${r.sender_key}`, name: r.name, agent: null, wa: r, numbers: [r], account: false, needsName: !r.named, ap: Number(r[period]?.ap) || 0, sales: Number(r[period]?.deals) || 0, appts: null })
  }
  // On a call first (that's when Listen is there), then the most AP, then sales, then by name.
  return rows.sort((a, b) => Number(b.agent?.status === 'call') - Number(a.agent?.status === 'call') || b.ap - a.ap || b.sales - a.sales || String(a.name).localeCompare(String(b.name)))
}

export function findPeople(rows, q) {
  const s = String(q || '').trim().toLowerCase()
  if (!s) return rows
  const digits = s.replace(/\D/g, '')
  return rows.filter(r => [r.name, ...r.numbers.flatMap(w => [w.wa_name, w.real_name])].some(n => String(n || '').toLowerCase().includes(s)) || (digits.length >= 3 && r.numbers.some(w => String(w.ends || '').includes(digits))))
}

// The words under a name: who they are to the team, and whether they have an account.
export function personWords(r, lead) {
  return [r.agent?.you && 'You', lead, r.account ? (r.wa ? 'Portal account + WhatsApp' : 'Portal account') : 'WhatsApp, no portal account'].filter(Boolean).join(' · ')
}
export const waNumber = r => phoneMasked(r?.ends)

// ── The Tracker's two views ────────────────────────────────────────────────────────────────────────────────────────
// Getting licensed = everything up to and including NPN + fingerprints; Licensed = Contracting onward. Someone whose NPN
// is issued and whose fingerprints are done is Licensed at once, even before anyone taps "Move to Contracting".
const STEP_LIC = stepIndex('contracting')
export const isLicensed = p => stepIndex(p.step) >= STEP_LIC || (p.step === 'npn' && !!(p.done?.npn_issued || p.dates?.npn_at || p.npn) && !!(p.done?.fingerprints_done || p.dates?.fingerprints_done))
export const VIEWS = [['new', 'Getting licensed'], ['lic', 'Licensed']]
export const viewOf = p => (isLicensed(p) ? 'lic' : 'new')
export const viewSteps = v => STEPS.filter(([k]) => (stepIndex(k) >= STEP_LIC) === (v === 'lic'))
export const splitRows = rows => { const o = { new: [], lic: [] }; for (const r of rows || []) o[viewOf(r)].push(r); return o }

const timeOf = v => (/T\d{2}:\d{2}/.test(String(v)) ? `, ${toDate(v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : '')
const dayWord = (v, now) => { const n = daysSince(v, now); return n === 0 ? 'Today' : n === -1 ? 'Tomorrow' : dayDate(v) }
const days = n => `${n} ${n === 1 ? 'day' : 'days'}`

// Course %, exam date and days before the cutoff (the rules' exam_off days since the course started, no exam booked).
export function licensingOf(p, rules, now = new Date()) {
  const d = p.dates || {}
  const at = stepIndex(p.step)
  const past = at > stepIndex('exam')
  const course = past ? 100 : p.course_pct ?? null
  const retake = failedExam(p)
  const exam = past ? (d.exam_result_at || d.exam_at ? `Passed ${shortDate(d.exam_result_at || d.exam_at)}` : 'Passed')
    : retake ? (d.retake_at ? `Retake ${dayWord(d.retake_at, now)}${timeOf(d.retake_at)}` : 'Retake not booked')
      : p.step === 'exam' ? (d.exam_at ? `${dayWord(d.exam_at, now)}${timeOf(d.exam_at)}` : 'No date yet') : at < stepIndex('studying') ? 'Not yet' : 'Not booked'
  if (past) return { course, exam, cutoff: 'Done', over: false }
  if (p.step === 'exam' || (retake && d.retake_at)) return { course, exam, cutoff: 'Booked', over: false }
  const n = p.step === 'studying' && !retake ? daysSince(d.course_start, now) : null
  if (n == null) return { course, exam, cutoff: retake ? 'Book the retake' : at < stepIndex('studying') ? 'Not started' : 'No start date', over: false }
  if (n < 0) return { course, exam, cutoff: `Starts ${shortDate(d.course_start)}`, over: false }
  const left = rules.exam_off - n
  return { course, exam, cutoff: left > 0 ? `${days(left)} left` : left === 0 ? 'Cutoff today' : `${days(-left)} over`, over: left <= 0, soon: n >= rules.exam_watch }
}

// Carriers done and waiting, training left, deals this month, close rate.
export function licensedOf(p, rules, now = new Date()) {
  const done = (p.carriers || []).filter(c => carrierState(c, rules) === 'done').length
  const wait = waitingCarriers(p, rules, now).length
  const list = checklist(p, rules, now)
  const left = [...list.now, ...list.later].filter(i => i.step === 'academy' || i.step === 'signoff').length
  return {
    carriers: !p.carriers?.length ? 'No data yet' : [`${done} done`, wait ? `${wait} waiting` : null].filter(Boolean).join(', '),
    training: left ? `${left} left` : 'Done', deals: p.sales?.month?.deals || 0, week: p.sales?.week?.ap || 0, close: p.stats?.close != null ? `${p.stats.close}%` : '—',
  }
}
