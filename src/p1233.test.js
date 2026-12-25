import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tickPlan } from './lib/athenaRun1224.js'
import { addDays, asksFor, localParts } from './lib/athena1224.js'
import { answerTone, settles, askLine, askParts, openAt, notePlan, noteAsk, bellAsks, asksOf, countdowns, newsText, NOTE } from './lib/trackerNotes1233.js'
import { handle } from '../supabase/functions/team-ai/core.js'
import { bench } from '../scripts/athenaBench1224.mjs'
import { ROLE_TYPES, sampleSettings, TYPE_INFO } from './lib/notifications.js'

const CT = 'America/Chicago'; const ET = 'America/New_York'
const NOW = new Date('2026-12-22T15:05:00Z')   // Tuesday 9:05 AM Central, 10:05 Eastern
const iso = (n, now = NOW) => new Date(now.getTime() - n * 864e5).toISOString()
const P = (id, name, step, x = {}) => ({ id, name, step, step_at: iso(3), step_dates: {}, handler: null, carriers: [], done: {}, dates: {}, training: [], out: null, blocker: null, course_pct: null, sales: null, stats: null, confirmed_at: iso(1), ...x })
const L = (id, name, x = {}) => ({ id, name, tz: CT, prefs: {}, checked_on: null, wrapped_on: '2026-12-22', told: {}, muted: [], ...x })
const day = n => addDays('2026-12-22', n)
const flatKeys = q => JSON.stringify([q.text, q.answers])

// A small stand-in for the database: runs the tick, keeps the questions and what each leader was told.
function world(people, leaders, x = {}) {
  const W = { people, leaders, asks: new Map(), news: [], pushes: [], bell: [], ...x }
  W.tick = now => {
    const t = { team_id: 'T', team: 'Us', owner: leaders[0].id, notes: true, cfg: { tracker_notes: true, training_days: [], ...W.cfg }, rules: {}, people: W.people, leaders: W.leaders, asks: [...W.asks.values()], todos: [], news: W.news }
    const plan = tickPlan(t, now)
    assert.ok(plan.posts.every(p => p.wrapped), 'only the Sunday wrap-up in her chat')
    for (const k of plan.close) W.asks.get(k).status = 'closed'
    const r = notePlan(t, plan.live, now)
    for (const k of r.unconfirmed) W.asks.get(k).status = 'unconfirmed'
    for (const a of r.retext) W.asks.get(a.key).ask = a.ask
    for (const p of r.posts) {
      const l = W.leaders.find(y => y.id === p.leader_id); const d = localParts(now, l.tz).day
      if (p.checked) l.checked_on = p.checked
      for (const a of p.asks) {
        const q = W.asks.get(a.key); const open = q?.status === 'open'
        if (q && !['open', 'closed', 'snoozed'].includes(q.status)) continue
        W.asks.set(a.key, { key: a.key, person_id: a.ask.person_id, ask: a.ask, status: 'open', times: open ? q.times + (q.asked_on < d ? 1 : 0) : 1, asked_on: d, shown: { ...(open ? q.shown : {}), [l.id]: d }, unsure: open ? q.unsure : {} })
      }
      for (const n of p.notes) {
        assert.ok(!l.told[n.keys[0]], `told once: ${n.keys[0]}`)
        for (const k of n.keys) l.told[k] = { at: now.toISOString(), read: false, type: n.type, title: n.title, push: n.push }
        if (n.type !== NOTE.ask) W.bell.push({ to: l.id, ...n })
        if (n.push && !l.muted.includes(n.type)) W.pushes.push({ to: l.id, title: n.title, detail: n.detail, link: n.link, type: n.type })
      }
    }
    return r
  }
  W.to = id => W.pushes.filter(p => p.to === id)
  W.clear = () => { W.pushes = []; W.bell = [] }
  return W
}

