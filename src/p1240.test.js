// P1240 — policies that need saving: what the door reads and refuses, what Eterna's words mean, and the words people see.
// The whole thing with the database: node scripts/p1240-door.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planPolicies, readDrop } from './lib/door1237.js'
import { clientOf, clsOf } from './lib/doorPolicies1240.js'
import { splitMine, splitTeam, whereWord, wordsFor } from './lib/saving1240.js'
import { botText } from './lib/doorText1237.js'

const D = '2026-12-24', R = x => ({ STATUS: 'Lapsed', 'POLICY #': 'AM100', 'CLIENT NAME': 'GOMEZ, MARIA ELENA', AGENT: 'Ana Ruiz', CARRIER: 'Americo', ST: 'TX', AP: '$1,200.00', REPORTED: '12/10/2026', ...x })
const drop = (rows, x) => readDrop({ type: 'policies', run: 'run-1', rows, ...x }, D)

test('Eterna’s own words, and the plain ones for a lapse nobody has seen there yet', () => {
  for (const [w, c] of [['UW IN PROCESS', 'underwriting'], ['UW APPROVED', 'approved'], ['UW DECLINED', 'declined'], ['PAYMENT PROCESSING', 'approved'], ['EFF PAID', 'ok'], ['Waiting on carrier', 'pending'], ['Stale', 'pending'],
    ['Pending Lapse', 'missed'], ['In grace period', 'missed'], ['NSF', 'missed'], ['Initial premium failed', 'missed'], ['Payment missed', 'missed'], ['Lapsed', 'lapsed'], ['Not taken', 'lapsed'], ['Client cancelled', 'lapsed'], ['Active', 'ok'], ['In force', 'ok'], ['Issued & Paid', 'ok'], ['Issued', 'approved'], ['Zebra', 'unknown'], ['', 'unknown']]) assert.equal(clsOf(w), c, w)
})
test('a client is a first name and one letter, whichever way round it comes', () => {
  assert.deepEqual(clientOf('GOMEZ, MARIA ELENA'), { first: 'Maria', last1: 'G' }); assert.deepEqual(clientOf('Maria Elena Gomez Jr.'), { first: 'Maria', last1: 'G' })
  assert.deepEqual(clientOf('Jane D'), { first: 'Jane', last1: 'D' }); assert.deepEqual(clientOf('<script>'), { first: null, last1: null })
  assert.ok(!/gomez|elena/i.test(JSON.stringify(drop([R()]))))
})
test('only the named columns are kept; private ones refuse the lot', () => {
  const d = drop([R({ PRODUCT: 'Term', FACE: '$100,000', Address: '1 Main St' })]); assert.ok(!/100,000|Main/.test(JSON.stringify(d.rows))); assert.match(d.notes.join(), /left out/)
  // P1284: the product comes in for the agent's own Pay page. P1289: and on the policy, for that team's leaders. It's in nothing else a run holds
  const people = [{ id: 'a', name: d.rows[0].agent, as: [d.rows[0].agent.toLowerCase()] }], acc = tie => ({ id: 'u', name: d.rows[0].agent, npn: null, mail: 'u@x.invalid', person: 'a', tie }), plan = tie => planPolicies(d, { people, pay: { people: [acc(tie)], others: [] } })
  const off = planPolicies(d, { people }), on = plan({ id: 't', npn: null, names: [d.rows[0].agent], clear: true }), asked = plan(null); assert.equal(off.items[0].row.prod, 'Term'); assert.equal(off.pay, undefined); assert.deepEqual(on.pay.products, [{ a: 'u', t: 't', k: on.items[0].row.key, prod: 'Term' }]); assert.deepEqual(asked.pay.products, [], 'the same name alone isn’t enough'); for (const x of [off, on, asked]) assert.doesNotMatch(JSON.stringify({ ...x, pay: 0, items: x.items.map(i => ({ ...i, row: { ...i.row, prod: 0 } })) }), /Term/)
  for (const x of [{ SSN: '1' }, { DOB: '1/1/50' }, { 'Bank account': '1' }, { PRODUCT: '123-45-6789' }, { 'POLICY #': '123-45-6789' }, { 'POLICY #': '4111 1111 1111 1111' }]) assert.equal(drop([R(x)]).status, 422, JSON.stringify(x))
  assert.equal(drop([R({ 'POLICY #': '1234567890123' })]).rows.length, 1, 'a long policy number is fine')
  assert.match(drop([{ AGENT: 'A B' }]).error, /Missing/); assert.equal(drop(Array(1501).fill(R())).status, 413)
})
test('no number yet, then a number: one policy; the same number under two agents: one owner', () => {
  const people = [{ id: 'a', name: 'Ana Ruiz', as: ['ana ruiz'] }, { id: 'b', name: 'Ben Cole', as: ['ben cole'] }]
  const one = planPolicies(drop([R({ 'POLICY #': '' })]), { people }); assert.match(one.items[0].row.key, /^~a\|americo/)
  const known = [{ id: 'k', key: one.items[0].row.key, p: 'a', word: 'Lapsed', cls: 'lapsed', first: 'Maria', last1: 'G', car: 'Americo', ap: 1200 }]
  const two = planPolicies(drop([R()]), { people, known }); assert.equal(two.items[0].row.id, 'k'); assert.equal(two.items[0].row.key, 'AM100')
  const both = planPolicies(drop([R({ AGENT: 'Ben Cole' }), R()]), { people, known: [{ ...known[0], key: 'AM100' }] }); assert.equal(both.items.length, 1); assert.deepEqual([both.items[0].p, both.items[0].row.also], ['a', ['b']])
  assert.equal(planPolicies(drop([R()]), { people, known: [{ ...known[0], key: 'AM100', st: 'TX', also: [] }] }).items.length, 0, 'nothing new, nothing to save')
})
test('what’s wrong, since when, what to do', () => {
  const w = x => { const o = wordsFor({ first: 'Maria', carrier: 'Americo', since: '2026-12-19', times: 1, ...x }); return `${o.what}. ${o.todo}` }
  assert.equal(w({ cls: 'missed' }), 'Payment missed Dec 19. Call Maria, get a new draft date.'); assert.match(w({ cls: 'lapsed', times: 2 }), /^Lapsed Dec 19, second time\./)
  for (const cls of ['declined', 'approved', 'underwriting', 'pending']) assert.ok(w({ cls }).length > 20 && !/undefined|null/.test(w({ cls, since: null, first: null, carrier: null })), cls)
})
test('said fixed waits for Eterna, then comes back; our team’s are apart', () => {
  const x = (id, y) => ({ id, days: 1, ...y }), s = splitMine({ leader_days: 3, items: [x('a'), x('b', { fixed: '2026-12-20' }), x('c', { fixed: '2026-12-20', days: 3 }), x('d', { vas: true })], ours: [x('e')] })
  assert.deepEqual([s.now, s.waiting, s.ours].map(l => l.map(i => i.id).join()), ['a,c', 'b', 'd,e'])
  assert.equal(splitTeam([{ level: 2 }, { level: 1 }, { level: 0 }]).pick.length, 1)
  assert.match(whereWord({ agent: 'Gus Hale', seen: false, left: true }), /left the team/); assert.match(whereWord({ agent: 'Ben Cole', seen: true, days: 4 }), /hasn’t touched it in 4 days/)
})
test('the bot is told about policies only where they’re on', () => {
  assert.ok(!/4\. POLICIES/.test(botText('u'))); assert.match(botText('u'), /client names, policy numbers/)
  const t = botText('u', { policies: true }); assert.match(t, /4\. POLICIES/); assert.match(t, /read four Eterna pages/); assert.match(t, /first letter of their last name/)
})
test('off for everyone but the test team, and nothing here writes to the policies table', () => {
  const sql = readFileSync('supabase/migrations/388_p1240_saving.sql', 'utf8'); assert.match(sql, /select id, true from public\.agent_teams where is_test/)
  assert.ok(!/(insert into|update|delete from) (public\.)?policies\b/i.test(sql))
})
