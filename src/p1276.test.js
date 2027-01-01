// P1276 — one order for every step. The recruit's portal, the leader's list, an agent's own next step, Athena, the emails, the bot and the
// database each say it in their own words; this file fails when one of them says it in another order. Plus: a chapter a day, booking
// early, and two payments. The database's own checks: supabase/tests/p1276_right_order.sql.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { CHECKLIST, STEPS, applyChange, checklist, courseOpen, examDay, isItemDone, statesOf, statusOf, stepIndex } from './lib/tracker1223.js'
import { CHECKLIST as BOT } from '../ohvara-bot/src/tracker1223.js'
import { LEADER_FORM, PATH, STAGES, bookEarly, courseTrouble, foldPath, forLeader, forState, licenseCost, liveSessions, messageReady, missingFor, needsOf, pathView, vtrRows } from './lib/path1234.js'
import { LICENSED, nextStepOf, ownAsks } from './lib/own1245.js'
import { MAILS, dueMail } from './lib/pathMails1234.js'
import { brief, detail } from './lib/athena1224.js'
import { TOOLS, runTool } from './lib/athenaTools1224.js'
import { systemFor } from './lib/athenaRun1224.js'
import { STATES } from './lib/states1234.js'
import { HOURS } from './lib/hours1246.js'
import { US_STATES } from './lib/usStates.js'
import { todayOf, todayWords, twoWeeks } from './lib/plan1246.js'
import { RECRUITS46 as R, sampleChange } from './template/recruitSample1246.js'
import { courseOf, dayOf } from './template/pathSample1234.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r/g, '')
const name = st => US_STATES.find(s => s.code === st).name
const SQL = read('../supabase/migrations/400_p1276_right_order.sql')
// The database's list: [key, words, who, portal, tracker], in its order: from the newest migration that wrote it out (P1300, then P1301 with Eterna's two).
const NEWEST = readdirSync(new URL('../supabase/migrations', import.meta.url)).filter(f => /^\d+_.*\.sql$/.test(f)).sort().reverse().map(f => read(`../supabase/migrations/${f}`)).find((s, n) => s.includes('function public.team_steps_rows(') || n > 60)
const ROWS = [...NEWEST.matchAll(/^ {4}\(\d+, '(\w+)', '([^']+)', (null|'\w+'), (null|\d+), (null|\d+), /gm)].map(m => ({ key: m[1], words: m[2], who: m[3].replace(/'/g, ''), portal: m[4] === 'null' ? 0 : +m[4], tracker: m[5] === 'null' ? 0 : +m[5] }))
const all = v => v.stages.flatMap(s => s.items)
const inOrder = (few, many) => { let at = -1; for (const k of few) { const n = many.indexOf(k); assert.ok(n > at, `${k} comes too early or too late: ${few.join(' ')}`); at = n } }
const tkOf = i => i.tk || i.key

// Somebody with a portal, at one step after the other: what each tap changes, like the server keeps it.
const person = (st, x = {}) => forState({ id: 'p1', name: 'Marcus Dunn', leader: 'Casey', step: 'studying', portal: true, path_link: { sent_at: dayOf(-3), opened_at: dayOf(-3) }, info: { first: 'Marcus', last: 'Dunn', state: name(st) }, dates: {}, done: {}, course: null, checkins: [], carriers: [], states: [], log: [], ...x })
const DATE = { exam_booked: 'exam_at', fingerprints_booked: 'fingerprints_at', orientation: 'orientation_at', sign_off: 'signoff_session_at', license: 'license_at' }
function tick(p, i) {
  const n = { ...p, done: { ...p.done }, dates: { ...p.dates } }, k = tkOf(i), at = { at: new Date().toISOString() }
  if (i.key === 'chapters') return { ...n, course: courseOf(Array(12).fill(1)) }
  if (i.recs) { for (const r of ['script', 'ssn', 'bank', 'think', 'family', 'paper']) n.done[`rec_${r}`] = at; return n }
  n.done[k] = at
  if (DATE[i.key]) n.dates[DATE[i.key]] = dayOf(i.key === 'exam_booked' ? 2 : 1, 'T09:00'.slice(1))
  if (i.key === 'course_start') { n.dates.course_start = dayOf(0); n.course = courseOf([]) }
  if (i.key === 'exam_booked' && !courseOpen(n)) n.step = 'exam'
  if (i.key === 'course_exam' && n.dates.exam_at) n.step = 'exam'
  if (i.key === 'exam_passed') { n.step = 'passed'; n.dates = { ...n.dates, exam_result: 'passed', exam_result_at: dayOf(0), said_result: true } }
  if (i.key === 'npn_issued') { n.npn = '20010046'; n.dates.npn_at = dayOf(0) }
  return n
}
const WALKS = [['TX, brand new', person('TX')], ['OH, the course first', person('OH')], ['NC, applies before the test', person('NC')], ['CT, no fingerprints', person('CT')],
  ['licensed, and we don’t have the NPN', person('TX', { step: 'contracting', path: 'licensed' })], ['licensed, never with an agency', person('TX', { step: 'contracting', path: 'licensed', npn: '20010044' })], ['licensed, old contracts to end', person('TX', { step: 'contracting', path: 'licensed', npn: '20010044', past_carriers: true })]]