test('the exam result comes on its own, to every leader, and opens the person', () => {
  const w = world([P('p1', 'Marcus Reed', 'exam', { dates: { course_start: day(-9), exam_at: `${day(0)}T10:00` } })], [L('a', 'Dana Whitfield'), L('b', 'Roos Vega', { tz: ET })])
  w.tick(NOW)
  assert.deepEqual(w.to('a').map(p => p.title), ['Marcus tests today at 10 AM'])
  w.clear(); w.tick(new Date('2026-12-22T19:05:00Z'))   // 1:05 PM Central, three hours after
  assert.deepEqual(w.to('a').map(p => [p.title, p.link]), [['Did Marcus pass?', '/agent/team?tab=agents&person=p1']])
  assert.equal(w.to('b').length, 1)
  w.clear(); w.tick(new Date('2026-12-22T19:15:00Z')); assert.equal(w.pushes.length, 0, 'never twice')
  const a = [...w.asks.values()][0].ask.answers.map(x => x.label)
  assert.deepEqual(a, ['Passed', 'Didn’t pass', 'Didn’t show', 'Moved', 'Not sure'])
})

test('everything else is one push a day, at check-in time, five questions at most', () => {
  const many = Array.from({ length: 12 }, (_, i) => P(`p${i}`, `Person${String.fromCharCode(65 + i)} X`, 'studying', { dates: { course_start: day(-15) } }))
  const w = world(many, [L('a', 'Dana Whitfield')])
  w.tick(new Date('2026-12-22T14:55:00Z')); assert.equal(w.pushes.length, 0, 'not before 9')
  const r = w.tick(NOW)
  assert.equal(w.pushes.length, 1); assert.equal(w.pushes[0].title, '5 people need an update'); assert.match(w.pushes[0].link, /bell=1$/)
  assert.equal(r.posts[0].asks.length, 5)
  w.clear(); w.tick(new Date('2026-12-22T18:00:00Z')); assert.equal(w.pushes.length, 0)
})

test('0 people and 80 people', () => {
  const none = world([], [L('a', 'Dana Whitfield')]); none.tick(NOW); assert.equal(none.pushes.length + none.bell.length, 0)
  const at = i => ({ course_start: day(-9), exam_at: `${day(0)}T${i % 2 ? '08:00' : '13:00'}` })
  const all = Array.from({ length: 80 }, (_, i) => (i < 20 ? P(`p${i}`, `Exam${i} X`, 'exam', { dates: at(i) }) : i < 50 ? P(`p${i}`, `Sell${i} X`, 'selling', { dates: { live_at: day(-60) }, sales: { last: iso(9) } }) : P(`p${i}`, `Study${i} X`, 'studying', { dates: { course_start: day(-20) } })))
  const w = world(all, [L('a', 'Dana Whitfield')])
  for (let h = 6; h < 22; h++) w.tick(new Date(Date.UTC(2026, 11, 22, h + 6, 5)))
  assert.ok(w.pushes.length <= 5, `${w.pushes.length} pushes`)   // exams today (twice at most), results at 11 and 4, the daily one
  assert.ok(w.pushes.every(p => p.title.length <= 120 && p.detail.length <= 300))
  assert.ok(w.bell.length <= 4, `${w.bell.length} bell rows`)
  assert.ok(w.bell.some(b => b.title === '30 people are falling behind'))
})

test('nothing new = nothing sent; unanswered for two days = off the bell, still marked', () => {
  const w = world([P('p1', 'Owen Pratt', 'studying', { dates: { course_start: day(-15) } })], [L('a', 'Dana Whitfield')])
  w.tick(NOW); assert.equal(w.pushes.length, 1); w.clear()
  const d = n => new Date(NOW.getTime() + n * 864e5)
  w.tick(d(1)); assert.equal(w.pushes.length, 0); assert.equal([...w.asks.values()][0].status, 'open')
  assert.match([...w.asks.values()][0].ask.text, /day 16/, 'the count keeps up')
  w.tick(d(2)); assert.equal([...w.asks.values()][0].status, 'unconfirmed')
  assert.equal(w.pushes.filter(p => /need/.test(p.title)).length, 0)
})

test('news: everyone but the one who did it, quietly, then a line in the next daily', () => {
  const w = world([P('p1', 'Priya Nolan', 'contracting', { carriers: [{ name: 'Americo', status: 'Completed', at: day(-1), on: day(-1) }] })], [L('a', 'Dana Whitfield', { checked_on: day(0) }), L('b', 'Roos Vega', { checked_on: day(0) })])
  w.news = [{ id: 1, person_id: 'p1', kind: 'step', step: 'contracting', was: 'npn', by_id: 'a', at: NOW.toISOString() }]
  w.tick(new Date('2026-12-22T17:00:00Z'))
  assert.deepEqual(w.bell.map(b => [b.to, b.title, b.push]), [['b', 'Priya moved to Contracting', false]]); assert.equal(w.pushes.length, 0)
  w.tick(new Date('2026-12-23T15:05:00Z'))
  assert.deepEqual(w.pushes.map(p => [p.to, p.title]), [['b', 'Priya moved to Contracting']])
})

