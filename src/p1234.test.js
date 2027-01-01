// P1234 — My Path: the four pretend recruits, chapters, stuck, the countdown, reminders and the never-shown list.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildRows } from './lib/tracker1223.js'
import { US_STATES } from './lib/usStates.js'
import { STATES } from './lib/states1234.js'
import { COSTS, NEVER, FORM, PATH, RECORDINGS, STAGES, board, bringList, chapterBlocks, chaptersDone, completeMessage, countdown, courseFrom, courseTrouble, eternaRows, examLink, forState, fullName, groupStuck, mergeCourse, paceLine, pathRules, pathView, printsLink, quietState, shownCosts, signOffSessions, splitName, usualMinutes, withCourse } from './lib/path1234.js'
import { MAILS, dueMail, mailKey } from './lib/pathMails1234.js'
import { CLASS, RECRUITS, courseOf, dayOf } from './template/pathSample1234.js'

const R = pathRules()
const at = (h, d = 0) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x }
const states = p => Object.fromEntries(pathView(p).stages.map(s => [s.key, s.state]))
const noon = at(12)

test('passes first time: chapter, course exam, booked, passed, license', () => {
  assert.equal(pathView(RECRUITS.new).next.key, 'info')
  assert.equal(pathView(RECRUITS.marcus).next.key, 'chapters')
  assert.equal(countdown(RECRUITS.marcus).n, 9)
  assert.equal(paceLine(RECRUITS.marcus), 'One chapter a day gets you to your test on time.')
  assert.equal(countdown(RECRUITS.booked).n, 3)
  assert.equal(pathView(RECRUITS.booked).next.key, 'exam_passed') // Texas takes fingerprints after the test
  assert.equal(pathView({ ...RECRUITS.passed, done: { ...RECRUITS.passed.done, fingerprints_booked: undefined } }).next.key, 'fingerprints_booked')
  assert.equal(pathView(RECRUITS.passed).next.key, 'license')
  assert.equal(states(RECRUITS.passed).test, 'done')
})
test('fails once: a new date is next, and the course stays done', () => {
  const v = pathView(RECRUITS.failed)
  assert.equal(v.next.label, 'Book your new test date'); assert.equal(states(RECRUITS.failed).course, 'done')
  const ahead = { ...RECRUITS.failed, dates: { ...RECRUITS.failed.dates, retake_at: dayOf(4, '09:00') } }
  assert.equal(countdown(ahead).n, 4)
})
test('goes silent: a nudge after 24 hours, leaders after 48, never removed by the page', () => {
  const p = h => ({ ...RECRUITS.marcus, course: { ...RECRUITS.marcus.course, at: new Date(Date.now() - h * 3600000).toISOString() } })
  assert.equal(quietState(p(10)), null); assert.equal(quietState(p(25)), 'nudge'); assert.equal(quietState(p(49)), 'leader')
  const late = { ...RECRUITS.marcus, dates: { course_start: dayOf(-20) } }
  assert.equal(countdown(late).text, 'Book your test today'); assert.ok(pathView(late).next)
})
test('already licensed: starts with the license number, never sees the course or the test', () => {
  const v = pathView(RECRUITS.licensed), keys = v.stages.flatMap(s => s.items.map(i => i.key))
  assert.deepEqual(keys.slice(0, 4), ['npn_issued', 'before', 'info', 'new_email']); assert.ok(keys.includes('old_contracts')) // P1300
  for (const k of ['chapters', 'course_start', 'exam_booked', 'exam_passed', 'license']) assert.ok(!keys.includes(k), k)
})
test('chapters: 12 blocks, one is now, times and scores stay blank unless XCEL gave them', () => {
  const b = chapterBlocks(courseOf([3, 2, 1]))
  assert.equal(b.length, 12); assert.deepEqual(b.map(c => c.state).slice(0, 5), ['done', 'done', 'done', 'now', 'next'])
  assert.ok(b.every(c => c.mins == null && c.quiz == null))
  assert.equal(chaptersDone(null), 0)
})
test('XCEL beats their own answer, and says so', () => {
  const x = courseOf([4, 3], { src: 'xcel' }), mine = courseOf([4, 3, 2, 1])
  assert.equal(mergeCourse(mine, x), x); assert.equal(mergeCourse(x, mine).src, 'xcel')
  assert.equal(courseFrom('Marcus Reed', x), 'from XCEL, today'); assert.equal(courseFrom('Marcus Reed', mine), 'Marcus says, today')
})
test('stuck: 2 days Watch, 3 days Off Track, behind, low quiz, slow, all from settings', () => {
  const p = (ends, start, o) => ({ step: 'studying', dates: { course_start: dayOf(-start) }, course: courseOf(ends, o) })
  assert.deepEqual(courseTrouble(p([6, 5, 4, 3], 6)), { status: 'off', reason: 'Stuck on chapter 5 for 3 days', chapter: 5 })
  assert.equal(courseTrouble(p([5, 4, 3, 2], 5)).status, 'watch')
  assert.equal(courseTrouble(p([3, 2, 1, 0], 4)), null)
  assert.match(courseTrouble(p([1, 0], 6)).reason, /4 chapters behind/)
  assert.match(courseTrouble(p([2, 1, 0], 3, { src: 'xcel', quiz: [90, 90, 55] })).reason, /Scored 55% on chapter 3/)
  assert.match(courseTrouble(p([2, 1, 0], 3, { src: 'xcel', mins: [60, 60, 300] }), {}, { usual: { 3: 90 } }).reason, /longer than usual/)
  assert.equal(courseTrouble(p([6, 5, 4, 3], 6), { path: { chapter_watch: 5, chapter_off: 8, behind_by: 9 } }), null)
})
test('as a group: only when most of the people who got there were slow', () => {
  const p = ends => ({ course: courseOf(ends) })
  assert.equal(groupStuck([p([5, 4]), p([1])]), null)
  assert.equal(groupStuck([p([9, 8, 5, 4, 3, 2, 1, 0]), p([9, 8, 6, 5, 4, 3, 2, 1, 0]), p([4, 3, 2, 1, 0])]).chapter, 3)
  assert.deepEqual(usualMinutes([{ course: courseOf([1], { src: 'xcel', mins: [50] }) }]), {})
})
test('the Tracker: the reason names the chapter; people without chapters are untouched', () => {
  const ppl = [{ id: 'a', name: 'A B', step: 'studying', step_at: dayOf(-6), dates: { course_start: dayOf(-6) }, course: courseOf([6, 5, 4, 3]) }, { id: 'b', name: 'C D', step: 'studying', step_at: dayOf(-6), dates: { course_start: dayOf(-6) }, course_pct: 40 }]
  const rows = withCourse(buildRows(ppl), ppl)
  assert.equal(rows[0].reason, 'Stuck on chapter 5 for 3 days'); assert.equal(rows[1].reason, buildRows([ppl[1]])[0].reason)
  const plain = buildRows([ppl[1]]); assert.equal(withCourse(plain, [ppl[1]]), plain)
})
test('the board: first name, last initial, chapter and nothing else', () => {
  const b = board([...CLASS, RECRUITS.marcus, { ...RECRUITS.failed, id: 'f' }], 'me')
  assert.deepEqual(Object.keys(b[0]).sort(), ['done', 'id', 'me', 'name', 'place'])
  assert.equal(b[0].name, 'Alana P.'); assert.ok(!b.some(x => x.id === 'f'))
})
test('reminders: one a day, never at night, none after Stop, and the right one', () => {
  const p = RECRUITS.booked
  assert.equal(dueMail(p, R, { now: noon }), 'exam3')
  assert.equal(dueMail(p, R, { now: noon, hour: 22 }), null); assert.equal(dueMail(p, R, { now: noon, hour: 8 }), null)
  assert.equal(dueMail(p, R, { now: noon, sent: { day1: noon.toISOString() } }), null)
  assert.equal(dueMail(p, R, { now: noon, sent: { [mailKey('exam3', p)]: at(12, -1).toISOString() } }), null)
  assert.equal(dueMail({ ...p, dates: { exam_at: dayOf(2, '09:00') } }, R, { now: noon, sent: { [mailKey('exam3', p)]: at(12, -1).toISOString() } }), 'exam3') // moved date: its own reminder
  const again = { ...RECRUITS.failed, dates: { ...RECRUITS.failed.dates, retake_at: dayOf(1, '09:00') } }
  assert.equal(dueMail(again, R, { now: noon }), 'exam1') // a second try is reminded like the first
  assert.equal(dueMail({ ...p, reminders: false }, R, { now: noon }), null); assert.equal(dueMail(RECRUITS.gone, R, { now: noon }), null)
  assert.equal(dueMail({ ...p, dates: { exam_at: dayOf(1, '10:30') } }, R, { now: noon }), 'exam1')
  assert.equal(dueMail({ ...p, dates: { exam_at: dayOf(0, '10:30') } }, R, { now: at(9) }), 'exam0')
  assert.equal(dueMail({ ...p, dates: { exam_at: dayOf(0, '10:30') } }, R, { now: at(14) }), 'result')
  assert.equal(dueMail(RECRUITS.failed, R, { now: noon }), 'retake'); assert.equal(dueMail(RECRUITS.passed, R, { now: noon }), 'passed')
})
test('every email writes a subject and words, with nothing missing', () => {
  const p = { ...RECRUITS.booked, dates: { ...RECRUITS.booked.dates, fingerprints_at: dayOf(1, '09:00'), orientation_at: dayOf(1, '14:00'), signoff_session_at: dayOf(1, '09:30') }, ask: { key: 'result:x', text: 'How did your test go?', answers: [{ id: 'passed', label: 'Passed' }] }, n: 1, sign: { list: [{ name: 'Americo', at: dayOf(-3).slice(0, 10) }], n: 0 } }
  for (const [k, f] of Object.entries(MAILS)) { const [s, l] = f(p, R); assert.ok(s && l.length, k); assert.doesNotMatch([s, ...l.map(x => x.label || x)].join(' '), /undefined|null|NaN|—/, k) }
})
test('what to bring comes from the state, or sends them to their own confirmation', () => {
  assert.ok(bringList('TX').length > 3); assert.deepEqual(bringList('OH'), ['Check your test confirmation email for what ID to bring'])
})
test('the form never asks for the private things, and no cost shows a number before it is confirmed', () => {
  assert.ok(NEVER.includes('Social Security number')); assert.doesNotMatch(JSON.stringify(FORM), /social|ssn|birth|bank|routing|password/i)
  assert.deepEqual(shownCosts(COSTS), []); assert.equal(shownCosts([...COSTS, { label: 'x', amount: '$1' }]).length, 1)
  assert.equal(eternaRows({ first: 'A', npn: '1' }).map(r => r.key).join(), 'first,last,email,phone,npn,state,upline,program,referral,debt,concerns')
})
test('Quincy’s message, word for word', () => {
  assert.equal(completeMessage({ name: 'Marcus Reed', states: ['TX', 'FL'], npn: '20019', surelc: true }), 'Onboarding complete:\nFull Name: Marcus Reed\nState(s): TX, FL\nNPN: 20019\nAll 4 forms submitted + NIPR uploaded\nSureLC email: Received')
})
test('all 50 states and DC: every fact has its source and the day it was checked, or it is left out', () => {
  assert.deepEqual(Object.keys(STATES).sort(), US_STATES.map(s => s.code).sort()); assert.equal(Object.keys(STATES).length, 51)
  for (const [st, s] of Object.entries(STATES)) {
    for (const [k, f, has] of [['test', s.test, s.test?.who], ['fp', s.fp, s.fp?.need != null], ['retake', s.retake, s.retake?.wait]]) if (has) { assert.match(f.src, /^https:\/\/\S+$/, `${st} ${k} source`); assert.match(f.on, /^20\d\d-\d\d-\d\d$/, `${st} ${k} date`) }
    for (const x of [s.first, s.apply, s.report]) if (x) { assert.match(x.src, /^https:/, st); assert.match(x.on, /^20\d\d-/, st) }
    for (const u of [s.test?.book, s.fp?.link, s.apply?.link]) if (u) assert.match(u, /^https:\/\/\S+$/, st)
    if (s.fp?.need !== true) assert.ok(!s.fp?.code && !s.fp?.link, `${st}: no code without a yes`)
  }
})
test('Book it goes to their own state; what isn’t confirmed says ask your leader', () => {
  for (const { code: st, name } of US_STATES) {
    const p = forState({ ...RECRUITS.booked, info: { ...RECRUITS.booked.info, state: name } }), items = pathView(p).stages.flatMap(s => s.items), of = k => items.find(i => i.key === k)
    const t = of('exam_booked'), f = of('fingerprints_booked'), s = STATES[st]
    assert.equal(t.book?.link || null, s.test?.book || null, st); if (!t.book) assert.match(t.ask, /^Ask Nate/)
    if (s.fp?.need === false) assert.equal(f, undefined, st)
    else { assert.equal(f.book?.link || null, s.fp?.link || null, st); if (!f.book) assert.match(f.ask, /^Ask Nate/, st); assert.equal(!!f.skip, s.fp?.need == null) }
    const r = pathView(forState({ ...RECRUITS.failed, info: p.info })).next
    assert.match([r.does, r.ask].filter(Boolean).join(' '), s.retake?.wait ? new RegExp(`^${name}: `) : /Ask Nate when you can test again/, st)
    assert.equal(examLink(st).link, s.test?.book || null); assert.equal(printsLink(st).link, s.fp?.link || null)
    assert.doesNotMatch(JSON.stringify([t, f, r]), /undefined|NaN|—|null[ .]/)
  }
  assert.equal(forState({ ...RECRUITS.booked, info: { state: 'Texas' }, done: { no_fingerprints: true } }).fingerprints, false)
})
test('the state’s own order: Michigan applies first, Pennsylvania takes fingerprints after applying, Connecticut takes none', () => {
  const keys = st => pathView(forState({ ...RECRUITS.new, st, info: null })).stages.flatMap(s => s.items.map(i => i.key)).filter(k => ['license', 'exam_booked', 'exam_passed', 'fingerprints_booked', 'fingerprints_done'].includes(k)).join(' ')
  assert.equal(keys('MI'), 'license exam_booked exam_passed'); assert.equal(keys('CT'), 'exam_booked exam_passed license')
  assert.equal(keys('PA'), 'exam_booked exam_passed license fingerprints_booked fingerprints_done'); assert.equal(keys('TX'), 'exam_booked exam_passed fingerprints_booked license fingerprints_done')
  assert.equal(keys('NC'), 'license fingerprints_booked exam_booked exam_passed fingerprints_done'); assert.equal(keys('CO'), 'exam_booked fingerprints_booked exam_passed license fingerprints_done')
  const mi = { ...RECRUITS.passed, st: 'MI', dates: { ...RECRUITS.passed.dates, license_at: dayOf(-20), exam_result_at: dayOf(-1) } }
  assert.equal(dueMail(mi, R, { now: noon }), 'passed'); assert.match(MAILS.passed(mi)[1][0], /already applied/); assert.equal(dueMail({ ...mi, dates: { ...mi.dates, exam_result_at: dayOf(-3) } }, R, { now: noon }), 'license')
})
test('Step 2 of 7, and never a count of every small thing', () => {
  assert.deepEqual(pathView(RECRUITS.marcus).step, { n: 2, of: 7, label: 'The course' }); assert.equal(pathView(RECRUITS.new).step.n, 1)
  assert.equal(pathView(RECRUITS.licensed).step.of, 4); // P1300: get set, join, training, calls
  assert.equal(pathView(RECRUITS.marcus).total, undefined)
})
test('how many states is the team’s setting', () => {
  const l = r => pathView(RECRUITS.marcus, r).stages.flatMap(s => s.items).find(i => i.key === 'states').label
  assert.equal(l(), 'Get your first 10 states'); assert.equal(l({ states: 12 }), 'Get your first 12 states')
  const does = r => pathView(RECRUITS.marcus, r).stages.flatMap(s => s.items).find(i => i.key === 'states').does
  assert.match(does(), /^10 to start, 15 within 30 days\./); assert.match(does({ states: 5, states_later: 9 }), /^5 to start, 9 within 30 days\./)
})
test('New Agent Sign Off: six recordings, then Monday 9:30 AM or Friday 12 PM Eastern', () => {
  assert.equal(RECORDINGS.length, 6)
  const off = did => pathView({ ...RECRUITS.licensed, step: 'signoff', done: Object.fromEntries(['info', 'new_email', 'eo', 'aml', 'profile', 'groups', 'eterna', 'vtr', 'contracts', 'old_contracts', 'expectations', 'carrier_proof', 'academy', 'dialpad', 'upline', 'orientation', 'states', 'state_proof', 'mocks', ...did].map(k => [k, true])) }).next.key
  assert.equal(off([]), 'recordings'); const six = RECORDINGS.map(([k]) => `rec_${k}`)
  assert.equal(off(six.slice(1)), 'recordings'); assert.equal(off(six), 'sign_off'); assert.equal(off([...six, 'sign_off']), 'cleared')
  const s = signOffSessions(new Date('2026-12-23T21:00:00Z'), 'America/Chicago', 4)
  assert.deepEqual(s.map(x => x.value), ['2026-12-25T11:00', '2026-12-28T08:30', '2027-01-01T11:00', '2027-01-04T08:30'])
  assert.equal(s[1].label, 'Mon Dec 28, 9:30 AM ET (8:30 AM for you)')
  // the clocks change on Sunday March 14, 2027; and a session that has started is gone
  assert.deepEqual(signOffSessions(new Date('2027-03-12T17:00:00Z'), 'America/New_York', 1).map(x => x.value), ['2027-03-15T09:30'])
  assert.deepEqual(signOffSessions(new Date('2027-03-12T15:00:00Z'), 'UTC', 2).map(x => x.value), ['2027-03-12T17:00', '2027-03-15T13:30'])
})
test('their info is separate fields, ready for other forms', () => {
  assert.deepEqual(FORM.map(f => f[0]), ['first', 'last', 'email', 'phone', 'street', 'city', 'state', 'zip', 'npn', 'past', 'start'])
  assert.deepEqual(splitName('Mary Ann Smith'), { first: 'Mary', last: 'Ann Smith' }); assert.equal(fullName({ first: 'A', last: 'B' }), 'A B')
})
test('every step belongs to a stage, and the page never says Loading', () => {
  assert.ok(PATH.every(i => STAGES.some(([k]) => k === i.stage)))
  assert.doesNotMatch(readFileSync(new URL('./pages/RecruitPortal.jsx', import.meta.url), 'utf8'), /Loading…/)
})
