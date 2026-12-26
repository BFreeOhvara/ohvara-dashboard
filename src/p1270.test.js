// P1270 — Retention: the honest numbers, who comes first, and what Athena is told. The database half: supabase/tests/p1270_retention.sql
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { byCarrier, goalWord, leftOut, meets, percent, readAge, retentionFacts, retentionView, stepMonth, teamPercent, monthWord } from './lib/retention1270.js'
import { readDrop } from './lib/door1237.js'
import { parseFile } from './lib/trackerImport1223.js'
import { botText } from './lib/doorText1237.js'

const K = (x = {}) => ({ n: 30, n30: 30, n3: 20, all: 40, wait: 0, wait_ap: 0, old: 0, old_ap: 0, ...x })
const P = (id, name, x = {}) => ({ id, name, agent: null, gone: false, d30: 92, m3: 84, rcb: 4, k: K(), saved: { n: 0, ap: 0 }, ...x })
const I = (id, person, state, ap, x = {}) => ({ id, person, state, ap, carrier: 'Americo', cls: state === 'risk' ? 'missed' : 'lapsed', paid: true, ...x })
const D = (people, items = [], x = {}) => ({ on: true, month: '2026-12', from: '2026-11', today: '2026-12-25', one: false, me: 'u1', goals: { d30: 90, m3: 80, rcb: 10 }, read: { policies: '2026-12-25T14:00:00Z', calls: '2026-12-25T14:00:00Z', list: true }, people, items, left: '', ...x })