test('an exam result somebody saved by hand alerts the others; undone before it went out = nobody hears it', () => {
  const p = P('p1', 'Marcus Reed', 'passed', { dates: { exam_result: 'passed', exam_result_at: day(0) } })
  const n = [{ id: 1, person_id: 'p1', kind: 'result', step: 'passed', was: 'exam', note: 'passed', by_id: 'a', at: NOW.toISOString() }]
  const w = world([p], [L('a', 'Dana', { checked_on: day(0) }), L('b', 'Roos', { checked_on: day(0) })], { news: n }); w.tick(NOW)
  assert.deepEqual(w.pushes.map(x => [x.to, x.title]), [['b', 'Marcus passed the exam']])
  const back = P('p1', 'Marcus Reed', 'exam', { dates: { exam_at: `${day(4)}T10:00` } })
  const u = world([back], [L('b', 'Roos', { checked_on: day(0) })], { news: [...n, { id: 2, person_id: 'p1', kind: 'step', step: 'exam', was: 'passed', by_id: 'a', at: NOW.toISOString() }] }); u.tick(NOW)
  assert.equal(u.bell.length, 0)
})

test('an exam moved after the reminder: the old day goes quiet, the new day counts down afresh', () => {
  const p = P('p1', 'Marcus Reed', 'exam', { dates: { course_start: day(-9), exam_at: `${day(1)}T10:00` } })
  const w = world([p], [L('a', 'Dana Whitfield')])
  w.tick(NOW); assert.equal(w.pushes[0].title, 'Marcus tests tomorrow at 10 AM'); w.clear()
  w.people = [{ ...p, dates: { ...p.dates, exam_at: `${day(3)}T10:00` } }]
  w.tick(new Date('2026-12-23T15:05:00Z')); w.tick(new Date('2026-12-23T20:05:00Z'))
  assert.ok(!w.pushes.some(x => /today|pass\?/.test(x.title)), 'the old day asks nothing')
  assert.ok(w.bell.some(x => /Dec 25/.test(x.title)))
  w.clear(); w.tick(new Date('2026-12-25T15:05:00Z')); assert.ok(w.pushes.some(x => x.title === 'Marcus tests today at 10 AM'))
})

test('time zones, quiet hours, and the day the clocks change', () => {
  const two = () => world([P('p1', 'Owen Pratt', 'studying', { dates: { course_start: day(-15) } })], [L('a', 'Dana', { tz: CT }), L('b', 'Roos', { tz: ET })])
  const w = two(); w.tick(new Date('2026-12-22T14:05:00Z')); assert.deepEqual(w.pushes.map(p => p.to), ['b'], '9 AM Eastern first')
  w.tick(new Date('2026-12-22T15:05:00Z')); assert.deepEqual(w.pushes.map(p => p.to), ['b', 'a'])
  const q = world([P('p1', 'Marcus Reed', 'exam', { dates: { exam_at: `${day(0)}T19:00` } })], [L('a', 'Dana', { checked_on: day(0), told: { [`today:p1:${day(0)}T19:00`]: { at: iso(0), read: true } } })])
  q.tick(new Date('2026-12-23T04:05:00Z')); assert.equal(q.pushes.length, 0, '10:05 PM is quiet')
  q.leaders[0].prefs = { quiet_from: 23, quiet_to: 7 }; q.tick(new Date('2026-12-23T04:05:00Z')); assert.equal(q.pushes.length, 1, 'her own quiet hours')
  // Mar 14 2027: 2 AM becomes 3 AM. 9 AM Central is 14:00 UTC from then on.
  const dst = world([P('p1', 'Owen Pratt', 'studying', { dates: { course_start: '2027-02-25' } })], [L('a', 'Dana', { prefs: { days: [0, 1, 2, 3, 4, 5, 6] } })])
  for (let m = 0; m < 24 * 60; m += 10) dst.tick(new Date(Date.UTC(2027, 2, 14, 6, m)))
  assert.equal(dst.pushes.filter(p => p.type === NOTE.ask).length, 1); assert.equal(dst.leaders[0].checked_on, '2027-03-14')
})

