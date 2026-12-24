// P1246 — the recruit portal's daily plan. Pure: no React, no network. The steps, states and stages stay path1234.js's; this
// file only spreads the course over the days, says what today is, and which later steps can start early.
// XCEL: 20 to 40 hours; 30 days of course access, then 30 days of review; "85% or better" on its practice exams
// (xcelsolutions.com, read Dec 23, 2026). Every number below is a setting.
import { daysSince, dayDate, toDate } from './tracker1223.js'
import { CHAPTERS, chaptersDone, currentChapter, dayTime, pathView, recsDone, testQuestion } from './path1234.js'
import { STATES } from './states1234.js'
import { HOURS } from './hours1246.js'

export const PLAN = {
  days: 14,          // the test is booked by this day (the team's rule)
  study: 12,         // days the chapters are spread over; the day after is the course exam
  fast_days: 7,      // what a leader can pick for someone in a hurry
  hours: [20, 40],   // XCEL's own range for the whole course
  cap: 3,            // never asks for more chapters than this in one day
  dates_by: 7,       // have a look at test dates by this day
  practice: 85,      // % on XCEL's practice exams
  access_days: 30, access_warn: 7,
  nudge_hour: 19,    // no check-in by then, their time: one email
  quiet_days: 2,     // days without a check-in before the leader sees it
}
export const planRules = (rules, p) => {
  const r = { ...PLAN, ...(rules?.plan || null) }
  if (p?.pace === 'fast') return { ...r, days: r.fast_days, study: Math.max(1, r.fast_days - 2), dates_by: 2 }
  return r
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

// Day 1 is the day they start.
export function planDay(p, now = new Date()) {
  const n = daysSince(p.dates?.course_start, now)
  return n == null || n < 0 ? null : n + 1
}
// How many chapters should be behind them at the end of a day.
export const dueBy = (day, r) => (day <= 0 ? 0 : Math.min(CHAPTERS, Math.ceil((CHAPTERS * day) / r.study)))

const half = n => Math.ceil(n * 2) / 2
const hourWord = n => (n % 1 ? (n < 1 ? 'half an hour' : `${Math.floor(n)} and a half`) : String(n))
// "About 2 to 3 and a half hours" for n chapters. A state that sets the hours uses its own number, unless it is under what
// XCEL says the course takes: nobody finishes 12 chapters in Georgia's 8 hours.
export function hoursLine(st, n, r = PLAN) {
  const set = HOURS[st]?.hours
  const [lo, hi] = set && set >= r.hours[0] ? [set, set] : r.hours
  const a = half((lo / CHAPTERS) * n), b = half((hi / CHAPTERS) * n)
  return a === b ? `About ${hourWord(a)} ${a === 1 ? 'hour' : 'hours'}` : `About ${hourWord(a)} to ${hourWord(b)} hours`
}

// What a day asks for, from how many were behind them when it began. Behind or ahead, it re-spreads what's left.
export function wantOn(before, day, r) {
  const left = CHAPTERS - before, due = dueBy(day, r)
  if (left <= 0 || before >= due) return 0
  if (day <= r.study && before >= dueBy(day - 1, r)) return due - before
  const base = Math.max(1, due - dueBy(day - 1, r))
  return Math.min(r.cap, left, Math.max(base + (day > r.study ? 0 : 1), Math.ceil(left / Math.max(1, r.study - day + 1))))
}

// Today in the course. doneBefore leaves out what they finished today, so finishing one doesn't ask for another.
export function coursePlan(p, rules, now = new Date()) {
  const r = planRules(rules, p)
  const day = planDay(p, now)
  if (day == null) return null
  const done = chaptersDone(p.course)
  const today = (p.course?.list || []).filter(c => c.end && daysSince(c.end, now) === 0).length
  const before = done - today
  const behind = day > r.study ? CHAPTERS - before : Math.max(0, dueBy(day - 1, r) - before)
  const ahead = Math.max(0, before - dueBy(day, r))
  const late = day > r.study
  const studyLeft = Math.max(1, r.study - day + 1)
  const want = wantOn(before, day, r)
  const todo = Math.max(0, want - today)
  // how many days at that pace until they're where the plan wants them; 0 = not inside the study days
  let catchDays = 0
  if (behind && !late) for (let k = 1; k <= studyLeft && !catchDays; k++) if (Math.min(CHAPTERS, before + want * k) >= dueBy(day + k - 1, r)) catchDays = k
  const from = done + 1
  return { day, of: r.days, done, today, want, todo, behind, ahead, late, catchDays, chapters: Array.from({ length: Math.min(todo, CHAPTERS - done) }, (_, i) => from + i), r }
}
export const chapterWords = l => (l.length === 0 ? '' : l.length === 1 ? `Chapter ${l[0]}` : l.length === 2 ? `Chapters ${l[0]} and ${l[1]}` : `Chapters ${l[0]} to ${l[l.length - 1]}`)

// One line under today's chapter. Never a scolding, and never a promise the numbers don't keep.
export function planLine(c) {
  if (!c) return ''
  if (c.done === CHAPTERS) return ''
  if (c.behind && c.today && c.todo) return `${c.todo === 1 ? 'One' : c.todo} more today keeps you catching up.`
  if (c.late) return `${plural(CHAPTERS - c.done, 'chapter')} to go. A steady pace still gets you there.`
  if (c.behind && !c.catchDays) return `${plural(c.want, 'chapter')} today is a strong day.`
  if (c.behind && c.catchDays === 1) return `${plural(c.want, 'chapter')} today gets you back on track.`
  if (c.behind && c.catchDays === 2) return `${plural(c.want, 'chapter')} today and ${c.want} tomorrow gets you back on track.`
  if (c.behind) return `${plural(c.want, 'chapter')} a day for ${c.catchDays} days gets you back on track.`
  if (c.ahead) return `You’re ${plural(c.ahead, 'chapter')} ahead of the plan.`
  return c.want === 1 ? 'One chapter today keeps you on track for your test.' : `${plural(c.want, 'chapter')} today keeps you on track for your test.`
}

// The course closes 30 days after sign-up. Shown always, a warning at 7 days left.
export function accessOf(p, rules, now = new Date()) {
  const r = planRules(rules, p)
  const at = p.dates?.course_signup || p.dates?.course_start
  if (!at) return null
  const end = toDate(at); end.setDate(end.getDate() + r.access_days)
  const left = -daysSince(end, now)
  return { end, left, warn: left <= r.access_warn && left >= 0, over: left < 0, word: left < 0 ? 'Your course access ended' : `Course open until ${dayDate(end)}` }
}

// ── Checking in ────────────────────────────────────────────────────────────────────────────────────────────────────
// p.checkins = [{ on: 'YYYY-MM-DD', said: 'finished' | 'still' | 'stuck', by? }]. A day counts once one tap is in.
export const SAID = [['finished', 'Finished it'], ['still', 'Still on it'], ['stuck', 'I’m stuck']]
export const checkedToday = (p, now = new Date()) => (p.checkins || []).find(c => daysSince(c.on, now) === 0) || null
export function streakOf(p, now = new Date()) {
  const on = new Set((p.checkins || []).map(c => daysSince(c.on, now)))
  let n = 0
  for (let i = on.has(0) ? 0 : 1; on.has(i); i++) n++
  return n
}
// Days with no check-in, today not counted until it's over.
// Today counts once the evening email is due (7 PM), so the second quiet evening already says 2 days.
// Counted from the day they first got into their portal, never before: until then they "haven't opened it yet".
export const notInYet = p => !!p.path_link && !p.path_link.opened_at && p.step === 'studying' && !p.out
export function quietDays(p, now = new Date()) {
  if (p.out || !p.dates?.course_start || !p.path_link?.opened_at) return 0
  const seen = (p.checkins || []).map(c => daysSince(c.on, now)).filter(n => n != null && n >= 0)
  const since = seen.length ? Math.min(...seen) : Math.min(daysSince(p.dates.course_start, now), daysSince(p.path_link.opened_at, now)) + 1
  return Math.max(0, since - (now.getHours() >= PLAN.nudge_hour ? 0 : 1))
}

// ── The two weeks, day by day ──────────────────────────────────────────────────────────────────────────────────────
// Past days say what they really finished; today and the rest are the plan as it stands now, already re-spread.
const span = (from, to) => (to < from ? '' : to === from ? `Chapter ${to}` : `Chapters ${from}–${to}`)
export function twoWeeks(p, rules, now = new Date()) {
  const r = planRules(rules, p), day = planDay(p, now) || 1
  const seen = new Set((p.checkins || []).map(c => day - daysSince(c.on, now)))
  const ended = new Map()
  for (const c of p.course?.list || []) if (c.end) { const n = day - daysSince(c.end, now); ended.set(n, [...(ended.get(n) || []), c.n]) }
  let at = chaptersDone(p.course) - (ended.get(day) || []).length, exam = !!p.done?.course_exam
  return Array.from({ length: r.days }, (_, i) => {
    const n = i + 1, did = ended.get(n)
    if (n < day) return { n, what: did ? span(Math.min(...did), Math.max(...did)) : n > r.study && exam ? 'Course exam' : '', state: seen.has(n) ? 'done' : 'missed' }
    const want = wantOn(at, n, r), from = at + 1
    at += want
    const what = want ? span(from, at) : n === r.days ? 'Test booked' : at === CHAPTERS && !exam ? 'Course exam' : n === day && did ? span(Math.min(...did), Math.max(...did)) : 'Review'
    if (what === 'Course exam') exam = true
    return { n, what, state: n === day ? 'now' : 'later' }
  })
}

// ── What can start early ───────────────────────────────────────────────────────────────────────────────────────────
// Later steps can be read. These can really be done while something else is on its way.
export function canStart(p, i, next) {
  if (!next || i.state !== 'later') return false
  if (['eo', 'aml'].includes(i.key)) return next.key === 'npn_issued' || !!(p.done?.license && !p.done?.npn_issued)
  if (i.key === 'fingerprints_booked') { const fp = STATES[p.st]?.fp; return !!fp?.need && !fp.after && next.stage === 'test' }
  return false
}

// ── Today: the one thing ───────────────────────────────────────────────────────────────────────────────────────────
// kind: out · result (how did the test go) · course · practice · testday · wait (the state has their application) ·
//       leader (it's theirs to do) · done (everything) · step (any other step)
export function todayOf(p, rules, now = new Date()) {
  if (p.out) return { kind: 'out' }
  const view = pathView(p, rules), next = view.next
  const ask = testQuestion(p, now)
  if (ask) return { kind: 'result', view, next, at: ask.at }
  if (!next) return { kind: 'done', view, next }
  if (next.key === 'chapters') return { kind: 'course', view, next, plan: coursePlan(p, rules, now), chapter: currentChapter(p.course) }
  const at = p.step === 'exam' ? p.dates?.exam_at : p.step === 'studying' ? p.dates?.retake_at : null
  if (at && (next.key === 'exam_passed' || p.dates?.retake_at)) {
    const left = -daysSince(at, now)
    return left <= 0 ? { kind: 'testday', view, next, at, left: 0 } : { kind: 'practice', view, next, at, left }
  }
  if (next.key === 'npn_issued') return { kind: 'wait', view, next, meanwhile: view.stages.flatMap(s => s.items).filter(i => canStart(p, i, next)) }
  return { kind: next.who === 'leader' ? 'leader' : 'step', view, next }
}
// The words on the big card.
export function todayWords(p, t, rules) {
  const lead = p.leader || 'your leader', n = t.next
  if (t.kind === 'course') {
    const c = t.plan
    if (!c || c.todo > 0) return { title: chapterWords(c?.chapters || [t.chapter?.n || 1]), line: planLine(c), time: hoursLine(p.st, c?.chapters.length || 1, c?.r) }
    return { title: c.today ? `Chapter ${c.done} done` : 'You’re ahead', line: c.today ? `That’s today’s plan. Chapter ${c.done + 1} is next.` : planLine(c), resting: true }
  }
  if (t.kind === 'practice') return { title: 'Take a practice exam', line: t.left === 1 ? `Your test is tomorrow, ${dayTime(t.at).split(', ').pop()}. Do the last one today.` : `Your test is in ${plural(t.left, 'day')}. Aim for ${planRules(rules, p).practice}% or better, every day until then.` }
  if (t.kind === 'testday') return { title: 'Your test is today', line: dayTime(t.at) }
  if (t.kind === 'result') return { title: 'How did the test go?', line: `Tap one and ${lead} knows.` }
  if (t.kind === 'wait') return { title: 'Your license is on its way', line: 'It usually takes up to 3 business days. Your NPN comes with it.' }
  if (t.kind === 'leader') return { title: n.label, line: `${lead} does this one.` }
  if (t.kind === 'done') return { title: 'You did all of it', line: `${lead} opens your agent portal next.` }
  return { title: n?.label, line: n?.does }
}

// ── Turning into an agent ──────────────────────────────────────────────────────────────────────────────────────────
// Empty = ready. Daily training goes on, so it never holds anyone back.
export function missingFor(p, rules) {
  const items = pathView(p, rules).stages.flatMap(s => s.items)
  const out = items.filter(i => i.state !== 'done' && !i.daily).map(i => ({ key: i.key, label: i.recs ? `6 practice recordings (${recsDone(p)} so far)` : i.label, who: i.who || 'you' }))
  if (!p.info?.npn && !p.npn) out.unshift({ key: 'npn', label: 'NPN on file', who: 'you' })
  return out
}
// The same seven stages for the recruit and the leader.
export function stageLine(p, rules) {
  const v = pathView(p, rules)
  return v.step ? `Step ${v.step.n} of ${v.step.of} · ${v.step.label}` : 'Every step done'
}

// On the leader's list: someone with a portal who has gone quiet says so on their row. Never worse news than what's already there.
export function withQuiet(rows, rules) {
  if (!rows.some(p => p.portal)) return rows
  const limit = planRules(rules).quiet_days
  return rows.map(p => {
    if (p.portal && notInYet(p)) return { ...p, status: p.status !== 'off' && daysSince(p.path_link.sent_at, new Date()) >= limit ? 'watch' : p.status, reason: 'Hasn’t opened their portal yet' }
    const n = p.portal && p.step === 'studying' ? quietDays(p) : 0; return n >= limit ? { ...p, status: p.status === 'off' ? 'off' : 'watch', reason: `Hasn’t checked in for ${plural(n, 'day')}` } : p
  })
}