test('a percent only when there’s enough behind it, and never a made-up 0', () => {
  assert.deepEqual(percent('d30', null, 0, 90), { kind: 'none', text: '—', why: 'None old enough yet', ok: null, n: 0 })
  assert.equal(percent('rcb', null, 0, 10).why, 'Nothing from Eterna yet'); assert.equal(percent('m3', undefined, null, 80).text, '—')
  assert.deepEqual([percent('m3', 100, 9, 80).text, percent('m3', 100, 9, 80).ok, percent('m3', 100, 1, 80).text, percent('m3', 100, 0, 80).text], ['9 policies', null, '1 policy', 'Too few'])
  assert.deepEqual([percent('m3', 79.96, 10, 80).text, percent('m3', 0, 10, 80).text, percent('m3', 0, 10, 80).ok], ['80%', '0%', false])
  assert.equal(percent('d30', 88, null, 90).ok, false, 'no policies read: the percent still shows')
})
test('goals: at least for persistency, under for chargebacks, and none is none', () => {
  assert.deepEqual([meets('d30', 90, 90), meets('rcb', 10, 10), meets('rcb', 9.9, 10), meets('m3', 50, null)], [true, false, true, null])
  assert.deepEqual([goalWord('d30', 90), goalWord('rcb', 10), goalWord('m3', null)], ['Goal: 90%', 'Goal: under 10%', 'No goal'])
})
test('who needs help first; people Eterna says nothing about are apart', () => {
  const v = retentionView(D([P('a', 'Al'), P('b', 'Bo', { d30: 70 }), P('c', 'Cy'), P('d', 'Di'), P('e', 'Ed', { d30: null, m3: null, rcb: null, k: K({ n: 0, n30: 0, n3: 0, all: 0 }) })],
    [I('1', 'c', 'risk', 100), I('2', 'd', 'risk', 900), I('3', 'a', 'off', 5000)]))
  assert.deepEqual(v.rows.map(r => r.id), ['d', 'c', 'a', 'b']); assert.deepEqual(v.none.map(r => r.id), ['e'])
  assert.deepEqual([v.risk, v.off], [{ n: 2, ap: 1000 }, { n: 1, ap: 5000 }]); assert.deepEqual(v.rows[3].missed, ['d30'])
})
test('an empty team, and one agent with one policy', () => {
  const none = retentionView(D([], [], { read: { policies: null, calls: null, list: true } }))
  assert.deepEqual([none.rows.length, none.risk.n, none.m3.text, none.m3.why], [0, 0, '—', 'Nothing from Eterna yet'])
  const v = retentionView(D([P('a', 'Al', { d30: 100, m3: null, rcb: 0, k: K({ n: 1, n30: 1, n3: 0, all: 1 }) })]))
  assert.deepEqual([v.rows[0].pct.d30.text, v.rows[0].pct.m3.why, v.rows[0].pct.rcb.text, v.m3.kind], ['1 policy', 'None old enough yet', '1 policy', 'none'])
})
test('the team’s 3-month number counts each agent by their policies', () => {
  const a = P('a', 'Al', { m3: 90, k: K({ n3: 30 }) }), b = P('b', 'Bo', { m3: 50, k: K({ n3: 10 }) }), gone = P('g', 'Gus', { gone: true, m3: 0 })
  assert.deepEqual([teamPercent(D([]), [a, b, gone], 'm3').text, teamPercent(D([]), [a, b], 'm3').n], ['80%', 40])
  assert.equal(teamPercent(D([], [], { read: { calls: 'x', list: false } }), [a, b], 'm3').text, '70%', 'no policies read: a plain average')
})
test('by carrier: before or after the first payment', () => {
  const c = byCarrier([I('1', 'a', 'off', 10, { paid: false }), I('2', 'a', 'off', 20), I('3', 'a', 'off', 5, { carrier: 'Ethos', paid: null }), I('4', 'a', 'risk', 9, { carrier: 'NLG' })])
  assert.deepEqual(c.map(x => [x.carrier, x.n, x.before, x.after, x.unsure, x.risk]), [['Americo', 2, 1, 1, 0, 0], ['Ethos', 1, 0, 0, 1, 0], ['NLG', 0, 0, 0, 0, 1]])
})
test('says when Eterna was last read, and when that’s late', () => {
  const at = h => Date.parse('2026-12-25T14:00:00Z') + h * 3600000
  assert.deepEqual([readAge(D([]), at(20)).late, readAge(D([]), at(27)).late, readAge(D([]), at(74)).days], [false, true, 3])
  assert.equal(readAge(D([], [], { read: { policies: null, calls: null, list: true } })).at, null)
  assert.equal(readAge(D([], [], { read: { policies: '2026-12-01T00:00:00Z', calls: '2026-12-25T14:00:00Z', list: false } }), at(1)).late, false, 'policies aren’t read for this team')
  assert.deepEqual([stepMonth('2026-12', 1), stepMonth('2026-01', -1), monthWord('2026-12')], ['2027-01', '2025-12', 'December 2026'])
  assert.match(leftOut({ left: '3 policies left out: the agent isn’t on the Agents page' }), /^3 policies from Eterna aren’t counted/); assert.equal(leftOut({ left: '' }), null)
})
test('Athena is told the same numbers, and an agent’s is only theirs', () => {
  const f = retentionFacts(D([P('a', 'Al', { agent: 'u1' }), P('b', 'Bo', { m3: 60 })], [I('1', 'b', 'risk', 1200, { first: 'Maria', last1: 'G' })]), { now: Date.parse('2026-12-28T15:00:00Z') })
  assert.equal(f.people[0].name, 'Bo'); assert.equal(f.people[0].about_to_fall_off, '1 policy, $1,200 AP'); assert.match(f.people[0].persistency_3_months, /misses the goal/); assert.match(f.eterna_last_read, /3 days ago/)
  assert.ok(!/Maria/.test(JSON.stringify(f)), 'no client in it'); assert.equal(retentionFacts(null).off, true)
  const mine = retentionFacts(D([P('a', 'Al', { agent: 'u1' })], [], { one: true })); assert.equal(mine.team, undefined); assert.equal(mine.people.length, 1)
})
test('the door reads the two percents, never the dollars', () => {
  const r = readDrop({ type: 'calls', run: 'run-1', rows: [{ Agent: 'Ana Ruiz', 'Inbound calls': 4, '30-D Persist.': '92%', '3-Mo Persist.': '81%', 'RCB %': '4.5%', 'RCB AP': '$900', RCB: '$1', Debt: '$5', Comp: '110' }] }, '2026-12-25')
  assert.deepEqual([r.rows[0].calls.d30, r.rows[0].calls.m3, r.rows[0].calls.rcb], [92, 81, 4.5]); assert.ok(!/900|110/.test(JSON.stringify(r.rows)))
  assert.equal(readDrop({ type: 'calls', run: 'run-1', rows: [{ Agent: 'Ana Ruiz', 'Inbound calls': 4 }] }, '2026-12-25').rows[0].calls.d30, null, 'an empty cell is nothing, not 0')
  assert.match(botText('u'), /"30-D Persist\.":"92%".*"RCB %":"4%"/); assert.match(botText('u'), /Never send RCB AP/)
  const f = parseFile('Agent,3-Mo %,30-D %,RCB %,Closing %,Inbound calls\nAna Ruiz,81%,92%,4%,9%,30'); assert.deepEqual(f.rows[0].stats, { close: 9, calls: 30, m3: 81, d30: 92, rcb: 4 })
})
test('off for everyone but the test team', () => {
  const sql = readFileSync('supabase/migrations/396_p1270_retention.sql', 'utf8')
  assert.match(sql, /select id, coalesce\(is_test, false\), 90, 80, 10 from public\.agent_teams where kind = 'house'/); assert.ok(!/(insert into|update|delete from) (public\.)?(policies|save_policies|save_log)\b/i.test(sql))
})