test('the leader’s list, the portal, the agents’ own steps, the bot and the database have one order', () => {
  const list = CHECKLIST.map(i => i.key)
  // the portal books fingerprints with the test ("the same day, if you can"); the leader's list asks once they passed
  const mine = PATH.filter(i => i.tk && i.key !== 'fingerprints_booked').map(i => i.tk); inOrder(mine, list)
  // everything a leader ticks is on the portal too, or it's something the portal leaves to other steps
  const only = list.filter(k => !PATH.some(i => i.tk === k)); assert.deepEqual(only, ['npn_applied', 'program', 'tier1', 'tier2', 'third', 'states', 'signoff'])
  inOrder(LICENSED.filter(i => i.key !== 'contracts').map(i => i.key), list); inOrder(LICENSED.map(i => i.key), PATH.map(tkOf))
  for (const i of LICENSED.slice(1)) assert.equal(i.from, CHECKLIST.find(c => c.key === i.key).step, `${i.key} is asked from another step than on the leader’s list`)
  assert.deepEqual(BOT, CHECKLIST)
  // the database: every step that can hold somebody up, in this order, in these words
  const label = k => CHECKLIST.find(c => c.key === k)?.label || PATH.find(i => i.key === k)?.label
  for (const r of ROWS) assert.equal(r.words, label(r.key), r.key)
  assert.deepEqual(ROWS.filter(r => r.portal).map(r => r.key), PATH.filter(i => !i.daily && !i.optional && !/^fingerprints/.test(i.key) && i.key !== 'cleared').map(tkOf))
  assert.deepEqual(ROWS.filter(r => r.tracker).map(r => r.key), CHECKLIST.filter(i => (!i.auto || i.key === 'states') && i.key !== 'cleared').map(i => i.key))
  // … asked of the same people, and up to the same step on the Tracker (99 = until it's done)
  const bare = (step, x) => all(pathView({ step, name: 'A B', st: 'TX', fingerprints: true, done: {}, dates: {}, ...x })), NEW = {}, LIC = { path: 'licensed', past_carriers: true }
  for (const r of ROWS.filter(r => r.portal)) {
    const at = x => STEPS.map(([k]) => k).filter(k => bare(k, x).some(i => tkOf(i) === r.key && i.state !== 'done')).length && STEPS.findLastIndex(([k]) => bare(k, x).some(i => tkOf(i) === r.key && i.state !== 'done')) + 1
    const fresh = at(NEW), had = at(LIC); assert.equal(r.who, fresh && had ? 'null' : fresh ? 'new' : r.key === 'old_contracts' ? 'past' : 'licensed', `${r.key}: who it’s for`)
    assert.equal(r.portal >= 99 ? STEPS.length : r.portal, fresh || had, `${r.key}: until which step`)
  }
  for (const r of ROWS.filter(r => r.tracker)) assert.equal(r.tracker, stepIndex(CHECKLIST.find(i => i.key === r.key).step) + 1, `${r.key}: its step on the Tracker`)
  inOrder(PATH.map(i => i.stage).filter((s, n, a) => s !== a[n - 1]), STAGES.map(([k]) => k))
})