test('a leader who mutes everything still has the questions; check-in off = bell only', () => {
  const w = world([P('p1', 'Owen Pratt', 'studying', { dates: { course_start: day(-15) } }), P('p2', 'Jada Cole', 'selling', { dates: { live_at: day(-40) }, sales: { last: iso(8) } })], [L('a', 'Dana', { muted: [NOTE.exam, NOTE.move, NOTE.stuck] })])
  w.tick(NOW); assert.equal(w.pushes.length, 1); assert.equal(w.pushes[0].type, NOTE.ask); assert.doesNotMatch(w.pushes[0].detail, /Jada/)
  assert.ok(w.bell.some(b => /Jada/.test(b.title)), 'muted still lands in the bell')
  const off = world([P('p1', 'Owen Pratt', 'studying', { dates: { course_start: day(-15) } })], [L('a', 'Dana', { prefs: { on: false } })])
  off.tick(NOW); assert.equal(off.pushes.length, 0); assert.equal(off.asks.size, 1)
})

test('a person removed while a question is open: it closes', () => {
  const w = world([P('p1', 'Owen Pratt', 'studying', { dates: { course_start: day(-15) } })], [L('a', 'Dana')]); w.tick(NOW)
  w.people = [{ ...w.people[0], out: 'left' }]; w.tick(new Date(NOW.getTime() + 6e5)); assert.equal([...w.asks.values()][0].status, 'closed')
})

test('"Not sure" is quiet for that leader today and comes back tomorrow', () => {
  const w = world([P('p1', 'Owen Pratt', 'studying', { dates: { course_start: day(-15) } })], [L('a', 'Dana'), L('b', 'Roos', { tz: ET })]); w.tick(NOW)
  const q = [...w.asks.values()][0]; q.unsure = { a: day(0) }
  assert.equal(bellAsks({ on: true, asks: [{ ...q.ask, id: q.key, status: 'open', unsure: true }] }).needs.length, 0)
  const r = w.tick(new Date('2026-12-23T15:05:00Z')); assert.ok(r.posts.find(p => p.leader_id === 'a').asks.length === 1)
})

test('questions from her chat move over: kept, not asked twice, no new ones of the retired kinds', () => {
  const p = P('p1', 'Quinn Hale', 'selling', { dates: { live_at: day(0) } })
  const old = { key: `p1|day1:${day(0)}`, person_id: 'p1', status: 'open', times: 1, asked_on: day(0), shown: { a: day(0) }, unsure: {}, ask: { key: `day1:${day(0)}`, person_id: 'p1', name: 'Quinn Hale', topic: 'selling', text: 'Today is Quinn’s first day. How did it go?', urgent: 5, answers: [{ id: 'good', label: 'Good' }] } }
  const w = world([p], [L('a', 'Dana'), L('b', 'Roos', { checked_on: day(0) })]); w.asks.set(old.key, old)
  w.tick(NOW); assert.equal(w.asks.size, 1); assert.equal(w.asks.get(old.key).status, 'open'); assert.equal(w.pushes.length, 0)
  const n = world([p], [L('a', 'Dana')]); n.tick(NOW); assert.equal(n.asks.size, 0); assert.deepEqual(n.pushes.map(x => x.title), ['Today is Quinn’s first day'])
})

test('P1234’s hook: someone with their own page is asked first; the leaders get it the next morning', () => {
  const who = (d, cfg) => { const w = world([P('p1', 'Marcus Reed', 'exam', { dates: { exam_at: `${day(d)}T06:00` } })], [L('a', 'Dana')], { cfg }); const r = w.tick(NOW); return [r.hold.length, w.asks.size] }
  assert.deepEqual(who(0, {}), [0, 1])                      // no page: the leader, like before
  assert.deepEqual(who(0, { first_ids: ['p1'] }), [1, 0])   // theirs to answer today
  assert.deepEqual(who(-1, { first_ids: ['p1'] }), [0, 1])  // no answer by the next morning
})