// ── Where it shows ───────────────────────────────────────────────────────────────────────────────────────────────────────
import { teamTabsFor, teamTabFor } from './lib/team1120.js'
import { agentIndex } from './template/findIndex.js'
import { helpFor } from './template/helpFaq.js'
import { KEEPS, packKeeps } from '../scripts/sync-athena.mjs'
import { toolsFor, sent, runTool, PAGES } from '../supabase/functions/athena/tools.js'
import { deskOf, systemText } from '../supabase/functions/athena/core.js'
import { world, NOW } from '../scripts/athenaWorld1235.mjs'

test('policies never read is said, never shown as 0', () => {
  const read = { policies: null, calls: '2026-12-25T14:00:00Z', list: true }, d = D([P('a', 'Al', { k: K({ n: 0, n30: 0, n3: 0, all: 0 }) })], [], { read })
  assert.equal(retentionView(D([P('a', 'Al')], [I('1', 'a', 'off', 50)], { read })).unread, false, 'there are some, so they count')
  assert.equal(retentionView(d).unread, true); assert.equal(retentionView(D([P('a', 'Al')])).unread, false)
  assert.equal(retentionFacts(d, { now: Date.parse('2026-12-25T15:00:00Z') }).team.about_to_fall_off, 'nothing from Eterna yet')
})
test('the tab, search and Help show it only where it’s on', () => {
  const tabs = (...a) => teamTabsFor(...a).map(([k]) => k)
  assert.deepEqual(tabs(false, true, true), ['agents', 'board', 'retention', 'recruit']); assert.ok(!tabs(true, true, false).includes('retention') && !tabs(true, false).includes('retention'))
  assert.deepEqual(teamTabFor('retention'), { tab: 'retention' })
  const idx = x => agentIndex({ team: true, has: () => true, ...x }).map(e => e.id)
  assert.ok(idx({ retention: true }).includes('p-team-retention') && !idx({}).includes('p-team-retention'))
  const help = c => helpFor({ known: true, ...c }).map(h => h.id)
  assert.ok(help({ leader: true, house: true, retention: 'team' }).includes('retention') && !help({ leader: true, house: true }).includes('retention'))
  assert.ok(help({ member: true, retention: 'own' }).includes('myretention') && !help({ member: true }).includes('myretention') && !help({ leader: true, retention: 'team' }).includes('myretention'))
})
test('the server’s packed copy is up to date', async () => assert.equal(readFileSync(KEEPS, 'utf8').replaceAll('\r', '') === await packKeeps(), true, 'run: npm run sync:athena'))
test('Athena only has it where it’s on, and only says what the database gives this person', async () => {
  const has = f => toolsFor(f).some(t => t.name === 'retention'); const pages = f => toolsFor(f).find(t => t.name === 'open_page').input_schema.properties.page.enum
  assert.ok(!has({}) && !pages({}).includes('p-team-retention') && !/persistency/i.test(JSON.stringify(sent({})))); assert.ok(PAGES['p-team-retention'])
  assert.ok(has({ retention: 'own' }) && !pages({ retention: 'own' }).includes('p-team-retention') && pages({ retention: 'team' }).includes('p-team-retention'))
  const w = world(); w.RPC.retention_on = () => 'own'; w.RPC.retention_for_me = () => D([P('a', 'Al Ray', { agent: 'agent-dana' })], [I('1', 'a', 'risk', 900, { first: 'Zelda', last1: 'Q' })], { one: true })
  const desk = await deskOf({ ...w.ctx, now: NOW, text: 'how’s my retention?' }); assert.equal(desk.f.retention, 'own')
  const r = await runTool(desk, 'retention', {}); assert.equal(r.whose, 'only their own numbers'); assert.match(JSON.stringify(r), /1 policy, \$900 AP/); assert.doesNotMatch(JSON.stringify(r), /Zelda/)
  assert.match(systemText(desk.f), /use the retention tool/)
  const off = world(); const d2 = await deskOf({ ...off.ctx, now: NOW, text: 'hi' }); assert.equal(d2.f.retention, null); assert.match((await runTool(d2, 'retention', {})).error, /no such tool/); assert.doesNotMatch(systemText(d2.f), /retention tool/)
  const out = await deskOf({ ...w.ctx, now: NOW, text: 'hi', voice: {} }); assert.equal(out.f.retention, null, 'out loud she has no tool for it')
})
