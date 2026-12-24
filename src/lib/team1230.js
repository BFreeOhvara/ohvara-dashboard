import { phoneMasked } from './recruit1210.js'
import { STEPS, stepIndex, daysSince, dayDate, shortDate, toDate, failedExam } from './tracker1223.js'

// P1230 — small rules of the Team page's Agents list (the list itself: team1244.js).

// AP for the phone's one line: whole dollars, or $126.8K once it's six figures (the full number is in the sheet).
export function apShort(v) {
  const n = Math.round(Number(v) || 0)
  if (Math.abs(n) < 100000) return `$${n.toLocaleString('en-US')}`
  const [d, u] = Math.abs(n) >= 999950 ? [1e6, 'M'] : [1e3, 'K']
  return `$${(n / d).toFixed(1).replace(/\.0$/, '')}${u}`
}

export const waNumber = r => phoneMasked(r?.ends)

// ── The Agents list's two views ────────────────────────────────────────────────────────────────────────────────────────
// Getting licensed = everything up to and including NPN + fingerprints; Licensed = Contracting onward. Someone whose NPN
// is issued and whose fingerprints are done is Licensed at once, even before anyone taps "Move to Contracting".
const STEP_LIC = stepIndex('contracting')
export const isLicensed = p => stepIndex(p.step) >= STEP_LIC || (p.step === 'npn' && !!(p.done?.npn_issued || p.dates?.npn_at || p.npn) && !!(p.done?.fingerprints_done || p.dates?.fingerprints_done))
export const viewOf = p => (isLicensed(p) ? 'lic' : 'new')
export const viewSteps = v => STEPS.filter(([k]) => (stepIndex(k) >= STEP_LIC) === (v === 'lic'))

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