test('countdown words', () => {
  const at = (p, now = NOW) => countdowns(p, {}, now, CT).map(x => x.text)
  assert.deepEqual(at(P('a', 'Marcus R', 'exam', { dates: { exam_at: `${day(3)}T10:00` } })), ['Marcus tests in 3 days, Fri Dec 25, 10 AM'])
  assert.deepEqual(at(P('a', 'Marcus R', 'studying', { dates: { course_start: day(-10) } })), ['4 days left before Marcus’ cutoff, no exam booked'])
  assert.deepEqual(at(P('a', 'Marcus R', 'studying', { dates: { course_start: day(-14) } })), ['Marcus is Off Track: day 14 with no exam booked'])
  assert.deepEqual(at(P('a', 'Marcus R', 'contracting', { carriers: [{ name: 'Americo', status: 'Sent to Carrier', at: day(-15) }] })), ['Marcus has waited 15 days on Americo'])
  assert.deepEqual(at(P('a', 'Marcus R', 'selling', { dates: { live_at: day(-40) }, sales: { last: iso(7) } })), ['Marcus hasn’t had a sale in 7 days'])
  assert.equal(newsText({ kind: 'stuck', note: 'no test dates nearby' }, P('a', 'Caleb S', 'studying', { blocker: { note: 'no test dates nearby' } })).text, 'Caleb is stuck: no test dates nearby')
})

test('the bell and the person page', () => {
  const home = { on: true, asks: [{ id: '1', person_id: 'p', status: 'open', urgent: 3 }, { id: '2', person_id: 'p', status: 'open', urgent: 0 }, { id: '3', person_id: 'p', status: 'unconfirmed', urgent: 1 }, { id: '4', person_id: 'p', status: 'answered', said: 'Passed', by: 'Roos', said_at: iso(0) }] }
  assert.deepEqual(bellAsks(home).needs.map(a => a.id), ['2', '1']); assert.deepEqual(bellAsks(home).done.map(a => a.id), ['4'])
  assert.deepEqual(asksOf(home, 'p').map(a => a.id), ['2', '3', '1']); assert.deepEqual(bellAsks({ on: false }), { needs: [], done: [] })
  assert.equal(noteAsk({ key: 'x', answers: [{ id: 'x', label: 'Not sure yet', unsure: true }] }).answers.length, 1)
})

test('two likely answers, the rest under "Something else"; carriers are rows with one "Nothing new"', () => {
  const ask = p => noteAsk(asksFor(p, {}, {}, NOW, CT)[0], {}); const ids = a => a.map(x => x.id); const parts = p => { const x = askParts(ask(p)); return [ids(x.main), ids(x.rest)] }
  assert.deepEqual(parts(P('a', 'Marcus R', 'exam', { dates: { exam_at: day(-1) } })), [['passed', 'failed'], ['no_show', 'moved', 'unsure']])
  const cut = P('a', 'Tasha R', 'studying', { dates: { course_start: day(-16) } })
  assert.deepEqual(parts(cut), [['booked', 'blocker'], ['not_yet', 'unsure', 'remove']]); assert.equal(askLine(ask(cut)), 'Tasha is past the cutoff')
  assert.deepEqual(parts(P('a', 'Devon R', 'studying', { dates: { course_start: day(-8) } })), [['booked', 'not_yet'], ['pct25', 'pct50', 'pct75', 'pct100', 'unsure']])
  assert.deepEqual(parts(P('a', 'Eve R', 'exam')), [['booked', 'not_yet'], ['unsure']])
  const car = ask(P('a', 'Owen R', 'contracting', { carriers: [{ name: 'TransAmerica', status: 'Sent to Carrier', at: day(-16) }] })); const c = askParts(car)
  assert.deepEqual([ids(c.main), ids(c.rest)], [['none'], ['unsure']]); assert.ok(c.ticks.length > 1); assert.equal(`${c.ticks[0].label}, ${c.ticks[0].note}`, 'TransAmerica, 16 days'); assert.equal(c.ticks[1].note, 'nothing on file')
  assert.equal(askParts(noteAsk({ ...car, answers: [], rows: car.rows.slice(0, 1) }, {})).main[0].label, 'Nothing new')
  // every kind of question: never more than two buttons, nothing lost, never a solo Remove, always a "Not sure"
  const kinds = [cut, P('a', 'A B', 'passed'), P('a', 'A B', 'studying'), P('a', 'A B', 'academy', { step_at: iso(9), confirmed_at: iso(9) }), P('a', 'A B', 'studying', { blocker: { note: 'x', at: day(-9) }, dates: { course_start: day(-20) } })]
  for (const p of kinds) { const q = ask(p); const x = askParts(q); assert.ok(x.main.length && x.main.length <= 2); assert.notEqual(x.main[0].id, 'remove'); assert.ok(x.rest.some(y => y.unsure)); assert.equal(new Set([...x.main, ...x.rest, ...x.ticks]).size, q.answers.length + (q.rows?.length || 0)); assert.equal(flatKeys(noteAsk(q, {})), flatKeys(q), 'saying it twice changes nothing') }
})