test('walking it, all of them ask for the same next thing', () => {
  for (const [who, start] of WALKS) {
    let p = start, seen = []
    for (let n = 0; n < 60; n++) {
      const v = pathView(p), next = v.next; if (!next) break
      seen.push(next.key); const at = `${who}, at ${next.key}`
      assert.ok(!next.closed, `${at}: it’s closed`)
      // the leader's list and Athena
      // (VTR's form is the leader's, beside the rest: it holds nobody up until the very end)
      const need = needsOf(p), mine = need.now.find(i => next.side || !PATH.find(x => tkOf(x) === i.key)?.side); assert.equal(mine?.key, tkOf(next), at)
      if (p.npn && p.done.info && !p.done.vtr && next.stage !== 'license') assert.ok(need.now.some(i => i.key === 'vtr'), `${at}: VTR’s form is the leader’s to send`) // P1300: it's filled in from their info
      const row = { ...p, leader: false }
      assert.ok(brief(row, null, new Date()).includes(mine.label.split(':')[0]), `${at}: Athena’s list`); assert.ok(JSON.stringify(detail(row, null, new Date())).includes(mine.label), `${at}: Athena’s look`)
      const holds = missingFor(p).filter(m => !['npn', next.key === 'vtr' ? '' : 'vtr'].includes(m.key)); assert.equal(holds[0]?.key, next.key, at)
      // whoever isn't on the portal gets the same from the Tracker's list: the first of its open steps that both have
      const both = PATH.filter(i => i.tk && !i.daily && !i.side && !/^fingerprints/.test(i.key)), t = checklist({ ...p, portal: false }), open = [...t.now, ...t.later].map(i => i.key), first = both.find(i => all(v).some(x => x.key === i.key && x.state !== 'done') && stepIndex(CHECKLIST.find(c => c.key === i.tk).step) >= stepIndex(p.step)) // that list never asks back
      if (first && !(STATES[p.st].first && first.key === 'exam_booked')) assert.equal(open.find(k => both.some(i => i.tk === k)), first.tk, at)
      // an agent's own card, for the steps it has
      const own = LICENSED.find(i => i.key === tkOf(next))
      if (own) assert.equal(nextStepOf({ ...p, leader: false, step: own.from, npn: '1', carriers: next.key === 'contracts' ? [] : ['Mutual of Omaha', 'Ethos', 'Americo'].map(x => ({ name: x, status: 'Completed' })) })?.key, own.key, at)
      // never an email about something that isn't theirs yet
      const ABOUT = { day1: 'chapters', cutoff4: 'chapters', cutoff1: 'chapters', quiet: 'chapters', exam3: 'exam_booked', exam1: 'exam_booked', exam0: 'exam_booked', result: 'exam_booked', retake: 'exam_booked', license: 'npn_issued', prints: 'fingerprints_booked', contracts: 'contracts', orient: 'orientation', signoff: 'sign_off' }
      const order = all(v).map(i => i.key)
      for (let d = 0; d < 20; d++) for (const hour of [9, 19]) {
        const now = new Date(); now.setDate(now.getDate() + d); now.setHours(hour, 0, 0, 0); const k = dueMail({ ...p, now }, null, { now, hour }); if (!k) continue
        // the morning after passing says everything that comes next, so it only has to wait for the pass itself
        const i = all(v).find(x => x.key === (k === 'passed' ? 'exam_passed' : ABOUT[k])), was = i.state === 'done' || (k !== 'passed' && order.indexOf(i.key) <= order.indexOf(next.key)) || (k === 'license' && p.done.license)
        assert.ok(was, `${at}: the “${k}” email is ahead of them`); assert.ok(MAILS[k]({ ...p, now }, { course_days: 14 })[1].join(' ').length > 20)
      }
      p = tick(p, next)
    }
    assert.equal(seen.at(-1), 'cleared', who); assert.deepEqual(missingFor(p), [], who); assert.equal(pathView(p).next, null, `${who}: roleplay goes on for weeks and a headshot is a nicety, so neither is “next” after the last step`)
    if (seen.includes('course_start')) inOrder(['info', 'course_start', 'chapters', 'course_exam', 'exam_passed', 'npn_issued', 'eterna', 'contracts', 'academy', 'upline', 'orientation', 'sign_off', 'cleared'], seen)
    else { assert.ok(!seen.some(k => ['course_start', 'chapters', 'exam_booked', 'license'].includes(k)), who); assert.equal(seen.includes('npn_issued'), !start.npn, `${who}: asked for the NPN only when we don’t have it`) }
  }
})

