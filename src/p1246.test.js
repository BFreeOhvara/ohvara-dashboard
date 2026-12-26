import test from 'node:test'
import assert from 'node:assert/strict'
import { HOURS } from './lib/hours1246.js'
import { STATES } from './lib/states1234.js'
import { CHAPTERS, forState } from './lib/path1234.js'
import { PLAN, accessOf, canStart, chapterWords, coursePlan, dueBy, hoursLine, missingFor, planDay, planLine, quietDays, stageLine, streakOf, todayOf, todayWords, twoWeeks, withQuiet } from './lib/plan1246.js'
import { RECRUITS46 as R, sampleChange } from './template/recruitSample1246.js'

const me = k => forState(R[k])
const say = p => { const t = todayOf(p); return { ...todayWords(p, t), kind: t.kind, t } }

test('P1246: day 1 is the day they start, a chapter a day for 12 days, then the exam and the test', () => {
  assert.equal(planDay(me('day1')), 1); assert.equal(planDay(me('day5')), 5)
  assert.deepEqual([1, 6, 12, 13].map(d => dueBy(d, PLAN)), [1, 6, 12, 12])
  const w = twoWeeks(me('day5')); assert.equal(w.length, 14)
  assert.deepEqual([w[0].what, w[11].what, w[12].what, w[13].what, w[4].state, w[3].state, w[5].state], ['Chapter 1', 'Chapter 12', 'Course exam', 'Test booked', 'now', 'done', 'later'])
})
test('P1246: today says one thing, with honest words', () => {
  assert.equal(say(me('day1')).title, 'Due today: chapter 1'); assert.equal(say(me('day5')).title, 'Due today: chapter 5')
  assert.equal(say(me('day1')).line, 'One chapter every day. Miss a day and the next one asks for two.')
  assert.equal(say(me('day5')).line, 'One chapter today keeps you on track for your test.')
  const b = say(me('behind')); assert.equal(b.title, 'Due today: chapters 5 and 6'); assert.equal(b.line, '2 chapters today and 2 tomorrow gets you back on track.')
  assert.equal(say(me('chapters')).kind, 'step'); assert.equal(todayOf(me('chapters')).next.key, 'course_exam')
  assert.equal(say(me('practice')).kind, 'practice'); assert.equal(say(me('license')).kind, 'wait'); assert.equal(say(me('ready')).kind, 'done')
  assert.equal(todayOf(me('failed')).next.label, 'Book your new test date')
})
test('P1246: what the catch-up line promises is what the plan then asks for', () => {
  for (const pace of [undefined, 'fast']) for (let day = 2; day <= 12; day++) for (let done = 0; done < 12; done++) {
    const at = n => { const d = new Date(); d.setDate(d.getDate() + n); return d }, iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    let p = { pace, step: 'studying', dates: { course_start: iso(at(-(day - 1))) }, course: { list: Array.from({ length: done }, (_, i) => ({ n: i + 1, start: iso(at(-day)), end: iso(at(-1)) })) } }
    let c = coursePlan(p); if (!c.behind || c.late) continue
    if (!c.catchDays) { assert.ok(!/back on track/.test(planLine(c))); continue }
    const promised = c.catchDays, per = c.want
    assert.ok(per <= PLAN.cap && c.chapters.length === Math.min(per, 12 - done), `${pace} day ${day} done ${done}`)
    // do what it says for as many days as it says
    let n = done, d = 0
    while (d < promised && n < 12) { n = Math.min(12, n + per); d++ }
    const r = c.r; assert.ok(n >= dueBy(day + promised - 1, r) || day + promised - 1 > r.study, `${pace} day ${day} done ${done}: ${planLine(c)}`)
  }
})
test('P1246: finishing one doesn’t ask for tomorrow’s, and two asked means two', () => {
  let p = sampleChange(me('day5'), { chapters: 5, said: 'finished' }), s = say(p)
  assert.equal(s.title, 'Chapter 5 done'); assert.equal(s.line, 'That’s all for today. Chapter 6 is due tomorrow.'); assert.ok(s.resting); assert.equal(streakOf(p), 5)
  p = sampleChange(me('behind'), { chapters: 5, said: 'finished' }); s = say(p)
  assert.equal(s.title, 'Due today: chapter 6'); assert.equal(s.line, 'One more today keeps you catching up.')
  p = sampleChange(p, { chapters: 6 }); assert.ok(say(p).resting)
})
test('P1246: check-ins: days in a row, quiet days', () => {
  assert.equal(streakOf(me('day5')), 4); assert.equal(streakOf(me('behind')), 0)
  const at = h => new Date(new Date().setHours(h, 0, 0, 0)); assert.equal(quietDays(me('behind'), at(12)), 2); assert.equal(quietDays(me('day5'), at(12)), 0); assert.equal(quietDays(me('day1'), at(12)), 0); assert.equal(quietDays(me('behind'), at(19)), 3)
  // counted from the day they first got in; before that, "hasn't opened it yet", never a number
  const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString() }, late = (link, more) => ({ id: 'x', portal: true, step: 'studying', status: 'on', reason: '', dates: { course_start: d(-19).slice(0, 10) }, checkins: [], path_link: link, ...more })
  assert.equal(quietDays(late({ opened_at: null }), at(12)), 0); assert.equal(quietDays(late({ opened_at: d(-1) }), at(12)), 1); assert.equal(quietDays(late(null), at(12)), 0)
  const row = p => { const r = withQuiet([p])[0]; return [r.status, r.reason] }
  assert.deepEqual(row(late({ sent_at: d(0), opened_at: null })), ['on', 'Hasn’t opened their portal yet']); assert.deepEqual(row(late({ sent_at: d(-5), opened_at: null })), ['watch', 'Hasn’t opened their portal yet'])
  assert.equal(row(late({ sent_at: d(-5), opened_at: null }, { status: 'off' }))[0], 'off'); assert.deepEqual(row(late(null)), ['on', '']); assert.deepEqual(row(late({ sent_at: d(-19), opened_at: d(-4) }))[1].slice(0, 22), 'Hasn’t checked in for ')
})
test('P1246: hours: the state’s number when it sets one, never less than XCEL says it takes', () => {
  assert.equal(Object.keys(HOURS).length, 51); assert.deepEqual(Object.keys(HOURS).sort(), Object.keys(STATES).sort())
  for (const [k, h] of Object.entries(HOURS)) assert.ok(h.hours === null || (h.hours >= 0 && /^https:/.test(h.src) && h.at), k)
  assert.equal(hoursLine('TX', 1), 'About 2 to 3 and a half hours'); assert.equal(hoursLine('GA', 1), hoursLine('TX', 1)); assert.equal(hoursLine('FL', 1), 'About 2 and a half hours')
  assert.equal(hoursLine('TX', 2), 'About 3 and a half to 7 hours')
})
test('P1246: course access, 30 days with a warning at 7', () => {
  assert.equal(accessOf(me('day1')).left, 30); assert.equal(accessOf(me('day1')).warn, false)
  const d = new Date(); d.setDate(d.getDate() - 23); assert.equal(accessOf({ dates: { course_start: d.toISOString() } }).warn, true)
})
test('P1246: later steps can be read; only real while-you-wait ones start', () => {
  const can = p => { const t = todayOf(p); return t.view.stages.flatMap(s => s.items).filter(i => canStart(p, i, t.next)).map(i => i.key) }
  assert.deepEqual(can(me('license')), ['eo', 'aml'])
  // P1276: Texas lets them book the test before the course is done, Ohio doesn't. A date once picked is done.
  assert.deepEqual(can(me('day5')), ['exam_booked']); assert.deepEqual(can(forState({ ...R.day5, info: { ...R.day5.info, state: 'Ohio' } })), []); assert.deepEqual(can(me('booked')), [])
})
test('P1246: turning into an agent says what’s missing, and both sides say the same step', () => {
  assert.deepEqual(missingFor(me('ready')), [])
  const m = missingFor(me('almost')).map(x => x.key); assert.deepEqual(m, ['mocks', 'recordings', 'sign_off', 'cleared'])
  assert.equal(stageLine(me('day5')), 'Step 2 of 7 · The course'); assert.equal(CHAPTERS, 12); assert.equal(chapterWords([4, 5, 6]), 'Chapters 4 to 6')
})