test('colours: good green, no red, waiting yellow, partial blue, nothing new gray', () => {
  const tones = p => Object.fromEntries((q => [...q.answers, ...(q.choices || [])])(noteAsk(asksFor(p, {}, {}, NOW, CT)[0], {})).map(a => [a.label, answerTone(a)]))
  assert.deepEqual(tones(P('a', 'M R', 'exam', { dates: { exam_at: day(-1) } })), { Passed: 'good', 'Didn’t pass': 'bad', 'Didn’t show': 'bad', Moved: 'wait', 'Not sure': 'none' })
  assert.deepEqual(tones(P('a', 'M R', 'studying', { dates: { course_start: day(-16) } })), { Booked: 'good', 'Real blocker': 'wait', Remove: 'bad', 'Give them a day': 'none', 'Not sure': 'none' })
  assert.deepEqual(tones(P('a', 'M R', 'contracting', { carriers: [{ name: 'TransAmerica', status: 'Sent to Carrier', at: day(-16) }] })), { 'Nothing new': 'none', 'Not sure': 'none', Done: 'good', Partial: 'part', Waiting: 'wait', Rejected: 'bad' })
  assert.equal(answerTone({ id: 'file', label: 'Rejected' }), 'bad'); assert.equal(answerTone({ id: 'leader', label: 'Done' }), 'good')
})

test('a question that can settle a Tracker item takes its button, so Booked shows once', () => {
  const s = p => settles(noteAsk(asksFor(p, {}, {}, NOW, CT)[0], {}))
  assert.deepEqual(s(P('a', 'M R', 'studying', { dates: { course_start: day(-16) } })), ['exam_booked']); assert.ok(s(P('a', 'M R', 'passed')).includes('license'))
  assert.deepEqual(settles({ answers: [{ id: 'no', label: 'No' }] }), [])
})

test('one question open: answering it opens the next, the last one goes back to the top', () => {
  const L = ids => ids.map(id => ({ id }))
  assert.deepEqual(openAt(L(['a', 'b', 'c']), null), { id: 'a', at: 0 }); assert.deepEqual(openAt(L(['b', 'c']), { id: 'a', at: 0 }), { id: 'b', at: 0 })
  assert.deepEqual(openAt(L(['a', 'c']), { id: 'b', at: 1 }), { id: 'c', at: 1 }); assert.deepEqual(openAt(L(['a', 'b']), { id: 'c', at: 2 }), { id: 'a', at: 0 })
  assert.deepEqual(openAt(L(['new', 'a', 'b']), { id: 'a', at: 0 }), { id: 'a', at: 1 }, 'a new one on top doesn’t close what you are answering'); assert.equal(openAt([], { id: 'a', at: 0 }), null)
})

test('settings: the questions can’t be muted, the news can', () => {
  for (const t of Object.values(NOTE)) { assert.ok(t === NOTE.day || ROLE_TYPES.agent.includes(t)); // P1245's own: only where agents update themselves
    assert.equal(TYPE_INFO[t][3], t !== NOTE.ask) }
  assert.equal(sampleSettings('agent').find(r => r.type === NOTE.ask).bell, true)
  const sql = readFileSync('supabase/migrations/366_p1233_tracker_notes.sql', 'utf8'); for (const t of Object.values(NOTE)) if (t !== NOTE.day) assert.ok(sql.includes(`'${t}'`)) // P1245's own: 387
})

