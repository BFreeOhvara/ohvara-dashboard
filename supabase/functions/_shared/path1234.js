// P1234 — My Path: the recruit's own page, and what leaders see of the course. Pure: no React, no network.
// Same person, same steps as the Tracker (lib/tracker1223.js): this file only says them in the recruit's words, adds the
// course chapters (XCEL, 12 + the course exam) and works out the one next step, the countdown and who is stuck.
// Sources: Nate's rules (win), then Quincy's flow. Every limit is a setting (PATH_RULES).
import { CHECKLIST, NIPR, OWN_CONTRACTS, checklist, daysSince, dayDate, eternaSaysNo, examDay, failedExam, isItemDone, statesOf, stepIndex, toDate } from './tracker1223.js'
import { anyReady, contractState, contractsSigned, inEterna } from './contracts1300.js'
import { ORIENTATION, ORIENT_SIGN_UP, gotSureLC, lookingAt, whyOpen } from './packet1301.js'
import { needsFor } from './need1300.js'
import { US_STATES } from './usStates.js'
import { STATES } from './states1234.js'

export const CHAPTERS = 12
export const PATH_RULES = {
  course_days: 14,       // the exam has to be booked by this day (the Tracker's exam_off)
  chapter_watch: 2,      // days on the same chapter
  chapter_off: 3,
  behind_by: 2,          // chapters behind a chapter a day
  quiz_low: 70,          // %
  slow_times: 2,         // this many times the group's usual time on a chapter
  quiet_nudge: 24,       // hours with no check-in before the recruit gets one email
  quiet_leader: 48,      // hours before the leaders are told
}
export const pathRules = r => ({ ...PATH_RULES, ...(r?.exam_off ? { course_days: r.exam_off } : null), ...(r?.path || null) })

const days = n => `${n} ${n === 1 ? 'day' : 'days'}`
const chapters = n => `${n} ${n === 1 ? 'chapter' : 'chapters'}`
export const firstName = n => String(n || '').trim().split(/\s+/)[0] || ''

// ── Chapters ───────────────────────────────────────────────────────────────────────────────────────────────────────
// course = { src: 'self' | 'xcel', at, list: [{ n, start, end, mins, quiz }] }. Time and score are only ever XCEL's own;
// missing ones stay blank.
export function chapterBlocks(course) {
  const by = new Map((course?.list || []).map(c => [c.n, c]))
  let nowAt = null
  const list = Array.from({ length: CHAPTERS }, (_, i) => ({ n: i + 1, start: null, end: null, mins: null, quiz: null, ...by.get(i + 1) }))
  for (const c of list) { c.state = c.end ? 'done' : nowAt == null ? 'now' : 'next'; if (!c.end && nowAt == null) nowAt = c.n }
  return list
}
export const chaptersDone = course => chapterBlocks(course).filter(c => c.end).length
export const currentChapter = course => chapterBlocks(course).find(c => c.state === 'now') || null