test('the two-week strip asks for exactly what Today asks for, and ends with the exam and the test', async () => {
  const { twoWeeks, chapterWords } = await import('./lib/plan1246.js')
  const { dayOf, courseOf } = await import('./template/pathSample1234.js')
  for (const pace of [undefined, 'fast']) for (let day = 1; day <= (pace ? 5 : 12); day++) for (let done = 0; done <= Math.min(12, day + 2); done++) {
    const p = { pace, dates: { course_start: dayOf(1 - day) }, done: {}, checkins: [], course: courseOf(Array.from({ length: done }, () => 1)) }
    const c = coursePlan(p), week = twoWeeks(p), now = week.find(d => d.state === 'now')
    if (c.chapters.length) assert.equal(now.what.replace('–', ' to '), chapterWords(c.chapters).replace(' and ', ' to '), `day ${day} done ${done}`)
    assert.equal(week.filter(d => /^Chapter/.test(d.what)).length > 0, true)
    // too far behind to fit: the strip says so with chapters, not with a test date nobody will make
    if (!c.behind) assert.equal(week.at(-1).what, 'Test booked')
    if (!c.behind) assert.ok(week.some(d => d.what === 'Course exam'), `no exam day: day ${day} done ${done}`)
  }
})

test('a recruit’s sign-in is known by its token; an agent’s is not', async () => {
  const { isRecruitToken } = await import('./lib/deviceGuard.js'), t = role => `x.${btoa(JSON.stringify({ role })).replace(/=+$/, '')}.x`
  assert.equal(isRecruitToken(t('recruit')), true); assert.equal(isRecruitToken(t('authenticated')), false); assert.equal(isRecruitToken(null), false); assert.equal(isRecruitToken('junk'), false)
})
test('the real page loads everything the phone build needs, and billing refuses a recruit', async () => {
  const { readFileSync } = await import('node:fs'), read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
  const page = read('./pages/RecruitPortal.jsx'); for (const f of ['m/m.css', 'm/app.css', 'glass.css', 'recruit1246.css']) assert.ok(page.includes(`template/${f}'`), f)
  assert.match(read('../supabase/functions/agent-billing/core.ts'), /me\.role === 'recruit'\) return json\(\{ error: 'Not yours to open' \}, 403\)/)
})