// ── The server side, on the pretend database: answers from the bell never touch her chat ─────────────────────────────────
function bell(me = 'L1', world = null) {
  const b = bench({ now: NOW, me, world }); const { rpc, admin, S } = b
  b.rpc = async (fn, a = {}) => {
    if (fn === 'team_tracker_asks') return { on: true, team_id: 'T1', tz: CT, me, cfg: { tracker_notes: true }, asks: Object.values(structuredClone(S.asks)) }
    if (fn === 'team_tracker_ask_undo') {
      for (const x of Object.values(S.actions).filter(x => x.ask === a.p_ask && x.status === 'done')) { S.people = S.people.map(p => (p.id === x.person_id ? x.before : p)); x.status = 'undone' }
      S.asks[a.p_ask] = { ...S.asks[a.p_ask], status: 'open', said: null, by: null, by_id: null }; return { ok: true, team_id: 'T1', person_id: S.asks[a.p_ask].person_id }
    }
    if (fn === 'team_ai_say') return { ...await rpc(fn, a), cfg: { tracker_notes: true } }
    return rpc(fn, a)
  }
  S.sent ||= []
  b.admin = async (fn, a = {}) => {
    if (fn !== 'team_tracker_post') return admin(fn, a)
    S.sent.push(a.p); for (const q of a.p.asks) S.asks[q.key] ||= { ...q.ask, id: q.key, status: 'open' }
    return 0
  }
  b.go = body => handle({ from: 'notes', ...body }, { me, rpc: b.rpc, admin: b.admin, call: b.call, log: () => {}, now: NOW })
  b.key = n => Object.values(S.asks).find(a => a.person_id === b.of(n).id && a.topic === 'exam').id
  return b
}

test('Passed in the bell: saved, the next question goes to both leaders without an alert, her chat stays empty', async () => {
  const b = bell(); const k = b.key('Curtis Yates')
  const r = await b.go({ action: 'answer', ask_id: k, picks: [{ id: 'passed' }] })
  assert.equal(r.ok, true); assert.equal(r.said, 'Passed'); assert.equal(b.of('Curtis Yates').step, 'passed'); assert.equal(b.S.posts.length, 0)
  assert.deepEqual(b.S.sent.map(p => p.leader_id), ['L1', 'L2']); assert.ok(b.S.sent.every(p => p.asks.length && !p.notes.length))
  const next = b.S.sent[0].asks[0]; assert.match(next.ask.text, /Which of these are done/); assert.ok(next.ask.answers.some(a => a.unsure))
  // Undo by the other leader: put back, and the question it led to closes
  const two = bell('L2', b.S); await two.go({ action: 'undo', ask_id: k })
  assert.equal(two.of('Curtis Yates').step, 'exam'); assert.equal(b.S.asks[k].status, 'open'); assert.equal(b.S.asks[next.key].status, 'closed')
})

test('two leaders at the same second: the first is kept, the second is asked which is right', async () => {
  const b = bell(); const k = b.key('Curtis Yates'); let ran = false
  b.S.race = () => { if (ran) return; ran = true; b.S.race = null; const c = b.S.people.find(p => p.name === 'Curtis Yates'); b.S.people = b.S.people.map(p => (p.id === c.id ? { ...p, step: 'passed', dates: { ...p.dates, exam_result: 'passed' } } : p)); b.S.asks[k] = { ...b.S.asks[k], status: 'answered', said: 'Passed', by: 'Marcus Taylor', by_id: 'L2' } }
  const r = await b.go({ action: 'answer', ask_id: k, picks: [{ id: 'failed' }] })
  const c = r.cards.find(x => x.type === 'clash'); assert.ok(c); assert.match(r.text, /already said “Passed”/); assert.equal(b.of('Curtis Yates').step, 'passed'); assert.equal(b.S.posts.length, 0)
  const keep = await b.go({ action: 'answer', ask_id: k, picks: c.picks, keep: true }); assert.match(keep.text, /stays/)
  const same = bell('L1', b.S); const s2 = await same.go({ action: 'answer', ask_id: k, picks: [{ id: 'passed' }] }); assert.equal(s2.cards.length, 0)
})

test('Not sure saves nothing; a closed question says so', async () => {
  const b = bell(); const k = b.key('Curtis Yates'); b.S.asks[k].answers.push({ id: 'unsure', label: 'Not sure', again: 1, unsure: true })
  await b.go({ action: 'answer', ask_id: k, picks: [{ id: 'unsure' }] }); assert.equal(b.of('Curtis Yates').step, 'exam'); assert.equal(b.S.posts.length, 0)
  b.S.asks[k].status = 'closed'; await assert.rejects(b.go({ action: 'answer', ask_id: k, picks: [{ id: 'passed' }] }), /already up to date/)
})