// XCEL's number beats the recruit's own tap; a report never takes a chapter back that XCEL itself said was finished.
export function mergeCourse(old, next) {
  if (!next) return old || null
  if (!old || next.src === 'xcel') return next
  return old.src === 'xcel' ? { ...old, list: [...old.list, ...next.list.filter(c => !old.list.some(o => o.n === c.n))] } : next
}
// "Marcus says, today" / "from XCEL, today"
export function courseFrom(name, course, now = new Date()) {
  if (!course?.at) return 'No check-in yet'
  const n = daysSince(course.at, now)
  const when = n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`
  return course.src === 'xcel' ? `from XCEL, ${when}` : `${firstName(name)} says, ${when}`
}

const median = l => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null }
const daysOn = (c, now) => (c.start ? daysSince(c.start, c.end ? toDate(c.end) : now) : null)

// The group's usual minutes on each chapter (three people or more, or it says nothing).
export function usualMinutes(people) {
  const out = {}
  for (let n = 1; n <= CHAPTERS; n++) {
    const m = people.flatMap(p => (p.course?.list || []).filter(c => c.n === n && c.end && c.mins).map(c => c.mins))
    if (m.length >= 3) out[n] = median(m)
  }
  return out
}

// Why someone studying needs a look: which chapter, and the reason, in plain words. null = nothing to say.
export function courseTrouble(p, rules, { now = new Date(), usual = {} } = {}) {
  const r = pathRules(rules)
  if (!p.course?.list?.length) return null
  const cur = currentChapter(p.course)
  const done = chaptersDone(p.course)
  const on = cur && daysOn(cur, now)
  if (cur && on >= r.chapter_off) return { status: 'off', reason: `Stuck on chapter ${cur.n} for ${days(on)}`, chapter: cur.n }
  if (cur && on >= r.chapter_watch) return { status: 'watch', reason: `On chapter ${cur.n} for ${days(on)}`, chapter: cur.n }
  const day = daysSince(p.dates?.course_start, now)
  const behind = day == null ? 0 : Math.min(CHAPTERS, day) - done
  if (cur && behind >= r.behind_by) return { status: 'watch', reason: `${chapters(behind)} behind, on chapter ${cur.n}`, chapter: cur.n }
  const last = chapterBlocks(p.course).filter(c => c.end).pop()
  if (last?.quiz != null && last.quiz < r.quiz_low) return { status: 'watch', reason: `Scored ${last.quiz}% on chapter ${last.n}`, chapter: last.n }
  if (last?.mins && usual[last.n] && last.mins >= usual[last.n] * r.slow_times) return { status: 'watch', reason: `Chapter ${last.n} took much longer than usual`, chapter: last.n }
  return null
}

// Where people slow down as a group: the chapter most of the people who reached it spent the limit or longer on.
export function groupStuck(people, rules, now = new Date()) {
  const r = pathRules(rules)
  let best = null
  for (let n = 1; n <= CHAPTERS; n++) {
    const on = people.map(p => (p.course?.list || []).find(c => c.n === n)).filter(c => c?.start).map(c => daysOn(c, now))
    const slow = on.filter(d => d >= r.chapter_watch).length
    if (on.length >= 3 && slow * 2 > on.length && (!best || slow > best.slow)) best = { chapter: n, slow, of: on.length }
  }
  return best
}

// Quiet while studying: one email to them first, then the leaders are told. A person decides what happens next.
export function quietState(p, rules, now = new Date()) {
  const r = pathRules(rules)
  const last = p.course?.at || p.dates?.course_start
  if (p.step !== 'studying' || !last) return null
  const h = (+now - +toDate(last)) / 3600000
  return h >= r.quiet_leader ? 'leader' : h >= r.quiet_nudge ? 'nudge' : null
}

// ── The countdown and the pace ─────────────────────────────────────────────────────────────────────────────────────
export function courseDay(p, rules, now = new Date()) {
  const r = pathRules(rules)
  const n = daysSince(p.dates?.course_start, now)
  return n == null || n < 0 ? null : { day: n, of: r.course_days, left: r.course_days - n }
}
export function paceLine(p, rules, now = new Date()) {
  const d = courseDay(p, rules, now)
  if (!d) return null
  const left = CHAPTERS - chaptersDone(p.course)
  if (left === 0) return 'All 12 chapters done. The course exam is next.'
  if (d.left <= 1) return `${chapters(left)} left. Talk to your leader today about your test date.`
  const per = Math.ceil(left / (d.left - 1)) // the last day is for the course exam and booking
  return per === 1 ? 'One chapter a day gets you to your test on time.' : `${per} chapters a day gets you to your test on time.`
}
// The big line on top of the page: { n, text } or null once nothing is counting down.
export function countdown(p, rules, now = new Date()) {
  const d = p.dates || {}
  const exam = examDay(p)
  if (exam) {
    const n = -daysSince(exam, now)
    if (n > 0) return { n, text: `${n === 1 ? 'day' : 'days'} to your test`, sub: dayTime(exam) }
    return n === 0 ? { n: null, text: 'Your test is today', sub: dayTime(exam) } : null
  }
  if (p.step !== 'studying' || d.exam_result) return null
  const c = courseDay(p, rules, now)
  if (!c) return null
  if (c.left > 0) return { n: c.left, text: `${c.left === 1 ? 'day' : 'days'} to book your test`, sub: `Day ${c.day} of ${c.of}` }
  return { n: null, text: 'Book your test today', sub: `Day ${c.day}. The goal was day ${c.of}.` }
}
export function dayTime(v) {
  const t = /T\d{2}:\d{2}/.test(String(v)) ? `, ${toDate(v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : ''
  return `${dayDate(v)}${t}`
}

// ── The path, in the recruit's words ───────────────────────────────────────────────────────────────────────────────
// who: 'you' taps it done, 'leader' is the leader's part. up = they can add a file. tk = the Tracker's own checklist item it
// settles, in the same order as there (CHECKLIST; src/p1276.test.js). daily, side and optional never hold up the step after them:
// daily = goes on for weeks · side = a leader's form that has to be in before the end · optional = never asked for twice.
// P1300: need = what the team fills in once (need1300.js) · eterna = only for a team that has Eterna (rules.eterna === false hides it).
// P1301: also = a second page for the same step. Eterna’s form and the carrier contracts have no page of their own, so they say which email they come in.
export const STAGES = [
  ['start', 'Get set'], ['course', 'The course'], ['test', 'The state test'], ['license', 'Your license'],
  ['join', 'Join the team'], ['train', 'Training'], ['calls', 'Taking calls'],
]
export const PATH = [
  { key: 'info', stage: 'start', label: 'Your info', does: 'Fill it in once. We use it for the rest.', button: 'Add my info' },
  { key: 'new_email', stage: 'start', label: 'A new email just for insurance', does: 'Something like your.name.vtr@gmail.com', button: 'Add my new email', also: [{ link: 'https://accounts.google.com/signup', word: 'Make one at Gmail' }] },
  { key: 'course_start', tk: 'course_start', stage: 'start', label: 'Start the course', does: 'It’s online, at XCEL.', button: 'I started the course', need: 'course_start' },
  { key: 'chapters', stage: 'course', label: '12 chapters', does: 'One a day. Today asks how each one went.' },
  { key: 'course_exam', stage: 'course', label: 'Course exam and certificate', does: 'Save the certificate. You can add it here.', button: 'I passed the course exam', up: 'Certificate' },
  { key: 'exam_booked', tk: 'exam_booked', stage: 'test', label: 'Book your state test', does: 'Book it by the end of week 2. That’s the team rule.', button: 'I booked my test', date: true, up: 'Test confirmation' },
  { key: 'fingerprints_booked', tk: 'fingerprints_booked', stage: 'test', label: 'Book fingerprints', does: 'The same day as your test, if you can.', button: 'I booked them', date: true, when: 'fingerprints' },
  { key: 'exam_passed', tk: 'exam_passed', stage: 'test', label: 'Pass the state test', does: 'What you paid covers only the test. Your license is a second payment, after you pass.' },
  { key: 'license', tk: 'license', stage: 'license', label: 'Buy your state license', does: 'This is a second payment, to your state. Save the receipt and add it here.', button: 'I bought it', up: 'License receipt', link: NIPR, linkWord: 'NIPR' },
  { key: 'fingerprints_done', tk: 'fingerprints_done', stage: 'license', label: 'Get your fingerprints done', does: 'Your license waits on these.', button: 'They’re done', when: 'fingerprints' },
  { key: 'npn_issued', tk: 'npn_issued', stage: 'license', label: 'Your license comes back', does: 'Usually up to 3 business days. Then you have an NPN, your agent number.', button: 'Add my NPN' },
  { key: 'eo', stage: 'license', label: 'E&O insurance', does: 'Covers you if a client says you made a mistake. Pick newly licensed if you’ve had your license less than 2 years. Save the certificate, you need it for your contracts.', button: 'I have it', up: 'E&O certificate', link: 'https://www.napa-benefits.org/errors-and-omissions-insurance#agent-life-and-health', linkWord: 'NAPA' },
  { key: 'aml', stage: 'license', label: 'AML training', does: 'A short online class every agent takes, about $15 at WebCE. Pick one made for insurance. Save the certificate, you need it for your contracts.', button: 'I finished it', up: 'AML certificate', link: 'https://www.webce.com/catalog/courses/aml-training/aml-training/aml-training', linkWord: 'WebCE' },
  { key: 'profile', stage: 'join', label: 'Finish your profile', does: 'Address, past carriers and when you can start.', button: 'Finish my profile' },
  { key: 'before', stage: 'join', label: 'Your last agency', does: 'So we know which carriers you already have.', button: 'Answer it', when: 'licensed' },
  { key: 'groups', stage: 'join', label: 'Join Discord and WhatsApp', does: 'Where the team talks every day.', button: 'I joined both', need: 'groups' },
  { key: 'eterna', tk: 'eterna', stage: 'join', label: 'We start your carrier contracts', does: 'Eterna is the company that holds them.', who: 'leader' },
  { key: 'eterna_form', tk: 'eterna_form', stage: 'join', label: 'Fill in Eterna’s form', does: 'Eterna emails you a link. Look in spam too. Have these ready: driver’s license, a deposit form or voided check, your E&O and AML certificates. They go on Eterna’s page, never here.', button: 'I filled it in', eterna: true },
  { key: 'eterna_sign', tk: 'eterna_sign', stage: 'join', label: 'Sign Eterna’s agreement', does: 'It comes by email from DocuSign, right after the form. Look in spam too. Only you can sign it.', button: 'I signed it', eterna: true },
  { key: 'vtr', tk: 'vtr', stage: 'join', label: 'We register you with VTR', does: 'VTR is our bigger team. Their welcome email often lands in spam, so look there too.', who: 'leader', side: true, eterna: true },
  { key: 'contracts', stage: 'join', label: 'Sign your carrier contracts', does: 'They come by email, from Eterna and SureLC. Only you can sign them. Your Social Security number and bank info go there, never here.', button: 'I signed them all' },
  { key: 'old_contracts', stage: 'join', label: 'End your old contracts', does: 'You have 30 days to end them and send the proof.', button: 'I ended them', when: 'past', link: 'https://signoff.eternaops.com/termination', linkWord: 'the form' },
  { key: 'lessons', tk: 'prework', stage: 'train', label: 'Do the Academy lessons', does: 'Online lessons. The expectations and the exam come right after them.', button: 'I finished them', link: 'https://academy.eternaops.com', linkWord: 'the Academy', eterna: true },
  { key: 'expectations', tk: 'expectations', stage: 'train', label: 'Sign the expectations', does: 'What we expect, and what you can expect from us. It’s in the Academy, after the lessons.', button: 'I signed it', link: 'https://academy.eternaops.com', linkWord: 'the Academy', eterna: true },
  { key: 'carrier_proof', tk: 'carrier_proof', stage: 'train', label: 'Show proof of your carrier contracts', does: 'Upload it in the Academy. It asks for this before the exam.', button: 'I sent it', link: 'https://academy.eternaops.com', linkWord: 'the Academy', eterna: true },
  { key: 'academy', tk: 'academy_exam', stage: 'train', label: 'Pass the Academy exam, 80% or better', does: 'It comes after every lesson. Save the certificate and add it here.', button: 'I passed', up: 'Academy certificate', link: 'https://academy.eternaops.com', linkWord: 'the Academy', eterna: true },
  { key: 'roleplay', tk: 'roleplay', stage: 'train', label: 'Daily live training and roleplay', does: 'With the agents taking calls now.', who: 'leader', daily: true, need: 'roleplay' },
  { key: 'dialpad', tk: 'crm', stage: 'train', label: 'Get Dialpad', does: 'Your phone line. Ask for it with your Eterna sign-in.', button: 'I have it', book: { link: 'https://portal.goeterna.com/home', word: 'Ask for Dialpad' }, eterna: true },
  { key: 'upline', tk: 'upline', stage: 'train', label: 'Your leader sends Eterna your form', does: 'It goes in the day you pass the Academy exam, and it opens orientation for you.', who: 'leader', eterna: true },
  { key: 'orientation', tk: 'orientation', stage: 'train', label: 'New agent orientation', does: ORIENT_SIGN_UP, button: 'I’m signed up', date: true, session: 'orientation', book: { link: 'https://signoff.eternaops.com/orientation', word: 'Sign up' }, eterna: true },
  { key: 'states', stage: 'train', label: 'Get your states', does: 'More states means more people you can help.', button: 'I bought my states', picks: true, link: NIPR, linkWord: 'NIPR' },
  { key: 'state_proof', tk: 'state_proof', stage: 'train', label: 'Send your state proof', does: 'The official NIPR receipt, not a payment receipt like Klarna’s.', button: 'I sent it', up: 'NIPR receipt', picks: true, link: 'https://signoff.eternaops.com/stateproof', linkWord: 'the form', eterna: true },
  { key: 'mocks', tk: 'mocks', stage: 'train', label: 'Pass 8 practice calls', does: 'Practice until it feels easy.', who: 'leader', need: 'mocks' },
  { key: 'recordings', stage: 'train', label: '6 practice recordings', does: 'Record yourself doing each one. Audio is fine.', recs: true, eterna: true },
  { key: 'sign_off', or: 'signoff', stage: 'train', label: 'New Agent Sign Off', does: 'Add your 6 recordings to the form and pick one live session: Monday 9:30 AM or Friday 12 PM ET.', button: 'I’m signed up', date: true, session: 'signoff', book: { link: 'https://signoff.eternaops.com/orientation', word: 'Sign up' }, eterna: true, need: 'sign_off' },
  { key: 'headshot', stage: 'train', label: 'Send a headshot', does: 'A clear photo of your face. Add it here, or tap I sent it. It never holds you up.', button: 'I sent it', optional: true, up: 'Headshot', need: 'headshot' },
  { key: 'cleared', tk: 'cleared', stage: 'calls', label: 'Your leader clears you for calls', does: 'It’s the last one. Your agent portal opens after it.', who: 'leader' },
]
const free = i => i.daily || i.side || i.optional
export const LEADER_FORM = 'Your leader sends one form first.'

// Eterna's New Agent Sign Off, from its own form (signoff.eternaops.com/orientation, read Dec 23, 2026). The recordings go to
// that form, never into Ohvara; here they only tick what's recorded.
export const RECORDINGS = [
  ['script', 'The full script, start to finish'], ['ssn', 'They don’t want to give their Social Security number'], ['bank', 'They don’t want to give their bank info'],
  ['think', '“I need to think about it”'], ['family', '“I need to talk to my spouse or kids”'], ['paper', '“Send me paperwork first”'],
]
export const recsDone = p => RECORDINGS.filter(([k]) => p.done?.[`rec_${k}`]).length
// at: weekday, hour, minute, New York time. on = hours it can still be picked after it starts: orientation runs Monday to Thursday,
// and someone who signed up in time may only tell us on the Wednesday.
const SESSIONS = { signoff: { at: [[1, 9, 30], [5, 12, 0]], on: 0 }, orientation: { at: [ORIENTATION.start], on: 75 } }
const wall = (d, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]))
// The next few, as the recruit's own clock ("2026-12-28T08:30") with New York's time in the words. A leader picking one for them
// gives the recruit's zone and name.
export const signOffSessions = (now, tz, n) => liveSessions('signoff', now, tz, n)
export function liveSessions(kind, now = new Date(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone, n = 6, who = 'you') {
  const out = [], { at: list, on } = SESSIONS[kind]
  for (let i = -Math.ceil(on / 24); out.length < n && i < 60; i++) {
    const t = wall(new Date(+now + i * 86400000), 'America/New_York')
    const hit = list.find(([w]) => new Date(Date.UTC(+t.year, t.month - 1, +t.day)).getUTCDay() === w); if (!hit) continue
    const guess = Date.UTC(+t.year, t.month - 1, +t.day, hit[1], hit[2]) // read as UTC, then moved by New York's distance from it that day
    const g = wall(new Date(guess), 'America/New_York'), at = new Date(guess + (guess - Date.UTC(+g.year, g.month - 1, +g.day, +g.hour, +g.minute)))
    if (+at + on * 3600000 <= +now) continue
    const l = wall(at, tz), value = `${l.year}-${l.month}-${l.day}T${l.hour}:${l.minute}`, say = (z, o) => at.toLocaleString('en-US', { timeZone: z, ...o })
    const et = say('America/New_York', { hour: 'numeric', minute: '2-digit' }), own = say(tz, { hour: 'numeric', minute: '2-digit' })
    out.push({ value, label: `${say('America/New_York', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')}, ${et} ET${own === et ? '' : ` (${own} for ${who})`}` })
  }
  return out
}

// Steps from an earlier Tracker step count as done, like on the Tracker: nobody already contracting sees the course.
const LAST = { start: 'studying', course: 'studying', test: 'exam', license: 'npn', join: 'contracting', train: 'signoff', calls: 'signoff' }
const ASK_ANYWAY = ['info', 'new_email', 'npn_issued', 'eo', 'aml', 'profile', 'groups'] // a later step doesn't prove these
// P1301: and Eterna itself still waits for it = it isn't behind them, whatever step the list says.
const settled = (p, i) => !ASK_ANYWAY.includes(i.key) && !eternaSaysNo(p, i.tk || i.key) && stepIndex(p.step) > stepIndex(i.key === 'fingerprints_booked' ? 'passed' : LAST[i.stage])
export const hasNpn = p => !!(p.npn || p.info?.npn)
// Licensed before they came, moved on by a leader, or ticked without it: nothing is on its way, we just don't have the number.
// Their contracts need it.
export const askNpn = p => !hasNpn(p) && (p.path === 'licensed' || !!isItemDone(p, 'npn_issued') || stepIndex(p.step) > stepIndex('npn'))
const PRINTS = ['fingerprints_booked', 'fingerprints_done']
const stateName = st => US_STATES.find(s => s.code === st)?.name || ''
// ── Two payments (P1276) ──
// The test company gets one for the test. The state gets the other, for the license, after they pass (three states: before).
export function licenseCost(st) {
  const x = STATES[st], f = x?.fee, name = st === 'DC' ? st : stateName(st), usd = n => `$${n.toLocaleString('en-US')}`
  if (!f) return { does: 'This is a second payment, to your state.' }
  const more = f.prints ? `, plus ${usd(f.prints)} for fingerprints` : ''
  const does = f.test ? `You pay ${name} for both here: ${usd(f.amount)} for the license and ${usd(f.test)} for the test.`
    : !f.amount ? `${name} doesn’t charge for the license.`
      : x.first ? `This one goes to the state: ${usd(f.amount)}${more}. The test is a second payment.` : `This is a second payment, to the state: ${usd(f.amount)} in ${name}${more}.`
  return { does: [does, f.note, x.apply ? '' : 'NIPR adds its own fee.'].filter(Boolean).join(' '),
    src: { word: `From ${/(^|\.)nipr\.com$/.test(new URL(f.src).hostname) ? 'NIPR' : `${name}’s own page`}, read ${toDate(f.on).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`, link: f.src } }
}
// Where the state lets them test before the course is done, a date can be picked on day one, for right after the two weeks.
export const bookEarly = p => !!STATES[p.st]?.early && p.step === 'studying' && !p.done?.course_exam && !failedExam(p) && !examDay(p)
// The state's own words on a step: who, where to book, the code. ask = what to ask the leader when it isn't confirmed.
function stateStep(p, i) {
  const x = STATES[p.st] || {}, name = stateName(p.st) || 'your state', lead = p.leader || 'your leader'
  if (i.key === 'exam_booked') return x.test?.who ? { does: [`${name} uses ${x.test.who}.`, bookEarly(p) && !(daysSince(p.dates?.course_start) >= PATH_RULES.course_days) ? 'Pick a date for right after week 2.' : 'Book it by the end of week 2. That’s the team rule.', x.fee?.test ? 'You already paid for it with your application.' : 'You pay them yourself, and that covers only the test.', x.test.note].filter(Boolean).join(' '), ...(x.test.book ? { book: { link: x.test.book, word: 'Book it' } } : { ask: `Ask ${lead} where to book it.` }) } : { ask: `Ask ${lead} who runs the test in ${name}.` }
  if (i.key === 'exam_passed') return x.first ? { does: x.fee?.test ? 'You paid for the test and the license when you applied.' : 'You already applied for your license, so it starts moving when you pass.' } : null
  if (i.key === 'license') {
    const cost = licenseCost(p.st), wait = !!x.again && !p.done?.exam_passed && stepIndex(p.step) < stepIndex('passed')
    return { ...(x.first ? { label: 'Apply for your state license', button: 'I applied' } : null), ...(x.apply ? { link: x.apply.link, linkWord: x.apply.who } : null), ...(cost.src ? { src: cost.src } : null), ...(wait ? { closed: true } : null),
      does: [x.first && `${name} wants this before your test.`, wait && `Wait until you pass. ${name} makes you pay again if you apply before that.`, x.applyIn && `Wait ${x.applyIn.wait} after you pass, so your result can reach the state.`, cost.does, 'Have your Social Security number and a card ready. They go on that page, never here. Save the receipt and add it here.', x.report?.text].filter(Boolean).join(' ') }
  }
  if (i.key !== 'fingerprints_booked') return i.key === 'fingerprints_done' && x.fp?.need && x.fp.link && !x.fp.how ? { link: x.fp.link, linkWord: x.fp.who || 'booking' } : null
  if (x.fp?.need == null) return { label: 'Fingerprints, if you need them', does: 'Some states ask for them.', ask: `Ask ${lead} if ${name} needs them.`, skip: true }
  return { does: [x.fp.who ? `${x.fp.who} takes them.` : '', x.fp.when || 'The same day as your test, if you can.'].filter(Boolean).join(' '), code: x.fp.code || null, codeNote: x.fp.codeNote || null, ...(x.fp.link ? { book: { link: x.fp.link, word: x.fp.how ? 'See how' : 'Book it' } } : { ask: `Ask ${lead} where to book them.` }) }
}
// P1300: a step that waits for somebody else right now, in the words their page says. It's skipped until then, so training goes on
// while the carriers take their weeks. has = is that other step done?
export function waitsOn(p, i, rules, has = k => !!isItemDone(p, PATH.find(x => x.key === k)?.tk || k)) {
  if (i.key === 'contracts') { const s = contractState(p, rules); return s === 'soon' ? 'Nothing to sign yet. Each carrier shows up here when it’s ready for you.' : s === 'hand' && rules?.eterna !== false ? lookingAt(p) : '' }
  if (i.key === 'carrier_proof') return anyReady(p, rules) ? '' : 'It opens when your first carrier says yes.'
  if (i.key === 'academy') return has('carrier_proof') || anyReady(p, rules) ? '' : 'The Academy asks for proof of a carrier contract first.'
  if (i.key === 'upline') return has('academy') ? '' : i.does
  return i.closed && i.key === 'orientation' ? i.does : ''
}
const NO_SSN = 'Your Social Security number and bank info go there, never here.'
// P1301: what Eterna shows right now about its form, its agreement and the carriers they had before. lead = who can send something again.
function eternaWords(p, i, lead) {
  const st = p.packet?.st || '', n = p.packet?.outside
  if (i.key === 'eterna_form') return /^Awaiting /.test(st) ? { does: `You started it. Eterna still waits for one part: ${st.slice(9).toLowerCase()}. Open the link in their email again and go through to the end. It goes on Eterna’s page, never here.` } : null
  if (i.key === 'eterna_sign') return st === 'DocuSign Failed' ? { does: `DocuSign couldn’t send it. Ask ${lead} to send it again from Eterna.` } : st === 'DocuSign Generating' ? { does: 'Eterna is getting it ready. It comes by email from DocuSign, so look in spam too. Only you can sign it.' } : null
  return i.key === 'old_contracts' && n ? { does: `Eterna shows ${n} ${n === 1 ? 'carrier' : 'carriers'} at your last agency. ${i.does}` } : null
}
export function pathItems(p, rules) {
  const licensed = p.path === 'licensed', lead = p.leader || 'your leader', eterna = rules?.eterna !== false
  const done = p.done || {}, st = statesOf(p, rules)
  const own = i => (i.key === 'contracts' ? contractsSigned(p, rules) : i.key === 'chapters' ? chaptersDone(p.course) === CHAPTERS : i.recs ? recsDone(p) === RECORDINGS.length || !!done.sign_off || !!isItemDone(p, 'signoff') : i.key === 'states' ? st.done
    : i.key === 'course_start' ? !!done.course_start : i.key === 'npn_issued' ? hasNpn(p) : [i.key, i.tk, i.or].some(k => k && isItemDone(p, k)))
  // What only this person can say about a step.
  const words = i => (i.key === 'states' ? { label: `Get your first ${st.now} states`, does: `${st.now} to start, ${st.later} within 30 days. ${i.does}`, from: st.from, ...(eterna ? { also: [{ link: 'https://licensing.eternaops.com/', word: 'Pay for them over time' }] } : null) }
    : i.key === 'aml' && (p.before?.had || p.past_carriers) ? { also: [{ link: 'https://aml.surancebay.com/', word: 'I already have a SureLC account' }] }
    : i.key === 'orientation' && !isItemDone(p, 'upline') ? { does: `${LEADER_FORM} ${i.does.replace('Sign up', 'Then sign up')}`, closed: true }
      : i.key === 'npn_issued' && licensed ? { label: 'Your license number and states', does: 'Your license number is called an NPN, and it’s on your license. We need it to start your contracts.', button: 'Add them', pair: true }
        : i.key === 'npn_issued' && askNpn(p) ? { label: 'Add your NPN', does: 'It’s your agent number, on your license. We need it to start your contracts.' }
          : i.key === 'contracts' ? inEterna(p) ? { list: true, button: null, does: `Each one comes by email${eterna ? ', from Eterna or SureLC' : ''}. Only you can sign it. ${NO_SSN}` } : eterna ? null : { does: `They come by email. Only you can sign them. ${NO_SSN}` }
            : i.key === 'eterna' && !eterna ? { own: true, does: `${lead} sets them up. Then they come to you by email.` }
              : i.key === 'old_contracts' && !eterna ? { link: null, linkWord: null }
              : ['eterna_form', 'eterna_sign', 'old_contracts'].includes(i.key) ? eternaWords(p, i, lead)
                : i.key === 'cleared' && p.way ? { does: 'It’s the last one before your first call.' }
                : i.key === 'lessons' ? { does: `${i.does} It opens once your contracts are started. If it doesn’t let you in, ask ${lead}.` } : null)
  const mine = PATH.filter(i => !(licensed && ['course', 'test', 'license'].includes(i.stage) && !['npn_issued', 'eo', 'aml'].includes(i.key)) && !(licensed && i.key === 'course_start'))
    .filter(i => (i.when === 'fingerprints' ? p.fingerprints !== false : i.when === 'past' ? !!p.past_carriers || p.packet?.outside > 0 : i.when === 'licensed' ? licensed : true) && (eterna || !i.eterna))
    .map(i => {
      const mail = i.key === 'new_email' && insuranceMail(p.name || 'your name', eterna), need = i.need ? needsFor(i.need, rules) : null
      const x = { ...i, ...(mail ? { does: `Something like ${mail}` } : null), ...words(i), ...stateStep(p, i), done: own(i) || settled(p, i) }, why = x.done ? '' : whyOpen(p, i.tk || i.key, rules)
      if (why) x.why = why // P1301: open again, and one plain line says so
      return need ? { ...x, does: [x.does, need.say].filter(Boolean).join(' '), links: need.links, asks: need.asks, later: need.later } : x
    })
  const has = k => { const i = mine.find(x => x.key === k); return !i || i.done }
  const held = mine.map(i => { const w = i.done ? '' : waitsOn(p, i, rules, has); return w ? { ...i, waits: w, does: w, closed: true } : i })
  // P1300: somebody who came with a license starts with its number and states, then where they were before. The rest is the same list.
  const list = !licensed ? held : [...FIRST.map(k => held.find(i => i.key === k)).filter(Boolean).map(i => ({ ...i, stage: 'start' })), ...held.filter(i => !FIRST.includes(i.key)).map(i => (i.stage === 'license' ? { ...i, stage: 'join' } : i))]
  // The state's own order. first = apply for the license before the test. after = fingerprints wait for the test, or for the application.
  const move = (key, after, before = false) => { const i = list.findIndex(x => x.key === key), t = list.find(x => x.key === after); if (i < 0 || !t) return; const [x] = list.splice(i, 1); list.splice(list.indexOf(t) + (before ? 0 : 1), 0, { ...x, stage: before || after === 'license' ? t.stage : 'license' }) }
  const x = STATES[p.st]
  if (x?.first) move('license', 'exam_booked', true)
  if (x?.fp?.after) move(PRINTS[0], x.fp.after === 'test' ? 'exam_passed' : 'license')
  return list
}
const FIRST = ['npn_issued', 'before', 'info', 'new_email']
// "nora.walker.vtr@gmail.com": what the new insurance email could look like. VTR goes with Eterna.
export const insuranceMail = (name, vtr = true) => { const n = String(name || '').toLowerCase().replace(/[^a-z ]/g, '').trim().split(/ +/).filter(Boolean).join('.'); return n ? `${n}.${vtr ? 'vtr' : 'insurance'}@gmail.com` : '' }
export function pathView(p, rules) {
  const items = pathItems(p, rules)
  // A failed test: the retake is the next step, whatever else is open.
  const retake = failedExam(p) && items.some(i => i.key === 'exam_booked') // (somebody licensed has no test to take again)
  // The first open step that holds things up. A leader's side form comes up only when it's all that's left before they're cleared.
  // What waits for a carrier is passed over, and comes up when there's nothing else to do (P1300).
  const go = items.findIndex(i => !i.done && !free(i) && !i.waits), any = items.findIndex(i => !i.done && !free(i))
  const must = go >= 0 && items[go].key !== 'cleared' ? go : any, side = items.findIndex(i => !i.done && i.side)
  const open = side >= 0 && (must < 0 || items[must].key === 'cleared') ? side : must
  const at = retake ? items.findIndex(i => i.key === 'exam_booked') : open // nothing left that counts = every step done, whatever goes on for weeks
  const name = stateName(p.st), wait = STATES[p.st]?.retake?.wait
  const next = at < 0 ? null : retake ? { ...items[at], done: false, label: p.dates.retake_at ? 'Your new test date is set' : 'Book your new test date', does: wait ? `${name}: ${wait}` : '', ask: [wait ? '' : `Ask ${p.leader || 'your leader'} when you can test again.`, items[at].ask].filter(Boolean).join(' ') || undefined, button: 'I booked my new date' } : items[at]
  const list = items.map((i, n) => ({ ...i, ...(retake && n === at ? next : null), state: i.done && !(retake && n === at) ? 'done' : n === at ? 'now' : 'later' }))
  const stages = STAGES.map(([key, label]) => {
    const own = list.filter(i => i.stage === key), count = own.filter(i => !free(i))
    const isNow = own.some(i => i.state === 'now'), going = !isNow && count.some(i => i.waits) && count.every(i => i.state === 'done' || i.waits) // going = only a carrier can finish it
    return { key, label, items: own, done: count.filter(i => i.state === 'done').length, of: count.length, state: isNow ? 'now' : count.every(i => i.state === 'done') ? 'done' : going ? 'going' : 'later' }
  }).filter(s => s.items.length)
  // "Step 2 of 7": the stage they're in, never a count of every small thing.
  const n = stages.findIndex(s => s.state === 'now')
  return { next: at < 0 ? null : { ...next, state: 'now' }, stages, step: n < 0 ? null : { n: n + 1, of: stages.length, label: stages[n].label } }
}

// The question that goes to the recruit first: how did the test go? From 3 hours after it starts.
export function testQuestion(p, now = new Date()) {
  const at = examDay(p)
  if (!at || p.dates?.said_result) return null
  return +now >= +toDate(at) + 3 * 3600000 ? { at, text: 'How did the test go?' } : null
}

// ── The board: first name, last initial, chapter. Nobody is shown as behind or failing. ────────────────────────────
export function board(people, me) {
  // others arrive from the server as { id, name: 'Alana P.', done }, already cut down to that
  return people.filter(p => p.done >= 0 || (p.step === 'studying' && p.course?.list?.length && !p.dates?.exam_result))
    .map(p => { if (p.done >= 0) return { id: p.id, name: p.name, done: p.done, me: false }; const [f, ...l] = String(p.name).trim().split(/\s+/); return { id: p.id, name: l.length ? `${f} ${l[l.length - 1][0]}.` : f, done: chaptersDone(p.course), me: p.id === me } })
    .sort((a, b) => b.done - a.done || a.name.localeCompare(b.name))
    .map((r, i, all) => ({ ...r, place: all.findIndex(x => x.done === r.done) + 1 }))
}

// ── The one form ───────────────────────────────────────────────────────────────────────────────────────────────────
// Never asked, never stored: Social Security number, birth date, bank details, license photos, passwords.
// Each one is its own field, so other forms can be filled from it later without cutting anything apart.
export const FORM = [
  ['first', 'First name', 'As it’s on your ID'], ['last', 'Last name'], ['email', 'Insurance email'], ['phone', 'Cell phone'], ['street', 'Street address'], ['city', 'City'], ['state', 'State you live in'], ['zip', 'ZIP code'],
  ['npn', 'NPN', 'Add it when you have it'], ['past', 'Past carriers', 'Leave blank if none'], ['start', 'When you can start'],
]
export const fullName = (i, or = '') => [i?.first, i?.last].filter(Boolean).join(' ') || or
export const splitName = n => { const [first = '', ...rest] = String(n || '').trim().split(/\s+/); return { first, last: rest.join(' ') } }
export const NEVER = ['Social Security number', 'birth date', 'bank details', 'license photos', 'passwords']
// The leader's Eterna invite, in the order its form asks. from: 'recruit' | 'leader'
export const ETERNA_ORDER = [['first', 'First name'], ['last', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['npn', 'NPN'], ['state', 'State'], ['upline', 'Upline', 'leader'], ['program', 'Program', 'leader'], ['referral', 'Referral', 'leader'], ['debt', 'Carrier debt', 'leader'], ['concerns', 'Concerns', 'leader']]
// info is null from the server until they agree to share it.
// The invite form for one person, ready to copy: me = the leader who fills it in.
export const eternaForm = (p, me) => eternaRows(p.info, { upline: me, program: p.program || 'Spark', ...p.leader_info })
export const eternaRows = (info, mine) => ETERNA_ORDER.map(([k, label, from]) => ({ key: k, label, from: from || 'recruit', value: (from ? mine : info)?.[k] || '' }))

// VTR's own form for a brand-new agent, from what we know. The two that are the leader's stay open.
export const VTR_FORM = 'https://vtrcontracting.netlify.app'
export const vtrRows = p => {
  const i = p.info || {}, npn = p.npn || i.npn || '', old = (p.before?.carriers || []).filter(c => c.number).map(c => `${c.name} ${c.number}`).join(', ')
  return [{ key: 'name', label: 'Name', value: fullName(i, p.name) }, { key: 'npn', label: 'NPN', value: npn }, { key: 'email', label: 'VTR email', value: i.email || '' },
    { key: 'states', label: 'States', value: (p.states?.length ? p.states : [p.st].filter(Boolean)).join(', ') }, { key: 'numbers', label: 'Old writing numbers', value: old || (p.before && !p.before.covered ? 'None' : '') },
    { key: 'approval', label: 'Manager approval', from: 'leader', value: '' }, { key: 'training', label: 'Training date', from: 'leader', value: '', hint: 'You pick it, at least 7 days from now' }]
}

// ── Their last agency, for someone who already has a license ──
export const FILE_KINDS = ['Certificate', 'Test confirmation', 'License receipt', 'NIPR receipt', 'E&O certificate', 'AML certificate', 'Academy certificate', 'Headshot', 'Other']
export const TERMINATION = 'https://signoff.eternaops.com/termination'
export const RELEASE = [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']]
export const releaseWord = b => ({ yes: 'Can get a release', no: 'Can’t get a release', unsure: 'Not sure about a release' }[b?.release] || '')
const MONTH = { month: 'long', year: 'numeric' }
// When they last sent a carrier business: a real month, so it doesn't go stale like "3 months ago" would.
export const lastMonths = (now = new Date()) => [...Array.from({ length: 24 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return { value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString('en-US', MONTH) } }),
  { value: 'older', label: 'Over 2 years ago' }, { value: 'never', label: 'Never sent any' }, { value: 'unsure', label: 'I don’t remember' }]
export const lastWord = v => ({ older: 'over 2 years ago', never: 'never sent any', unsure: 'not sure when' }[v] || (/^\d{4}-\d{2}$/.test(v || '') ? new Date(+v.slice(0, 4), +v.slice(5) - 1, 1).toLocaleDateString('en-US', MONTH) : ''))
export const oldContracts = b => !!b?.had && b.release !== 'yes' && (b.carriers || []).length > 0

// Quincy's message for the VTR group, exactly as he wrote it.
// Filled in from what we know; they read it over before it's pasted.
export const groupMessage = p => completeMessage({ name: [p.info?.first, p.info?.last].filter(Boolean).join(' ') || p.name, states: p.states?.length ? p.states : [p.st].filter(Boolean), npn: p.npn || p.info?.npn || '', surelc: gotSureLC(p) })
// It shows from the moment only the leader's own clearing is left.
export const messageReady = (p, rules) => rules?.eterna !== false && missingFor(p, rules).every(m => m.key === 'cleared') // it's for the VTR group
export function completeMessage({ name, states = [], npn, surelc }) {
  return ['Onboarding complete:', `Full Name: ${name}`, `State(s): ${states.join(', ')}`, `NPN: ${npn}`, 'All 4 forms submitted + NIPR uploaded', `SureLC email: ${surelc ? 'Received' : 'Not received'}`].join('\n')
}

// ── The state test ─────────────────────────────────────────────────────────────────────────────────────────────────
// Who runs the test, fingerprints and the wait after a fail, all states: states1234.js, each with its source and date.
// bring: only from that state's own test handbook; a state without one gets "check your confirmation email".
const TWO_IDS = ['A government photo ID with your signature', 'A second ID with your signature, like a debit card', 'Both names have to match your booking, and neither can be expired']
const BRING = { TX: TWO_IDS, GA: TWO_IDS, FL: ['A government photo ID with your signature', 'The name has to match your booking, and it can’t be expired'] }
// What the page and the emails need from the state. Not confirmed = undefined, and the page says "ask your leader".
export const stateCode = p => US_STATES.find(s => s.name === p.info?.state)?.code || p.st || null
export const forState = me => { const st = stateCode(me); return { ...me, st, fingerprints: me.done?.no_fingerprints ? false : STATES[st]?.fp?.need ?? undefined } }
// The one form's own words for sharing, kept with their answer.
// P1300: a team without Eterna has no Eterna and no VTR to share with, so those two aren't on the screen or in what's kept.
export const agreeWords = (team, eterna = true) => `Who gets this: Your leaders at ${team}, to help you.${eterna ? ' Eterna, to set up your carrier contracts. VTR, our bigger team, to register you.' : ''} Yes, share my info with them to get me set up.`
// A line shows only once it has an amount Brayden has checked; until then the whole card stays away.
export const COSTS = [
  { label: 'Course' }, { label: 'State test', sub: 'You pay this one' }, { label: 'State license and fingerprints', sub: 'Depends on your state' }, { label: 'Your first states', sub: 'After you’re licensed' },
]
export const shownCosts = costs => (costs || []).filter(c => c.amount)
// The same facts on the leader's list. No confirmed link = no link.
export const examLink = st => { const t = STATES[st]?.test; return t?.who ? { hint: `${st} uses ${t.who}`, link: t.book || null, linkWord: t.who } : { hint: null, link: null, linkWord: null } }
export const printsLink = st => { const f = STATES[st]?.fp; return f?.need ? { hint: [f.who, f.code && `code ${f.code}`].filter(Boolean).join(', ') || null, link: f.link || null, linkWord: f.who } : f?.need === false ? { hint: `${st} doesn’t ask for them`, link: null, linkWord: null } : { hint: null, link: null, linkWord: null } }
// The recruit's page, folded onto their Tracker row (team_tracker's paths). People without a page are left alone.
// P1246: a team with the portal on: everyone who isn't an agent yet has one, sent or not. own_done = the steps only the portal keeps.
// foldPath = one of them, for a row the server hands back after a change.
export function foldPath(p, d) {
  if (!d?.paths) return p
  const { own_done = null, ...x } = d.paths[p.id] || {}
  const all = { ...p, ...x, ...(own_done ? { done: { ...own_done, ...p.done } } : null), portal: !p.agent_id, ...(d.forms?.people?.[p.id] ? { forms: d.forms.people[p.id] } : null) } // P1239
  return all.portal || all.way ? forState(all) : all
}
export const withPaths = d => (d?.paths ? { ...d, people: (d.people || []).map(p => foldPath(p, d)) } : d)
export const testCompany = st => STATES[st]?.test?.who || null
export const bringList = st => (BRING[st] ? [...BRING[st], 'Get there 30 minutes early'] : ['Check your test confirmation email for what ID to bring'])

// ── What leaders see ───────────────────────────────────────────────────────────────────────────────────────────────
// Tracker rows with the course folded in: which chapter, and who is stuck. Rows without chapters are left alone.
const RANK = { off: 0, watch: 1, none: 2, on: 3 }
export function withCourse(rows, people, rules, now = new Date()) {
  if (!(people || []).some(p => p.course?.list?.length)) return rows
  const usual = usualMinutes(people)
  return rows.map(r => {
    if (r.step !== 'studying' || !r.course?.list?.length || r.dates?.exam_result) return r
    const t = courseTrouble(r, rules, { now, usual })
    if (t && RANK[t.status] <= RANK[r.status]) return { ...r, status: t.status, reason: t.reason, weight: Math.max(r.weight || 0, 1), chapter: t.chapter }
    const cur = currentChapter(r.course)
    return r.status === 'on' ? { ...r, reason: cur ? `On chapter ${cur.n}` : 'All 12 chapters done' } : r
  }).sort((a, b) => RANK[a.status] - RANK[b.status] || b.weight - a.weight || a.name.localeCompare(b.name))
}
export const onChapter = (course, now = new Date()) => { const c = currentChapter(course); return c ? { n: c.n, days: daysOn(c, now) ?? 0 } : null }
export const dayOfCourse = (p, rules) => { const d = courseDay(p, rules); return !d ? null : d.day > d.of ? `Day ${d.day}, goal was ${d.of}` : `Day ${d.day} of ${d.of}` }
export const minutesWord = m => (m == null ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`)
export const chapterRows = (course, now = new Date()) => chapterBlocks(course).map(c => ({ ...c, days: daysOn(c, now) }))

// ── The same steps, for the people who lead (P1276) ────────────────────────────────────────────────────────────────
export const listItem = i => (i.own ? OWN_CONTRACTS : i.tk ? CHECKLIST.find(x => x.key === i.tk) : null) // own: a team without Eterna
// What's the leader's own to do on somebody's steps right now, in the leader's words, each with its form.
export function forLeader(p, rules) {
  // P1300: VTR's form is filled in from what they shared, so it waits for that and the license number.
  const all = pathView(p, rules).stages.flatMap(s => s.items), ready = hasNpn(p) && all.some(i => i.key === 'info' && i.state === 'done')
  // Somebody who hasn't joined Discord yet doesn't hold up their own contracts: carriers take weeks. It does before they're cleared.
  const open = all.filter(i => i.state !== 'done' && !free(i) && !i.waits), soon = open.some(i => i.key === 'groups' && i.state === 'now') ? open.find(i => i.key !== 'groups' && i.key !== 'cleared')?.key : null
  // Practice calls their leader has already stay theirs when a carrier's first yes opens the Academy exam in front of them.
  const kept = p.turns?.mocks && open.slice(0, open.findIndex(i => i.key === 'mocks') + 1).every(i => ['groups', 'mocks', 'carrier_proof', 'academy_exam', 'upline', 'orientation'].includes(i.tk || i.key)) ? 'mocks' : null
  return all.filter(i => i.who === 'leader' && !i.daily && !i.closed && !i.waits && (i.state === 'now' || i.key === soon || (i.key === kept && i.state !== 'done') || (i.side && i.state !== 'done' && ready)))
    .map(i => { const t = listItem(i) || i; return { key: i.key, tk: i.tk || i.key, label: t.label, hint: t.hint || null, link: t.link || null, linkWord: t.linkWord || null } })
}
// What somebody still needs. One answer for the page and for Athena: with a portal of their own it's the portal's steps, in the
// order they see them; without one it's the Tracker's list.
// P1300: also for an agent who's on the way to the first sale: the same steps, on their Overview.
export function needsOf(p, rules, now = new Date()) {
  if (!(p.portal || (p.way && p.step !== 'selling')) || !p.path_link) return checklist(p, rules, now)
  const say = i => ({ key: i.tk || i.key, label: i.key === 'npn_issued' && i.state !== 'done' && askNpn(p) ? 'NPN on file' : i.key === 'chapters' ? `12 chapters (${chaptersDone(p.course)} done)` : i.recs ? `6 practice recordings (${recsDone(p)} done)` : listItem(i)?.label || i.label, hint: listItem(i)?.hint || null, by: p.done?.[i.tk || i.key]?.by, at: p.done?.[i.tk || i.key]?.at })
  const { stages, next } = pathView(p, rules), all = stages.flatMap(s => s.items), mine = new Set(forLeader(p, rules).map(i => i.key))
  const open = all.filter(i => i.state !== 'done' && !i.daily && !i.optional), here = i => i.key === next?.key || mine.has(i.key) || (i.stage === next?.stage && !i.closed && !i.waits && i.key !== 'exam_passed')
  return { now: open.filter(here).map(say), later: open.filter(i => !here(i)).map(say), done: all.filter(i => i.state === 'done').map(i => ({ ...say(i), assumed: !p.done?.[i.tk || i.key] })) }
}

// ── Turning into an agent ──────────────────────────────────────────────────────────────────────────────────────────
// Empty = ready. Daily training goes on and a headshot is a nicety, so neither ever holds anyone back.
export function missingFor(p, rules) {
  const items = pathView(p, rules).stages.flatMap(s => s.items)
  const out = items.filter(i => i.state !== 'done' && !i.daily && !i.optional).map(i => ({ key: i.key, label: i.recs ? `6 practice recordings (${recsDone(p)} so far)` : (i.who === 'leader' && listItem(i)?.label) || i.label, who: i.who || 'you' }))
  if (!p.info?.npn && !p.npn && !out.some(m => m.key === 'npn_issued')) out.unshift({ key: 'npn', label: 'NPN on file', who: 'you' })
  return out
}