test('orientation waits for the leader’s form, everywhere', () => {
  const p = forState(R.form), v = pathView(p); assert.equal(v.next.key, 'upline'); const o = all(v).find(i => i.key === 'orientation')
  assert.ok(o.closed && o.does.startsWith(LEADER_FORM)); assert.match(o.does, /9 AM Eastern Monday.*all four days, Monday to Thursday, 3 to 6 PM Eastern/)
  assert.equal(todayWords(p, todayOf(p)).title, 'Your leader sends Eterna your form')
  const [f] = forLeader(p).filter(i => i.key === 'upline'); assert.equal(f.link, 'https://signoff.eternaops.com/upline')
  const at = { step: 'signoff', dates: {}, carriers: ['Mutual of Omaha', 'Ethos', 'Americo'].map(n => ({ name: n, status: 'Completed' })), name: 'Ben Agent', states: [] }
  for (const [done, yes] of [[{ crm: 1 }, false], [{ crm: 1, upline: 1 }, true]]) {
    const x = { ...at, done }, l = checklist(x)
    assert.equal(l.now.some(i => i.key === 'orientation'), yes); assert.equal(nextStepOf(x)?.key === 'orientation', yes)
    assert.equal(ownAsks(x, null, null, new Date('2026-12-31T20:00:00Z'), 'America/Chicago').some(a => a.kind === 'orient'), yes)
  }
  assert.match(SQL, /if k = ''orientation'' and not team_form_in\(p\) then raise exception ''Your leader sends one form first''/)
  // signed up by Monday: it can still be said on the Thursday, and not after
  const v0 = n => liveSessions('orientation', new Date(n), 'America/New_York', 1)[0].value
  assert.equal(v0('2026-12-31T22:30:00Z'), '2026-12-28T15:00'); assert.equal(v0('2026-12-31T23:30:00Z'), '2027-01-04T15:00')
})

test('what a recruit taps never stands in for the leader’s form, and a leader picks the hour on the recruit’s clock', () => {
  const p = forState(R.form), early = { ...p, done: { ...p.done, sign_off: { at: 'x' } }, dates: { ...p.dates, signoff_session_at: dayOf(2, '12:00') } }
  assert.equal(isItemDone(early, 'upline'), ''); assert.equal(pathView(early).next.key, 'upline'); assert.ok(all(pathView(early)).find(i => i.key === 'orientation').closed)
  const mon = (tz, who) => liveSessions('orientation', new Date('2026-12-25T18:00:00Z'), tz, 1, who)[0]
  assert.deepEqual(mon('America/New_York', 'Marcus'), { value: '2026-12-28T15:00', label: 'Mon Dec 28, 3:00 PM ET' }); assert.deepEqual(mon('America/Los_Angeles', 'Marcus'), { value: '2026-12-28T12:00', label: 'Mon Dec 28, 3:00 PM ET (12:00 PM for Marcus)' })
})
test('somebody mid-way: a failed test stays in front, and “NPN issued” without the number asks for it', () => {
  // failed under the old rules with a new date set and only 5 chapters tapped: still the test, never back to the course
  const f = forState({ ...R.failed, course: courseOf([16, 15, 14, 13, 12]), done: { ...R.failed.done, course_exam: undefined }, dates: { ...R.failed.dates, retake_at: dayOf(3, '09:00') } }), v = pathView(f)
  assert.equal(v.next.label, 'Your new test date is set'); assert.equal(v.step.label, 'The state test'); assert.equal(todayOf(f).kind, 'practice'); assert.match(todayWords(f, todayOf(f)).line, /^Your test is in 3 days/)
  // a leader books the new date: the answer about the old one is gone, so their page asks again
  const row = { id: 'a', name: 'A B', step: 'studying', dates: { exam_at: dayOf(-3), exam_result: 'failed', said_result: true }, done: {}, carriers: [], log: [] }, n = applyChange(row, { done: 'exam_booked', date: dayOf(9) }, 'Casey')
  assert.equal(n.dates.retake_at, dayOf(9)); assert.ok(!('said_result' in n.dates))
  for (const step of ['npn', 'contracting', 'signoff']) {
    const p = person('TX', { step, info: { first: 'Marcus', last: 'Dunn', state: 'Texas' }, done: { info: { at: 'x' }, new_email: { at: 'x' }, npn_issued: { at: 'x', by: 'Casey' } }, dates: { npn_at: dayOf(-1), exam_result: 'passed' } }), i = all(pathView(p)).find(x => x.key === 'npn_issued')
    assert.equal(i.state === 'done', false, step); assert.equal(i.label, 'Add your NPN'); const l = needsOf(p); assert.ok([...l.now, ...l.later].some(x => x.key === 'npn_issued' && x.label === 'NPN on file'), step); assert.ok(missingFor(p).some(m => m.key === 'npn_issued'))
    assert.equal(all(pathView({ ...p, npn: '20010046' })).find(x => x.key === 'npn_issued').state, 'done')
  }
})

