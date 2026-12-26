import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statusOf, buildRows, countRows, filterRows, checklist, applyChange, nextDate, dailyLine, DEFAULT_RULES, carriersMet, wantsResult, STEP_KEYS } from './lib/tracker1223.js'
import { parseFile, previewImport, statesIn, kindOf } from './lib/trackerImport1223.js'
import { SAMPLE_TRACKER, resetSample } from './template/trackerSample1223.js'
import { readFileSync } from 'node:fs'
import { teamTabsFor, teamTabFor, teamApi } from './lib/team1120.js'
import { stageCounts, filterApps, canInvite, PICK_STAGES } from './lib/recruit1210.js'

const NOW = new Date('2026-12-21T15:00:00')
const d = n => { const x = new Date(NOW); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
const person = x => ({ id: 'a', name: 'Ann Lee', step: 'studying', step_at: d(1), dates: {}, done: {}, carriers: [], log: [], ...x })
const st = x => { const s = statusOf(person(x), null, NOW); return [s.status, s.reason] }

test('exam not booked: day 9 fine, 10 Watch, 14 Off Track; a logged blocker holds at Watch', () => {
  const at = (n, x) => st({ dates: { course_start: d(n) }, ...x })
  assert.equal(at(9)[0], 'on')
  assert.deepEqual(at(10), ['watch', 'No exam booked, day 10'])
  assert.equal(at(13)[0], 'watch')
  assert.deepEqual(at(14), ['off', 'Past week-2 cutoff, no exam'])
  assert.deepEqual(at(30, { blocker: { note: 'ID issue' } }), ['watch', 'Blocker: ID issue'])
})
test('missing data is grey, never red', () => {
  assert.equal(st({})[0], 'none')
  assert.equal(st({ step: 'exam' })[0], 'none')
  assert.equal(st({ step: 'contracting' })[0], 'none')
  assert.equal(st({ step: 'selling' })[0], 'none')
  assert.equal(st({ step: 'academy', step_at: null })[0], 'none')
})
test('carriers: over 5 days Watch, over 14 Off Track; Partial at Mutual of Omaha, Rejected, N/A, Discarded, Not Started never stuck', () => {
  const c = (name, status, n) => st({ step: 'contracting', carriers: [{ name, status, at: d(n) }] })
  assert.equal(c('TransAmerica', 'Sent to Carrier', 5)[0], 'on')
  assert.deepEqual(c('TransAmerica', 'Sent to Carrier', 6), ['watch', 'TransAmerica stuck 6 days'])
  assert.equal(c('TransAmerica', 'Sent to Carrier', 14)[0], 'watch')
  assert.equal(c('TransAmerica', 'Sent to Producer', 15)[0], 'off')
  for (const s of ['Rejected', 'N/A', 'Discarded', 'Not Started']) assert.equal(c('TransAmerica', s, 90)[0], 'on', s)
  assert.equal(c('Mutual of Omaha', 'Partial', 90)[0], 'on')
  assert.equal(c('Ethos', 'Partial', 90)[0], 'off')
  // only carriers they still need
  const met = person({ step: 'contracting', carriers: [['Americo', 'Completed'], ['Ethos', 'Completed'], ['NLG', 'Completed'], ['TransAmerica', 'Sent to Carrier']].map(([name, status]) => ({ name, status, at: d(40) })) })
  assert.ok(carriersMet(met, DEFAULT_RULES))
  assert.equal(statusOf(met, null, NOW).status, 'off')
  assert.equal(statusOf(met, { carriers_needed_only: true }, NOW).status, 'on')
})
test('selling: 7 days without a deal Watch, 14 Off Track; a low close rate is Watch only, and only after enough calls', () => {
  const s = (n, stats) => st({ step: 'selling', sales: { last: d(n) }, stats })
  assert.equal(s(6)[0], 'on')
  assert.deepEqual(s(7), ['watch', 'No deal in 7 days'])
  assert.equal(s(14)[0], 'off')
  assert.deepEqual(s(1, { close: 9, calls: 30 }), ['watch', 'Close rate 9%, goal 15%'])
  assert.equal(s(1, { close: 9, calls: 29 })[0], 'on')
  assert.equal(s(1, { close: 15, calls: 90 })[0], 'on')
  assert.deepEqual(st({ step: 'selling', dates: { live_at: d(8) } }), ['watch', 'Live 8 days, no deal yet'])
})
test('exam day: future shows the date, past asks for the result; failed goes back to Studying with a retake date', () => {
  const p = person({ step: 'exam', dates: { course_start: d(20), exam_at: d(1) } })
  assert.match(statusOf(p, null, NOW).reason, /Did they pass/)
  assert.ok(wantsResult(p, NOW))
  const f = applyChange(p, { result: 'failed' }, 'Nate', NOW.toISOString())
  assert.equal(f.step, 'studying')
  assert.deepEqual([statusOf(f, null, NOW).status, statusOf(f, null, NOW).reason], ['watch', 'Failed the exam, no retake booked'])
  assert.equal(checklist(f, null, NOW).now[0].label, 'Book the retake')
  const r = applyChange(f, { done: 'exam_booked', date: d(-10) }, 'Nate', NOW.toISOString())
  assert.equal(r.step, 'studying')
  assert.equal(statusOf(r, null, NOW).reason, 'Retake Thu Dec 31')
  assert.equal(nextDate(r, NOW).text, 'Retake Thu Dec 31')
  assert.equal(applyChange(r, { result: 'passed' }, 'Nate').step, 'passed')
})
test('one tap: booking the exam moves them to Exam booked with its date; every change is dated and logged', () => {
  const p = applyChange(person({ dates: { course_start: d(3) } }), { done: 'exam_booked', date: '2026-12-29T10:30' }, 'Nate', NOW.toISOString())
  assert.equal(p.step, 'exam')
  assert.equal(p.step_at, NOW.toISOString())
  assert.equal(p.confirmed_by, 'Nate')
  assert.equal(statusOf(p, null, NOW).reason, 'Exam Tue Dec 29')
  assert.ok(p.log.length >= 2)
})
test('left the team hides them but keeps the history', () => {
  const p = applyChange(person({}), { out: 'left' }, 'Nate')
  assert.equal(buildRows([p]).length, 0)
  assert.equal(p.log[0].text, 'Left the team')
})
test('what they need next: only this step’s missing items, in order; Limitless says Confirm program', () => {
  const p = person({ step: 'contracting', program: 'Limitless', states: ['AL', 'AZ', 'NY'], dates: { eterna_at: d(3) },
    carriers: [{ name: 'Mutual of Omaha', status: 'Partial', at: d(90) }, { name: 'Ethos', status: 'Sent to Carrier', at: d(3) }] })
  const l = checklist(p, null, NOW)
  assert.deepEqual(l.now.map(i => i.key), ['program', 'tier2', 'third'])
  assert.equal(l.now[1].hint, 'Ethos: sent to carrier, 3 days')
  // P1276: Eterna's own order. The upline form, then orientation, then states; the clearing is the last of all.
  assert.deepEqual(l.later.map(i => i.key), ['prework', 'expectations', 'carrier_proof', 'academy_exam', 'roleplay', 'crm', 'upline', 'orientation', 'states', 'state_proof', 'mocks', 'signoff', 'cleared'])
  assert.match(l.later.find(i => i.key === 'states').hint, /^2 of 10 now, 15 within 30 days/)
  assert.ok(!checklist(applyChange(p, { done: 'program' }, 'N'), null, NOW).now.some(i => i.key === 'program'))
})
test('list: who needs help first; counts, filters and the daily line', () => {
  const rows = buildRows([person({ id: '1', name: 'On', dates: { course_start: d(1) } }), person({ id: '2', name: 'Off', dates: { course_start: d(20) } }), person({ id: '3', name: 'Grey' }), person({ id: '4', name: 'Watch', dates: { course_start: d(11) } })], null, NOW)
  assert.deepEqual(rows.map(r => r.name), ['Off', 'Watch', 'Grey', 'On'])
  assert.deepEqual(countRows(rows), { off: 1, watch: 1, on: 1, none: 1 })
  assert.equal(filterRows(rows, { status: 'off' }).length, 1)
  assert.equal(filterRows(rows, { q: 'gre' }).length, 1)
  assert.equal(dailyLine(rows), '2 agents need a look')
  assert.equal(dailyLine([]), null)
  assert.equal(DEFAULT_RULES.discord_daily, false)
})

const CONTRACT = ['Agent Name,Agent NPN,Program Type,Commission Tier,Progress,Licensed States,Licensed States Detail,Outside Carriers,TransAmerica Status,TransAmerica Date,TransAmerica Writing #,Mutual of Omaha Status,Mutual of Omaha Date,Mutual of Omaha Writing #',
  'Ann Lee,111,Spark,55,1 of 2,2,"AL, GA",3,Sent to Carrier,12/10/2026,WN-999,Partial,12/1/2026,WN-888',
  'Bob Stone,222,Limitless,100,0 of 1,1,"West Virginia",0,N/A,,,Not Started,,'].join('\n')
test('Eterna import: reads names, NPN, program, states and carriers, never tiers or writing numbers', () => {
  const f = parseFile(CONTRACT)
  assert.equal(f.kind, 'contracting')
  assert.deepEqual(f.rows[0], { name: 'Ann Lee', npn: '111', program: 'Spark', states: ['AL', 'GA'], carriers: [{ name: 'TransAmerica', status: 'Sent to Carrier', at: '2026-12-10' }, { name: 'Mutual of Omaha', status: 'Partial', at: '2026-12-01' }] })
  assert.ok(!/WN-|55/.test(JSON.stringify(f.rows)))
  assert.deepEqual(statesIn('West Virginia'), ['WV'])
  assert.equal(kindOf(['Name', 'Course %']), 'sheet')
  assert.equal(parseFile('foo,bar\n1,2').kind, null)
})
test('matching: NPN first, then the full name; anything less is asked', () => {
  const f = parseFile(CONTRACT)
  const v = previewImport(f, [person({ id: 'x', name: 'Annie L', npn: '111' }), person({ id: 'y', name: 'Robert Stone' }), person({ id: 'z', name: 'bob  STONE' })])
  assert.deepEqual([v.changed.map(x => x.id), v.ask.length, v.fresh.length], [['x', 'z'], 0, 0])
  // same name, different NPN: asked
  assert.equal(previewImport(f, [person({ id: 'z', name: 'Bob Stone', npn: '999' })]).ask.length, 1)
  // close name: asked, then answered
  const near = previewImport(f, [person({ id: 'q', name: 'Bobby Stone' })])
  assert.deepEqual(near.ask.map(x => x.options), [['q']])
  assert.equal(previewImport(f, [person({ id: 'q', name: 'Bobby Stone' })], { 1: 'q' }).changed.length, 1)
  assert.equal(previewImport(f, [person({ id: 'q', name: 'Bobby Stone' })], { 1: 'skip' }).skipped.length, 1)
  // two rows for one person: both asked
  assert.equal(previewImport(parseFile(`${CONTRACT}\nAnn Lee,111,Spark,55,1 of 2,2,AL,3,Completed,,,Partial,,`), [person({ id: 'x', name: 'Ann Lee', npn: '111' })]).ask.length, 2)
})
test('an answered name is remembered: the next file doesn’t ask', () => {
  const f = parseFile('Agent,Closing %,Inbound calls\nBobby Stone,20%,50')
  const bob = person({ id: 'z', name: 'Bob Stone' })
  const v = previewImport(f, [bob], { 0: 'z' })
  assert.deepEqual(v.changed[0].patch.aliases, ['Bobby Stone'])
  assert.equal(previewImport(f, [{ ...bob, ...v.changed[0].patch }]).same.length, 1)
})
test('the same file twice makes no duplicates and has nothing new to save', async () => {
  resetSample()
  const before = (await SAMPLE_TRACKER.load()).people.length
  const v1 = previewImport(parseFile(CONTRACT), (await SAMPLE_TRACKER.load()).people)
  assert.equal(v1.fresh.length, 2)
  await SAMPLE_TRACKER.importSave('contracting', [...v1.fresh, ...v1.changed])
  const people = (await SAMPLE_TRACKER.load()).people
  assert.equal(people.length, before + 2)
  const v2 = previewImport(parseFile(CONTRACT), people)
  assert.deepEqual([v2.fresh.length, v2.changed.length, v2.ask.length, v2.same.length], [0, 0, 0, 2])
  resetSample()
})
test('Agent 360 and the Onboarding sheet', () => {
  const a = parseFile('Rank,Agent,EID,Grade,3-Mo %,Closing %,Inbound calls,Eff AP so far\n1,Ann Lee,E1,D,71.5%,6.8%,"1,040",$900')
  assert.deepEqual(a.rows[0].stats, { close: 6.8, calls: 1040, m3: 71.5 })
  const s = parseFile('Name,Phone,Course %,Test date,Status,Favorite color\nJo Diaz,512-555-0100,60%,12/29/2026,Studying,Blue')
  assert.equal(s.kind, 'sheet')
  assert.deepEqual([s.rows[0].step, s.rows[0].course_pct, s.rows[0].exam_at, s.ignored], ['studying', 60, '2026-12-29', ['Favorite color']])
  // the sheet never overwrites what a leader set
  const v = previewImport(s, [person({ name: 'Jo Diaz', phone: '1', course_pct: 90, dates: { exam_at: '2027-01-02' } })])
  assert.equal(v.same.length, 1)
})
test('sample: every step is shown, and only our team’s leaders get the tab', async () => {
  const people = (await SAMPLE_TRACKER.load()).people
  assert.ok(people.every(p => STEP_KEYS.includes(p.step)))
  assert.ok(!teamTabsFor(true, true).some(([k]) => k === 'tracker')) // P1244: the steps are on the Agents tab
  assert.equal(teamTabFor('tracker').tab, 'agents')
})

// ── The real calls ────────────────────────────────────────────────────────────────────────────────────────────────
test('the Discord bot runs the page\'s own rules file', () => {
  assert.equal(readFileSync(new URL('../ohvara-bot/src/tracker1223.js', import.meta.url), 'utf8'), readFileSync(new URL('./lib/tracker1223.js', import.meta.url), 'utf8'))
})
test('real API: one history in words, plain RPC shapes', async () => {
  const sent = []
  const t = teamApi({ rpc: async (fn, args) => { sent.push([fn, args]); return { data: fn === 'team_tracker' ? { rules: {}, leaders: [], people: [{ id: 'a', name: 'A B', step: 'npn', states: null, carriers: [], done: {}, dates: {}, training: [], log: [
    { at: 'x', by: 'Lee', kind: 'stage', text: null, from: 'exam', to: 'npn' }, { at: 'x', by: 'Lee', kind: 'note', text: 'hi' }] }] } : { ok: true }, error: null } } }).tracker
  const d = await t.load()
  assert.deepEqual(d.people[0].log.map(g => g.text), ['Exam booked → NPN + fingerprints', 'hi'])
  assert.equal(buildRows(d.people, d.rules).length, 1)
  await t.change('a', { handler: 'x', handler_name: 'Lee' })
  await t.importSave('contracting', [{ id: null, i: 0, row: { name: 'N N', carriers: [] }, words: [], patch: { npn: '1' } }])
  assert.deepEqual(sent.slice(1), [['team_tracker_change', { p_id: 'a', p_change: { handler: 'x' } }], ['team_tracker_import', { p_kind: 'contracting', p_items: [{ id: null, name: 'N N', patch: { npn: '1' } }] }]])
})
test('Team Leaders in a file are left out; everyone else still matches', () => {
  const v = previewImport({ kind: 'agent360', rows: [{ name: 'Lee Leader', stats: { close: 1 } }, { name: 'New One', stats: { close: 2 } }] }, [], {}, ['Lee  Leader'])
  assert.deepEqual([v.skipped.length, v.fresh.map(x => x.name)], [1, ['New One']])
})
test('Recruiting: the new steps sit under Joined and can still be invited', () => {
  const apps = [{ stage: 'studying', status: 'pending' }, { stage: 'joined', status: 'pending' }, { stage: 'new', status: 'pending' }]
  assert.equal(stageCounts(apps).joined, 2); assert.equal(stageCounts(apps).open, 1)
  assert.equal(filterApps(apps, { stage: 'joined' }).length, 2); assert.ok(canInvite(apps[0])); assert.ok(!canInvite(apps[2]))
  assert.equal(new Set(PICK_STAGES.map(([k]) => k)).size, 14)
})
test('selling starts the first live day; carriers before NPN are flagged; a next check date shows', () => {
  const p = applyChange({ id: 'a', name: 'A B', step: 'signoff', dates: {}, done: {} }, { step: 'selling' }, 'Lee', '2026-12-21T15:00:00.000Z')
  assert.equal(p.dates.live_at, '2026-12-21')
  assert.equal(statusOf({ step: 'npn', step_at: new Date().toISOString(), dates: {}, carriers: [{ name: 'Americo', status: 'Completed' }] }, {}).reason, 'In Eterna before NPN + fingerprints')
  assert.equal(applyChange({ dates: {}, done: {} }, { check_at: '2026-12-28' }, 'Lee').check_at, '2026-12-28')
})