test('cleared is last: one step open and nobody can tick it or make them an agent', () => {
  const p = forState(R.ready); assert.deepEqual(missingFor(p), [])
  for (const i of PATH.filter(i => !i.daily && !i.optional && i.key !== 'cleared')) {
    const open = { ...p, done: { ...p.done }, dates: { ...p.dates }, course: i.key === 'chapters' ? null : p.course }
    const later = { academy: ['carrier_proof'], upline: ['orientation', 'sign_off', 'cleared'], recordings: ['sign_off'] }[i.key] || []   // what would prove it
    for (const k of [i.key, i.tk, ...later]) delete open.done[k]
    if (i.recs) delete open.done.rec_paper
    delete open.done.cleared; if (i.key === 'npn_issued') { open.npn = null; open.info = { ...open.info, npn: '' } }
    const m = missingFor(open).map(x => x.key), here = all(pathView(open)).find(x => x.key === i.key)
    if (!here || here.state === 'done') continue   // not theirs, or behind them already
    assert.ok(m.includes(i.key), i.key); assert.ok(!forLeader(open).some(x => x.key === 'cleared'), `${i.key} open, and the leader could still clear them`)
  }
  assert.deepEqual(forLeader({ ...p, done: { ...p.done, cleared: undefined } }).map(i => i.key), ['cleared']); assert.ok(messageReady({ ...p, done: { ...p.done, cleared: undefined } }))
  // the form an old "Upline submission" tick stands for: sent, not cleared
  const old = { step: 'signoff', dates: {}, done: { upline: { at: dayOf(-3) } }, carriers: [], name: 'A' }; assert.equal(isItemDone(old, 'upline'), 'yes'); assert.equal(isItemDone(old, 'cleared'), ''); assert.ok(checklist(old).later.some(i => i.key === 'cleared'))
  assert.match(SQL, /if not p\.done \? ''cleared'' and p\.step <> ''selling'' then/); assert.match(SQL, /if k = ''cleared'' and cardinality\(team_steps_open\(p\)\) > 0 then raise/)
})
test('Athena won’t clear somebody with a step open either, and says which', async () => {
  const p = { ...forState(R.almost), id: 'p1', portal: true, path_link: { sent_at: dayOf(-30) }, carriers: [] }, did = []
  const desk = () => ({ people: [p], rules: {}, cfg: {}, tz: 'America/Chicago', now: new Date(), leaders: [], cards: [], touched: new Set(), text: 'clear Marcus Dunn for calls', act: async (id, c) => { did.push(c); return { id: 'a', before: p, after: { ...p, done: { ...p.done, cleared: { at: 'x' } } } } } })
  const tool = TOOLS.find(t => t.name === 'update_person'); assert.ok(JSON.stringify(tool).includes('cleared'))
  const call = d => runTool(d, 'update_person', { name: 'Marcus Dunn', said: 'Marcus Dunn', changes: [{ kind: 'done', item: 'cleared', date: null, text: null, words: 'clear Marcus Dunn for calls' }] })
  const r = await call(desk()); assert.match(r.error, /Not yet.*8 mock calls.*6 practice recordings.*New Agent Sign Off/); assert.equal(did.length, 0)
})
test('Athena is told which steps are the leader’s own: the same ones the portal says', () => {
  const line = systemFor({ team: 'T', people: [], rules: {}, cfg: {}, leaders: [], imports: [] }, new Date(), 'America/Chicago').match(/^- Four items are the leader's own job, never the recruit's: (.+)$/m)[1]
  const together = ['roleplay', 'mocks'], own = PATH.filter(i => i.who === 'leader' && i.tk && !together.includes(i.key)).map(i => i.tk)
  assert.equal(own.length, 4); inOrder(own, line.match(/\w+(?= \()/g))
})

test('new steps: carrier proof, VTR’s form and the headshot', () => {
  const v = pathView(forState({ ...R.licensed, step: 'contracting' })), of = k => all(v).find(i => i.key === k)
  assert.equal(of('carrier_proof').who, undefined); assert.equal(of('vtr').who, 'leader'); assert.ok(of('headshot').optional)
  // a headshot never holds anyone up, and is never the thing to do today while something real is open
  const p = forState(R.ready); assert.ok(!p.done.headshot); assert.deepEqual(missingFor(p), [])
  // VTR's form shows once the NPN is out, whatever they're on, filled from what we know
  const lic = forState({ ...R.licensed, step: 'contracting', done: { ...R.licensed.done, before: { at: 'x' }, groups: { at: 'x' } } }); assert.ok(forLeader(lic).some(i => i.key === 'vtr')); assert.ok(!forLeader({ ...lic, npn: null, info: { ...lic.info, npn: '' } }).some(i => i.key === 'vtr'))
  const rows = vtrRows({ ...lic, npn: '20010044', states: ['TX', 'GA'] }), r = k => rows.find(x => x.key === k)
  assert.deepEqual(rows.map(x => x.key), ['name', 'npn', 'email', 'states', 'numbers', 'approval', 'training']); assert.equal(r('states').value, 'TX, GA'); assert.equal(r('npn').value, '20010044'); assert.match(r('training').hint, /7 days/); assert.equal(r('approval').value, '')
  assert.ok(!/social|ssn|birth|bank/i.test(JSON.stringify(rows)))
})

test('states: 10 to start, 15 within 30 days, with one reminder', () => {
  const day = n => new Date(Date.UTC(2026, 11, 28 - n, 20)).toISOString(), now = new Date(day(0)), ten = CHECKLIST && 'AL AZ CO FL GA MD MI MS NV NM'.split(' ')
  const p = x => ({ name: 'Ben Agent', step: 'selling', dates: {}, carriers: [], states: ten, done: { states: { at: day(14) } }, ...x }), asks = x => ownAsks(p(x), null, null, now, 'America/Chicago').filter(a => a.kind === 'more_states')
  assert.equal(asks()[0].text, '10 states to start, 15 within 30 days. Do you have 15 yet?'); assert.ok(asks()[0].once)
  assert.equal(asks({ done: { states: { at: day(13) } } }).length, 0, 'not before two weeks'); assert.equal(asks({ done: { states: { at: day(20) }, states_more: { at: day(1) } } }).length, 0, 'not once they said yes')
  assert.equal(asks({ states: [...ten, 'NC', 'OH', 'PA', 'SC', 'TN'] }).length, 0, 'nor when we can see them'); assert.equal(asks({ states: ten.slice(0, 4), done: {} }).length, 0)
  assert.deepEqual([statesOf(p(), null).now, statesOf(p(), null).later], [10, 15]); assert.deepEqual([statesOf(p(), { states: 5, states_later: 9 }).now, statesOf(p(), { states: 5, states_later: 9 }).later], [5, 9])
})

test('a chapter a day: due today, two after a missed day, and two behind the leader sees it', () => {
  const at = (day, done) => forState({ ...R.day5, dates: { course_start: dayOf(1 - day) }, course: courseOf(Array.from({ length: done }, (_, i) => Math.max(1, day - 1 - i))), checkins: [] }), title = p => todayWords(p, todayOf(p)).title
  assert.equal(title(at(5, 4)), 'Due today: chapter 5'); assert.equal(title(at(5, 3)), 'Due today: chapters 4 and 5')
  const see = ends => courseTrouble(forState({ ...R.day5, dates: { course_start: dayOf(-5) }, course: courseOf(ends) }), null) // day 6; ends = how many days ago each chapter was finished
  assert.equal(see([5, 4, 3, 1]), null, 'one behind is between them and the page'); assert.match(see([5, 3, 1]).reason, /^2 chapters behind, on chapter 4$/)
  // past day 14: the leader sees it, and the page says to talk. Nobody is ever taken off.
  const late = { ...at(17, 9), portal: true, leader: 'Casey Rivers' }, row = p => statusOf({ ...p, leader: false }, null) // on their page leader is a name, on the list it means they lead
  assert.equal(row(late).status, 'off'); assert.match(todayWords(late, todayOf(late)).line, /^You’re past the 14 days\. Talk to Casey Rivers today\.$/)
  const booked = { ...late, dates: { ...late.dates, exam_at: dayOf(4, '10:00') } }; assert.equal(row(booked).status, 'off'); assert.match(row(booked).reason, /^Course not done, day 1[67]/)
  const words = JSON.stringify(Object.values(MAILS).map(f => { try { return f({ ...late, now: new Date(), ask: { text: '', answers: [] }, st: 'TX' }, { course_days: 14 }) } catch { return '' } })) + JSON.stringify(PATH); assert.doesNotMatch(words, /lose your spot|remove you|kicked|removed from/i)
  // the plan is never longer than two weeks
  assert.equal(twoWeeks(at(1, 0)).length, 14)
})

test('the test can be booked on day one only where that state’s own page allows it', () => {
  const early = Object.keys(STATES).filter(k => STATES[k].early)
  for (const k of early) { assert.match(STATES[k].early.src, /^https:\/\/\S+$/, k); assert.match(STATES[k].early.on, /^20\d\d-\d\d-\d\d$/, k); assert.ok(!STATES[k].first, `${k} wants the application first`) }
  // 17 states want the course first (hours1246.js). California's hours can come after the test; its own page says so.
  const wants = Object.keys(HOURS).filter(k => HOURS[k].hours > 0); for (const k of wants) if (k !== 'CA') assert.ok(!STATES[k].early, `${k} wants the course finished first`)
  assert.ok(!STATES.NC.early)
  for (const { code: k } of US_STATES) {
    const p = forState({ ...R.day1, info: { ...R.day1.info, state: name(k) } }), t = todayOf(p); assert.equal(bookEarly(p), !!STATES[k].early, k); assert.equal(!!t.early, !!STATES[k].early, k)
    const mail = MAILS.day1(p, { course_days: 14 })[1].join(' '); assert.equal(/lets you book your test now/.test(mail), !!STATES[k].early, k)
  }
  // booked on day one: they stay in the course until it's done, on the page and in the leader's list
  let p = sampleChange(forState(R.day1), { done: 'exam_booked', date: dayOf(15, '10:30') }); assert.equal(p.step, 'studying'); assert.equal(todayOf(p).kind, 'course'); assert.ok(examDay(p))
  p = sampleChange(sampleChange(p, { chapters: 12 }), { done: 'course_exam' }); assert.equal(p.step, 'exam')
  const row = x => applyChange({ id: 'a', name: 'A B', step: 'studying', dates: { course_start: dayOf(-1) }, done: {}, carriers: [], log: [], ...x }, { done: 'exam_booked', date: dayOf(9) }, 'Casey').step
  assert.equal(row({ path_link: { sent_at: 'x' } }), 'studying'); assert.equal(row({}), 'exam', 'no portal: as before'); assert.equal(row({ path_link: { sent_at: 'x' }, path: 'licensed' }), 'exam')
})

test('two payments, in plain words, with a price only where the state’s own page or NIPR has it', () => {
  for (const { code: k } of US_STATES) {
    const f = STATES[k].fee, c = licenseCost(k), of = key => all(pathView(forState({ ...R.day1, info: { ...R.day1.info, state: name(k) } }))).find(i => i.key === key)
    if (!f) { assert.equal(c.does, 'This is a second payment, to your state.', k); assert.ok(!c.src); continue }
    assert.match(f.src, /^https:\/\/\S+$/, k); assert.match(f.on, /^20\d\d-\d\d-\d\d$/, k); assert.match(f.src, /nipr\.com|\.gov|state\.|\.us|scc\.virginia|myfloridacfo\.com|pearsonvue|psiexams|prometric/i, `${k}: not an official page`)
    assert.ok(c.does.includes(`$${f.amount.toLocaleString('en-US')}`) || !f.amount, k); assert.match(c.src.word, /read \w+ \d+, 20\d\d$/, k); assert.doesNotMatch(c.does + of('license').does, /undefined|NaN|—/)
    assert.match(of('license').does + of('exam_booked').does, /second payment|You pay .* for both|doesn’t charge/, k)
  }
  assert.match(licenseCost('TX').does, /\$50 in Texas/); assert.match(licenseCost('NV').does, /\$185 in Nevada/); assert.match(licenseCost('IL').does, /\$215 in Illinois/)
  // Texas charges again when they apply before passing: that step is shut until they pass
  const lic = p => all(pathView(p)).find(i => i.key === 'license'); assert.ok(lic(forState(R.day5)).closed && /Wait until you pass/.test(lic(forState(R.day5)).does)); const passed = forState({ ...R.day5, step: 'passed', done: { ...R.day5.done, exam_passed: { at: 'x' } } }); assert.ok(!lic(passed).closed)
  assert.match(all(pathView(forState(R.day5))).find(i => i.key === 'exam_booked').does, /covers only the test/)
  for (const [k, s] of Object.entries(STATES)) if (s.applyIn) { assert.match(s.applyIn.src, /^https:\/\//, k); assert.match(s.applyIn.on, /^20\d\d-/, k); assert.match(MAILS.passed(forState({ ...R.day5, info: { state: name(k) } }))[1].join(' '), new RegExp(`Wait ${s.applyIn.wait} first`), k) }
})

test('Eterna stays in the background on what a recruit reads', () => {
  const p = forState({ ...R.day1 }), v = all(pathView(p)), named = v.filter(i => /Eterna/.test(`${i.label} ${i.does}`)).map(i => i.key)
  // the one line about who holds the contracts, signing them, the sign-in for Dialpad, and the form that opens orientation
  // P1301: and its own two steps, which are on Eterna's page and by email from there
  assert.deepEqual(named, ['eterna', 'eterna_form', 'eterna_sign', 'contracts', 'dialpad', 'upline']); assert.equal(v.find(i => i.key === 'eterna').label, 'We start your carrier contracts'); assert.equal(v.find(i => i.key === 'eterna').does, 'Eterna is the company that holds them.')
  assert.equal(CHECKLIST.find(i => i.key === 'eterna').label, 'Onboard in Eterna', 'leaders keep the word')
})

test('somebody midway when it ships keeps every tick and never goes back', () => {
  // everything a portal could hold before today, step by step: the step they're on afterwards is never an earlier one, except for the new ones
  const old = ['info', 'new_email', 'course_start', 'course_exam', 'exam_booked', 'exam_passed', 'license', 'fingerprints_done', 'npn_issued', 'eo', 'aml', 'profile', 'groups', 'eterna', 'contracts', 'academy_exam', 'expectations', 'roleplay', 'crm', 'states', 'state_proof', 'orientation', 'mocks']
  const stage = k => STAGES.findIndex(([s]) => s === PATH.find(i => tkOf(i) === k).stage), NEW = ['eterna_form', 'eterna_sign', 'vtr', 'carrier_proof', 'upline', 'cleared', 'headshot']
  for (let n = 1; n <= old.length; n++) {
    const done = Object.fromEntries(old.slice(0, n).map(k => [k, { at: dayOf(-2) }])), was = old[n - 1]
    const p = person('TX', { step: n > 5 ? 'passed' : n > 4 ? 'exam' : 'studying', done, dates: { course_start: dayOf(-20), ...(done.exam_booked ? { exam_at: dayOf(-1) } : {}), ...(done.orientation ? { orientation_at: dayOf(1) } : {}) }, course: courseOf(Array(12).fill(5)), npn: done.npn_issued ? '1' : null })
    const v = pathView(p), items = all(v); for (const k of Object.keys(done)) assert.equal(items.find(i => tkOf(i) === k)?.state, 'done', `${k} lost its tick at ${was}`)
    if (v.next && !NEW.includes(v.next.key) && old.indexOf(tkOf(v.next)) >= 0) assert.ok(old.indexOf(tkOf(v.next)) >= n || stage(tkOf(v.next)) >= stage(was) - 1, `${was}: back at ${v.next.key}`)
  }
  // orientation already picked, or the Academy already passed: the new steps in front of them count as done
  const p = person('TX', { step: 'passed', done: { academy_exam: { at: 'x' }, orientation: { at: 'x' } }, dates: { orientation_at: dayOf(1) } }); assert.equal(isItemDone(p, 'upline'), 'shown'); assert.equal(isItemDone(p, 'carrier_proof'), 'shown')
  assert.ok(stepIndex('exam') > stepIndex('studying') && foldPath({ id: 'x' }, {}).id === 'x')
})

test('the email after passing names the next steps in their own state’s order', () => {
  for (const { code: k } of US_STATES) for (const booked of [false, true]) {
    if (booked && STATES[k].fp?.after) continue // nobody there has them booked before the test
    const p = forState({ ...R.day5, info: { ...R.day5.info, state: name(k) }, step: 'passed', done: { ...R.day5.done, course_exam: { at: 'x' }, exam_booked: { at: 'x' }, exam_passed: { at: 'x' }, ...(STATES[k].first ? { license: { at: 'x' } } : {}), ...(booked ? { fingerprints_booked: { at: 'x' } } : {}) } })
    const steps = all(pathView(p)).filter(i => i.state !== 'done').map(i => i.key), line = MAILS.passed(p)[1][0], says = /fingerprints/i.exec(line)?.index ?? -1, buys = /state license/i.exec(line)?.index ?? -1
    const prints = steps.findIndex(s => /^fingerprints/.test(s)), license = steps.indexOf('license')
    if (license < 0) { assert.ok(/already applied/.test(line), k); continue }
    assert.ok(buys >= 0, k)
    if (prints >= 0 && STATES[k].fp?.need) assert.equal(says < buys, prints < license, `${k}: “${line}” but the page says ${steps.slice(0, 3).join(', ')}`)
  }
})
