// P1289 — everybody in Eterna is in Ohvara: who a row is about, who comes in, who doesn't, and what a leader is asked. Made-up people only.
// The database half: supabase/tests/p1289_everybody.sql. Both together, 60 people: node scripts/p1289-door.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import process from 'node:process'
import { keyOf, planDrop, readDrop } from './lib/door1237.js'
import { joinsOf, whoAll, whoIs } from './lib/doorPeople1289.js'
import { looksLike, sameFirst } from './lib/names1289.js'
import { planPolicies, policyKey } from './lib/doorPolicies1240.js'
import { findQuiet, hasSubs, onDay, policyState, quietLists, readEterna, sameInEterna, stageWord, standsOf, statesWord, subOf, subWord, submittedBy, sumOf } from './lib/eterna1289.js'
import { DEFAULT_RULES, statusOf } from './lib/tracker1223.js'
import { teamPeople } from './lib/team1244.js'

const D = '2026-12-30', row = (name, x) => ({ name, npn: null, phone: null, email: null, ...x }), onb = (name, status, x) => row(name, { onb: { status, at: '2026-12-20' }, ...x }), con = (name, x) => row(name, { cars: [], states: null, program: null, ...x })
let n = 0; const id = () => `new-${++n}`
const plan = (type, rows, x) => planDrop({ type, day: D, got: rows.length, total: rows.length, rows }, { people: [], id, ...x })
// what the database would have after a run, for the next one
const after = (people, p) => [...people.map(q => (p.tags[q.id] ? { ...q, as: [...new Set([...(q.as || []), ...p.tags[q.id].as])], seen: { ...q.seen, ...(p.tags[q.id].npn ? { npn: true } : {}) } } : q)),
  ...p.items.filter(i => i.new).map(({ new: x }) => ({ id: x.id, name: x.name, npn: x.npn, email: x.email, as: x.as, carriers: [], out: 'eterna', seen: { npn: !!x.npn, contracting: D } }))]

test('the first read brings everybody, the same read again brings nobody and asks nothing', () => {
  const rows = [con('Ada Moss', { npn: '20010001' }), con('Ben Holt', { npn: '20010002' }), con('Cal Reed')], a = plan('contracting', rows), people = after([], a), b = plan('contracting', rows, { people })
  assert.deepEqual([a.items.length, a.fresh, a.asks.length, a.others.length], [3, 3, 0, 0]); assert.deepEqual([b.items.length, b.fresh, b.asks.length, b.found.length], [0, 0, 0, 3])
  assert.ok(a.items.every(i => i.p === i.new.id && i.words[0] === 'New from Eterna')); assert.ok(a.full); assert.equal(planDrop({ type: 'contracting', day: D, got: 3, total: null, rows }, { people: [] }).full, false, 'Eterna didn’t say how many, so nobody is gone')
})
test('onboarding: everybody but the Invalid ones; the calls page alone brings nobody', () => {
  const p = plan('onboarding', [onb('Ada Moss', 'Approved'), onb('Ivy Lane', 'Invalid')]); assert.deepEqual([p.items.map(i => i.name), p.others.map(o => [o.name, o.status])], [['Ada Moss'], [['Ivy Lane', 'Invalid']]])
  const c = plan('calls', [row('Zed Orr', { calls: { calls: 3 } })]); assert.deepEqual([c.items.length, c.others.length], [0, 1])
  // Invalid now, and here already: they stay
  assert.equal(plan('onboarding', [onb('Ada Moss', 'Invalid')], { people: after([], p) }).found.length, 1)
})
test('the same name in Ohvara proves nothing: asked once, and the answer stands in every later read', () => {
  const people = [{ id: 'o', name: 'Ada Moss', carriers: [] }], rows = [con('Ada Moss', { npn: '20010001' })], a = plan('contracting', rows, { people }); assert.deepEqual([a.items.length, a.asks[0].options], [0, ['o']])
  const yes = { answers: [{ key: 'ada moss', npn: '20010001', person_id: 'o' }] }; assert.deepEqual(whoIs(rows[0], people, yes.answers), { id: 'o', by: 'told' })
  const no = [{ key: 'ada moss', npn: '20010001', person_id: null, of: ['o'] }]; assert.deepEqual(whoIs(rows[0], people, no), { fresh: true, not: ['o'] })
  assert.deepEqual(plan('contracting', rows, { people, answers: no }).items[0].new.not, ['o'], 'and the database is told it’s none of those')
  // "Someone else" is somebody new, and the next read knows them
  const two = [...people, { id: 'x', name: 'Ada Moss', npn: '20010001', as: ['ada moss'], out: 'eterna' }]; assert.equal(whoIs(rows[0], two, no).id, 'x'); assert.equal(whoIs(con('Ada Moss'), two, [{ key: 'ada moss', npn: null, person_id: null, of: ['o'] }]).id, 'x')
})
test('two people with one name in Eterna: two rows, never one; a page with names alone asks which', () => {
  const a = plan('contracting', [con('Mia Cole', { npn: '20010008' }), con('Mia Cole', { npn: '20010009' })]), people = after([], a); assert.equal(a.fresh, 2)
  const b = plan('calls', [row('Mia Cole', { calls: { calls: 4 } })], { people }); assert.deepEqual([b.items.length, b.asks[0].options.length], [0, 2])
  assert.deepEqual(whoIs(row('Mia Cole'), people, [{ key: 'mia cole', npn: null, person_id: null, unsure: true, of: people.map(p => p.id) }]), { no: true }, 'a leader wasn’t sure: left out, never a third one')
  // an answer is about the people there were
  { const [a, b] = people.map(p => p.id), third = { id: 'c', name: 'Mia Cole', npn: '20010077', as: ['mia cole'], out: 'eterna' }, said = x => [{ key: 'mia cole', npn: null, of: [a, b], person_id: null, ...x }]
  assert.deepEqual(whoIs(row('Mia Cole'), [...people, third], said({ unsure: true })), { ask: [a, b, 'c'], again: true }, 'a third one with that name: asked once more, never theirs by itself')
  assert.deepEqual(whoIs(row('Mia Cole'), [...people, third], said({ person_id: a })), { ask: [a, b, 'c'], again: true }, 'everybody who has that name, so one answer settles it for all of them'); assert.deepEqual(whoIs(row('Mia Cole'), people, said({ person_id: a })), { id: a, by: 'told' })
  assert.deepEqual(whoIs(con('Mia Cole', { npn: third.npn }), [...people, third], said({ person_id: a })), { id: 'c', by: 'npn' }); assert.deepEqual(whoIs(row('Mia Cole'), [people[0]], said({ unsure: true })), { id: a, by: 'eterna' }, 'the two were joined since')
  assert.deepEqual(whoIs(row('Mia Cole'), [{ ...people[0], out: 'left' }, people[1]]).ask, [a, b], 'taken off the list, and still in Eterna: the name alone can be either'); assert.equal(whoIs(row('Mia Cole'), [{ ...people[0], npn: null, out: 'left' }, people[1]]).id, b) }
  // neither has a number: two on one page are asked, never put together
  const c = plan('contracting', [con('Mia Cole', { email: 'a@x.invalid' }), con('Mia Cole', { email: 'b@x.invalid' })]); assert.equal(c.fresh, 2)
})
test('an email or a phone needs a name that’s alike: a leader’s own email on a recruit’s line is asked', () => {
  const people = [{ id: 'b', name: 'Bo Stone', email: 'bo@x.invalid', phone: '+15125550111', carriers: [] }]
  assert.deepEqual(whoIs(onb('Bo A Stone', 'Approved', { email: 'bo@x.invalid' }), people), { id: 'b', by: 'email' }); assert.deepEqual(whoIs(onb('Rue Vance', 'Approved', { email: 'bo@x.invalid' }), people).ask, ['b']); assert.deepEqual(whoIs(con('Rue Vance', { phone: '5125550111' }), people).ask, ['b'])
  // no was said: they're new, and that email isn't theirs
  const p = plan('onboarding', [onb('Rue Vance', 'Approved', { email: 'bo@x.invalid' })], { people, answers: [{ key: 'rue vance', npn: null, person_id: null, of: ['b'] }] }); assert.deepEqual([p.fresh, p.items[0].new.email], [1, null])
  // one email on two lines says nothing about either
  assert.deepEqual(plan('onboarding', [onb('Rue Vance', 'Approved', { email: 'bo@x.invalid' }), onb('Bo Stone', 'Approved', { email: 'bo@x.invalid' })], { people }).asks.map(a => a.options), [['b']])
})
test('two rows in Ohvara with one license number: asked once, then the answer decides', () => {
  const people = [{ id: 'a', name: 'Ada Moss', npn: '20010001' }, { id: 'b', name: 'A Moss', npn: '20010001' }], r = con('Ada Moss', { npn: '20010001' })
  assert.deepEqual(whoIs(r, people).ask, ['a', 'b']); assert.deepEqual(whoIs(r, people, [{ key: 'ada moss', npn: '20010001', person_id: 'b' }]), { id: 'b', by: 'told' }); assert.deepEqual(whoIs(r, people, [{ key: 'ada moss', npn: '20010001', person_id: null, unsure: true, of: ['a', 'b'] }]), { no: true })
})
test('somebody a leader took off stays off, and is nobody new', () => {
  const people = [{ id: 'g', name: 'Gus Hale', npn: '20010005', as: ['gus hale'], out: 'left', carriers: [] }], p = plan('contracting', [con('Gus Hale', { npn: '20010005', program: 'Spark' })], { people }); assert.deepEqual([p.items.length, p.fresh, p.asks.length, p.found], [0, 0, 0, ['g']])
  assert.equal(plan('calls', [row('Gus Hale', { calls: { calls: 1 } })], { people }).fresh, 0)
  // with somebody on the team by that name too, it's the one on the team
  assert.equal(whoIs(row('Gus Hale'), [...people, { id: 'h', name: 'Gus Hale', as: ['gus hale'] }]).id, 'h')
})
test('Contracting without numbers first, with numbers later: one person, not two', () => {
  const people = after([], plan('contracting', [con('Ada Moss')])), rows = [con('Ada Moss', { npn: '20010001' })], b = plan('contracting', rows, { people }); assert.deepEqual([b.fresh, b.found[0]], [0, people[0].id])
  // Onboarding had the number, Contracting didn't yet: two rows that turn out to be one
  const both = [{ id: 'w', name: 'Ada Moss', npn: '20010001', as: ['ada m'], out: 'eterna', seen: { onboarding: D, npn: true } }, { id: 'q', name: 'Ada Moss', as: ['ada moss'], out: 'eterna', seen: { contracting: D } }]
  assert.deepEqual(joinsOf(rows, whoAll(rows, { people: both }), { people: both }), [['w', 'q']]); assert.deepEqual(joinsOf([...rows, con('Ada Moss', { npn: '20010002' })], whoAll([...rows, con('Ada Moss', { npn: '20010002' })], { people: both }), { people: both }), [], 'two of that name on the page: nobody is put together')
  // a leader said about that license number that it isn't them, or was asked which of the two it is
  for (const [a, n] of [[{ npn: '20010001', person_id: null, of: ['q'] }, 0], [{ npn: null, person_id: 'q', of: ['q', 'w'] }, 0], [{ npn: null, person_id: null, of: ['z'] }, 1], [{ npn: '20010009', person_id: null, of: ['q'] }, 1]]) { const c = { people: both, answers: [{ key: 'ada moss', ...a }] }; assert.equal(joinsOf(rows, whoAll(rows, c), c).length, n, JSON.stringify(a)) }
})
test('policies: the agent comes in with them, once; a name two people have is asked, and nothing of it is lost quietly', () => {
  const R = (agent, num, x) => ({ STATUS: 'UW APPROVED', 'POLICY #': num, 'CLIENT NAME': 'Maria G', AGENT: agent, CARRIER: 'Americo', ST: 'TX', AP: '$1,200.00', REPORTED: '12/10/2026', PRODUCT: 'Term 20', ...x })
  const drop = l => readDrop({ type: 'policies', run: 'run-1', total: l.length, rows: l }, D), pol = (l, x) => planPolicies(drop(l), { people: [], known: [], id, ...x })
  const p = pol([R('Uma Wells', 'A100'), R('Uma Wells', 'A101'), R('Vic Orr', 'A102')]); assert.deepEqual([p.fresh, p.items.length, p.items.filter(i => i.new).length, new Set(p.items.map(i => i.p)).size, p.strangers], [2, 3, 2, 2, 0]); assert.equal(p.items[0].row.prod, 'Term 20')
  const two = [{ id: 'a', name: 'Mia Cole', npn: '1', as: ['mia cole'] }, { id: 'b', name: 'Mia Cole', npn: '2', as: ['mia cole'] }], q = pol([R('Mia Cole', 'A100'), R('Mia Cole', 'A101')], { people: two }); assert.deepEqual([q.items.length, q.asks.length, q.strangers, q.unsure], [0, 1, 2, 0])
  const u = pol([R('Mia Cole', 'A100')], { people: two, answers: [{ key: 'mia cole', npn: null, person_id: null, unsure: true, of: ['a', 'b'] }] }); assert.deepEqual([u.items.length, u.asks.length, u.strangers, u.unsure], [0, 0, 0, 1])
  const off = pol([R('Gus Hale', 'A100')], { people: [{ id: 'g', name: 'Gus Hale', as: ['gus hale'], out: 'left' }] }); assert.deepEqual([off.fresh, off.items[0].p], [0, 'g'], 'somebody who left: their policy is still in, on their row')
})
test('a license number somebody only typed needs the name with it; the one Eterna has for them never does', () => {
  const bea = con('Bea Cole', { npn: '20010003' }), typed = n => ({ id: 'a', name: n, npn: '20010003', carriers: [] })
  assert.deepEqual(whoIs(bea, [typed('Ana Agent')]), { ask: ['a'] }, 'Ana typed Bea’s number: a leader is asked, and nothing of Bea’s lands on her'); assert.deepEqual(whoIs(con('Ben Zorn', { npn: '20010003' }), [typed('Ben Mate')]), { ask: ['a'] }, 'the same first name isn’t enough')
  for (const n of ['Bea Cole', 'Beatriz Cole', 'Bea M. Cole', 'Bea']) assert.deepEqual(whoIs(bea, [typed(n)]), { id: 'a', by: 'npn' }, n)
  assert.deepEqual(whoIs(con('Bea Married', { npn: '20010003' }), [{ ...typed('Bea Cole'), as: ['bea cole'], seen: { npn: true } }]), { id: 'a', by: 'npn' }, 'a new last name, and Eterna had that number for her already')
  const own = { id: 'b', name: 'Bea Cole', npn: '20010003', as: ['bea cole'], out: 'eterna', seen: { npn: true } }; assert.deepEqual(whoIs(bea, [typed('Bea Cole'), own]), { id: 'b', by: 'npn' }, 'Eterna’s own wins over a typed one')
  assert.deepEqual(whoIs(bea, [typed('Bea Cole'), { ...own, npn: null, seen: {} }]), { ask: ['a', 'b'] }, 'only typed, and Eterna has somebody under that very name already')
  // typed by somebody for themselves: a question, also with the very same name. Anybody with the sign-up link can type both
  assert.deepEqual(whoIs(bea, [{ ...typed('Bea Cole'), typed: true }]), { ask: ['a'] }); assert.deepEqual(whoIs(bea, [{ ...typed('Bea Cole'), typed: true }], [{ key: 'bea cole', npn: '20010003', person_id: 'a', of: ['a'] }]), { id: 'a', by: 'told' })
  assert.deepEqual(whoIs(bea, [{ ...typed('Bea Cole'), typed: true }], [{ key: 'bea cole', npn: '20010003', person_id: null, of: ['a'] }]), { fresh: true, not: ['a'] })
  // "Someone else": they come in by themselves, with that number
  const p = plan('contracting', [bea], { people: [typed('Ana Agent')], answers: [{ key: 'bea cole', npn: '20010003', person_id: null, of: ['a'] }] }); assert.deepEqual([p.fresh, p.items[0].new.npn], [1, '20010003'])
})
test('a couple with one email or phone: only the same first name is them, or the short one for it', () => {
  const adam = { id: 'a', name: 'Adam Moss', email: 'moss@x.invalid', phone: '+15125550111', carriers: [] }
  assert.deepEqual(whoIs(onb('Jane Moss', 'Approved', { npn: '20010007', email: 'moss@x.invalid' }), [adam]), { ask: ['a'] }); assert.deepEqual(whoIs(onb('Jane Moss', 'Approved', { phone: '5125550111' }), [adam]), { ask: ['a'] })
  assert.deepEqual(whoIs(onb('Adam Moss-Lee', 'Approved', { email: 'moss@x.invalid' }), [adam]), { id: 'a', by: 'email' })
  for (const [a, b, yes] of [['Mike Stone', 'Michael Stone', 1], ['Ana Agent', 'Ana Married', 1], ['Bob Lee', 'Roberto Lee', 1], ['Juan Cruz', 'Juana Cruz', 0], ['Chris Moss', 'Christina Moss', 0], ['Anthony Lee', 'Antonio Lee', 0], ['John Moss', 'John Moss Jr', 0], ['J Moss', 'Jane Moss', 0]]) assert.equal(sameFirst(a, b), !!yes, `${a} / ${b}`)
})
test('a name alone that can mean somebody else too is asked, never guessed', () => {
  const two = { id: 't', name: 'Sam Same', npn: '20010011', as: ['sam same'], seen: { npn: true } }, sam = row('Sam Same')
  assert.deepEqual(whoIs(sam, [two]), { id: 't', by: 'eterna' }); assert.deepEqual(whoIs(sam, [two, { id: 'o', name: 'Sam Same' }]), { ask: ['t', 'o'] }, 'a teammate with that name Eterna never named'); assert.equal(whoIs(sam, [two, { id: 'o', name: 'Sam Same', out: 'left' }]).id, 't')
  // Contracting has a second one with another number, and a leader hasn't said yet who that is
  const open = [{ key: 'sam same', npn: '20010012', of: ['o'], who: ['lead'] }], kin = { id: 'o', name: 'Samuel Same' }; assert.deepEqual(whoIs(sam, [two, kin], [], { open }), { ask: ['t', 'o'], who: ['lead'] }); assert.equal(whoIs(sam, [two, kin], [], { open: [{ ...open[0], npn: two.npn }] }).id, 't')
  assert.deepEqual(whoIs(sam, [two, { id: 'l', name: 'Sam Same', out: 'left' }], [], { open: [{ ...open[0], of: ['l'], who: [] }] }), { ask: ['t', 'l'] }, 'the other one is asked about somebody who left: still two of them in Eterna')
  // two agents under one name on Contracting: each is asked. Onboarding has one of them, with their number: that settles nothing, the question stays
  const seven = { ...row('Ann Vance'), npn: '26005807' }, known = { id: 'q', name: 'Ann Vance', as: ['ann vance'], out: 'eterna', seen: { policies: 'x' } }, both = ['26005803', '26005807'].map(npn => ({ key: 'ann vance', npn, of: ['q'], who: [] }))
  assert.deepEqual(whoIs(seven, [known], [], { open: both }), { ask: ['q'] }); assert.equal(whoIs(seven, [known]).id, 'q', 'with no question open the name Eterna wrote is enough')
  assert.deepEqual(whoIs(seven, [known, { id: 't', name: 'Ann Vance' }], [], { open: [{ ...both[1], of: ['t'] }] }), { ask: ['q', 't'] }, 'whoever was asked about stays in it')
  assert.deepEqual(whoIs(seven, [known, { id: 't', name: 'Ann Vance', npn: '26005803', seen: { npn: true } }], [], { open: [{ ...both[1], of: ['t'] }] }), { ask: ['q'] }, 'but not with another license number')
  // somebody Invalid stays out, and has the same name and a number of their own: Policies says only the name, so it's asked. Not when nobody here has a number yet: that can be them
  assert.deepEqual(whoIs(sam, [two], [], { others: [{ key: 'sam same', npn: '20010019' }] }), { ask: ['t'] }); assert.equal(whoIs(sam, [two], [], { others: [{ key: 'sam same', npn: two.npn }, { key: 'sam other', npn: '20010019' }] }).id, 't')
  assert.equal(whoIs(sam, [{ ...two, npn: null }], [], { others: [{ key: 'sam same', npn: '20010019' }] }).id, 't'); assert.deepEqual(whoIs(sam, [two], [{ key: 'sam same', npn: null, person_id: 't', of: ['t'] }], { others: [{ key: 'sam same', npn: '20010019' }] }), { id: 't', by: 'told' }, 'asked once')
  assert.deepEqual(whoIs(sam, [two, kin], [{ key: 'sam same', npn: null, person_id: 't', of: ['t', 'o'] }], { open }), { id: 't', by: 'told' }, 'said once, with both to choose from: it stands')
  // three with one name: whoever is picked, the same read asks nothing again
  const l = ['a', 'b', 'c'].map((k, i) => ({ id: k, name: 'Mia Cole', npn: `2001002${i}`, as: ['mia cole'], out: 'eterna', seen: { npn: true } })), first = whoIs(row('Mia Cole'), l); assert.deepEqual(first, { ask: ['a', 'b', 'c'] })
  const more = [...l, { ...l[0], id: 'd', npn: '20010029' }], again = whoIs(row('Mia Cole'), more, [{ key: 'mia cole', npn: null, person_id: 'b', of: first.ask }]); assert.deepEqual(again, { ask: ['b', 'a', 'c', 'd'], again: true })
  for (const x of again.ask) assert.equal(whoIs(row('Mia Cole'), more, [{ key: 'mia cole', npn: null, person_id: x, of: again.ask }]).id, x)
})
test('a policy that’s here stays with who has it while a leader is asked: read as usual, never gone', () => {
  const R = (agent, num, x) => ({ STATUS: 'UW APPROVED', 'POLICY #': num, 'CLIENT NAME': 'Maria G', AGENT: agent, CARRIER: 'Americo', ST: 'TX', AP: '$1,200.00', REPORTED: '12/10/2026', ...x }), LAPSED = { STATUS: 'LAPSED - 12/20/2026' }
  const pol = (l, x) => planPolicies(readDrop({ type: 'policies', run: 'run-1', total: l.length, rows: l }, D), { people: [], known: [], id, ...x }), ana = { id: 'a', name: 'Ana Agent', as: ['ana agent'], seen: { policies: D } }
  const known = [{ id: 'k1', key: policyKey('A100'), p: 'a', word: 'UW APPROVED', cls: 'approved', first: 'Maria', last1: 'G', car: 'Americo', ap: 1200 }]
  const p = pol([R('Ana Married', 'A100', LAPSED), R('Ana Married', 'A999')], { people: [ana], known })
  assert.deepEqual([p.fresh, p.asks.map(a => [a.key, a.options]), p.items.map(i => [i.p, i.row.cls]), p.seen, p.strangers, p.found], [0, [['ana married', ['a']]], [['a', 'lapsed']], [policyKey('A100')], 1, []])
  // a leader wasn't sure, or it's a teammate Eterna never named: the same
  for (const x of [{ people: [ana, { ...ana, id: 'b' }], answers: [{ key: 'ana agent', npn: null, person_id: null, unsure: true, of: ['a', 'b'] }] }, { people: [{ id: 'a', name: 'Ana Agent' }] }]) { const q = pol([R('Ana Agent', 'A100', LAPSED)], { known, ...x }); assert.deepEqual([q.items.map(i => [i.p, i.row.cls]), q.seen, q.strangers + q.unsure], [[['a', 'lapsed']], [policyKey('A100')], 0]) }
  // no number yet: found again by its client, carrier and AP
  const none = pol([R('Ana Agent', '', LAPSED)], { people: [{ id: 'a', name: 'Ana Agent' }], known: [{ ...known[0], key: '~a|x' }] }); assert.deepEqual([none.items[0]?.row.id, none.seen.includes('~a|x')], ['k1', true])
  // "Someone else": it's theirs now
  const no = pol([R('Ana Married', 'A100')], { people: [ana], known, answers: [{ key: 'ana married', npn: null, person_id: null, of: ['a'] }] }); assert.deepEqual([no.fresh, no.asks.length, no.items[0].words[0]], [1, 0, 'Maria G., Americo: now theirs'])
  // whoever had it deleted their account: that row is never a question. Whoever Eterna shows comes in with it, and while somebody with a name like it is asked about, it isn't gone
  const left = { id: 'a', name: 'Deleted user', out: 'left', as: [], seen: {} }, back = pol([R('Ana Agent', 'A100')], { people: [left], known }); assert.deepEqual([back.fresh, back.asks.length, back.items.map(i => [i.new?.name, i.words[0]])], [1, 0, [['Ana Agent', 'Maria G., Americo: now theirs']]])
  const near = pol([R('Ana Q Agent', 'A100', LAPSED)], { people: [left, { id: 'c', name: 'Ana Agent' }], known }); assert.deepEqual([near.asks.map(a => a.options), near.items.map(i => [i.p, i.row.cls]), near.seen], [[['c']], [['a', 'lapsed']], [policyKey('A100')]])
})
test('a name without a-z letters is a name: they come in, and their policies find them', () => {
  assert.deepEqual(['José O’Neil', 'Иван Smith', 'Пётр Smith', '李 小龙', 'ANA  LOPEZ (NPN 1)', 'Łukasz Nowak', '', null].map(keyOf), ['jose oneil', 'иван smith', 'пётр smith', '李 小龙', 'ana lopez', 'ukasz nowak', '', ''])
  const a = plan('contracting', [con('李 小龙', { npn: '20010031' }), con('王 芳', { npn: '20010032' })]), people = after([], a); assert.deepEqual([a.fresh, people.map(p => p.as)], [2, [['李 小龙'], ['王 芳']]])
  const l = [['李 小龙', 'A100'], ['Uma Wells', 'A101'], ['王 芳', 'A102'], ['赵 云', 'A103']].map(([agent, num]) => ({ STATUS: 'UW APPROVED', 'POLICY #': num, 'CLIENT NAME': 'Maria G', AGENT: agent, CARRIER: 'Americo', AP: '$900' }))
  const p = planPolicies(readDrop({ type: 'policies', run: 'run-1', total: 4, rows: l }, D), { people, known: [], id }); assert.deepEqual([p.items.length, p.fresh, p.asks.length, p.items[0].p, p.items[2].p], [4, 2, 0, people[0].id, people[1].id])
})
test('known by the name alone, and Contracting has that name twice: each is asked. Somebody who left keeps their license number, and nothing else moves', () => {
  const q = { id: 'q', name: 'Sam Same', as: ['sam same'], out: 'eterna', carriers: [], seen: { policies: D } }, rows = [con('Sam Same', { npn: '20010011' }), con('Sam Same', { npn: '20010012' })]
  const p = plan('contracting', rows, { people: [q] }); assert.deepEqual([p.items.length, p.asks.map(a => [a.npn, a.options])], [0, [['20010011', ['q']], ['20010012', ['q']]]]); assert.equal(plan('contracting', rows.slice(0, 1), { people: [q] }).found[0], 'q')
  const left = { id: 'l', name: 'Sam Same', email: 'sam@x.invalid', out: 'left', carriers: [] }, o = plan('onboarding', [onb('Sam Same', 'Approved', { npn: '20010011', email: 'sam@x.invalid' })], { people: [left] })
  assert.deepEqual(o.items, [{ p: 'l', name: 'Sam Same', words: ['License number added'], row: { name: 'Sam Same', npn: '20010011' } }]); assert.deepEqual(plan('onboarding', [onb('Sam Same', 'Approved', { npn: '20010011', email: 'sam@x.invalid' })], { people: [{ ...left, npn: '20010011' }] }).items, [])
})
test('Onboarding never gives a license number to a name only Policies had, before Contracting came in whole: it can be a namesake', () => {
  const q = { id: 'q', name: 'Sam Same', as: ['sam same'], out: 'eterna', carriers: [], seen: { policies: '2026-12-29T14:05:00+00:00' } }, rows = [onb('Sam Same', 'Approved', { npn: '20010011' })], go = (x, c) => plan('onboarding', rows, { people: [{ ...q, ...x }], ...c })
  for (const c of [{}, { whole: {} }, { whole: { contracting: '2026-12-29T14:00:00+00:00' } }]) assert.deepEqual([go({}, c).items.length, go({}, c).others.length, go({}, c).found], [0, 1, []])
  assert.deepEqual(go({}, { whole: { contracting: '2026-12-29T18:30:00+00:00' } }).found, ['q']); assert.deepEqual(go({ npn: '20010011' }, {}).found, ['q']); assert.deepEqual(go({ seen: { contracting: '2026-12-29T14:00:00+00:00' } }, {}).found, ['q']); assert.deepEqual(go({ seen: undefined }, {}).found, ['q'])
})
test('500 agents and 1,500 policies are planned well inside what the door may use', () => {
  const nm = i => `${['Ada', 'Ben', 'Cal', 'Dee', 'Eli'][i % 5]}${'abcdefghij'[i % 10]} ${'KLMNOPQRST'[Math.floor(i / 10) % 10]}ar${'abcdefghij'[Math.floor(i / 100)]}son`, people = Array.from({ length: 500 }, (_, i) => ({ id: `p${i}`, name: nm(i), npn: String(20030000 + i), as: i % 2 ? [nm(i).toLowerCase()] : [], carriers: [], seen: { contracting: D } }))
  const rows = Array.from({ length: 1500 }, (_, i) => ({ STATUS: 'UW APPROVED', 'POLICY #': `P${1000 + i}`, 'CLIENT NAME': 'Maria G', AGENT: nm(i % 500), CARRIER: 'Americo', AP: '$900' })), known = rows.map((r, i) => ({ id: `k${i}`, key: policyKey(r['POLICY #']), p: `p${i % 500}`, word: 'UW APPROVED', cls: 'approved', first: 'Maria', last1: 'G', car: 'Americo', ap: 900 }))
  const drop = readDrop({ type: 'policies', run: 'run-1', total: 1500, rows }, D), t = process.cpuUsage(), p = planPolicies(drop, { people, known, id }), ms = process.cpuUsage(t).user / 1000
  assert.equal(p.seen.length, 1500); assert.ok(ms < 900, `${Math.round(ms)} ms`)
})
test('more new people at once than a team grows in a day is held; the first read never is', () => {
  const many = k => Array.from({ length: k }, (_, i) => con(`Person ${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'abcdefghijklmnopqrstuvwxyz'[Math.floor(i / 26)]} Lastname`, { npn: String(20020000 + i) }))
  const a = plan('contracting', many(60)); assert.equal(a.odd, null); const people = after([], a).map(p => ({ ...p, seen: { contracting: D, npn: true } }))
  assert.equal(plan('contracting', [...many(60), ...many(75).slice(60)], { people }).odd, null); assert.match(plan('contracting', many(80), { people }).odd, /20 people nobody has seen/)
})

// ---- the page ----
const Q = (id, name, x) => ({ id, name, npn: null, email: null, step: 'contracting', program: null, states: 0, done: 0, sent: 0, status: null, at: null, moved: null, sold: null, gone: null, only: false, ...x })
const E = (people, subs = {}, x) => ({ today: D, list: true, sums: { month: [2, 300], last: [1, 50], all: [4, 450] }, subs, people, ...x })
test('the page opens on who sold or moved in the last 60 days; the rest, then who’s gone, are behind one line', () => {
  const e = E([Q('a', 'Zoe Ash', { moved: '2026-12-29' }), Q('b', 'Ann Bee', { moved: '2026-10-31' }), Q('c', 'Cy Cole', { moved: '2026-10-30' }), Q('d', 'Abe Dun', { gone: '2026-12-28', moved: '2026-12-27' }), Q('f', 'Bo Fay'), Q('g', 'Al Gee', { moved: '2026-12-29' })])
  const { near, more } = quietLists(e); assert.deepEqual([near.map(p => p.id), more.map(p => p.id)], [['g', 'a', 'b'], ['f', 'c', 'd']], '60 days is in, 61 isn’t, and gone is never on the open part')
  assert.deepEqual([quietLists(null), quietLists(E([]))], [{ near: [], more: [] }, { near: [], more: [] }])
})
test('Find looks at everybody: name, license number, email. Two or fewer digits aren’t a license number', () => {
  const e = E([Q('a', 'Zoë Ash', { npn: '20010001', email: 'zoe@x.invalid' }), Q('b', 'Bo Fay', { npn: '20010002', gone: '2026-12-01' })])
  const ids = q => findQuiet(e, q).map(p => p.id)
  assert.deepEqual([ids('zoe'), ids('ZOË'), ids('0010002'), ids('zoe@x'), ids('fay'), ids('20'), ids('  '), ids('nobody')], [['a'], ['a'], ['b'], ['a'], ['b'], [], [], []])
})
test('submitted: the people add up to the team, also who left; a number of 0 isn’t on the list', () => {
  const e = E([Q('q', 'Quiet One')], { t: [1, 100, 1, 50, 2, 150], q: [1, 200, 0, 0, 1, 200], l: [0, 0, 0, 0, 1, 100] }), people = [{ id: 'agent-t', name: 'Team One', agent: { agent_id: 'agent-t' }, row: { id: 't', agent_id: 'agent-t' } }], left = [{ id: 'l', name: 'Left One' }]
  for (const k of ['month', 'last', 'all']) { const l = submittedBy(e, k, people, left), t = sumOf(e, k); assert.deepEqual([l.reduce((s, x) => s + x.n, 0), l.reduce((s, x) => s + x.ap, 0)], [t.n, t.ap], k) }
  assert.deepEqual(submittedBy(e, 'all', people, left).map(x => [x.name, x.open, !!x.gone]), [['Quiet One', 'q', false], ['Team One', 'agent-t', false], ['Left One', null, true]])
  assert.deepEqual(submittedBy(e, 'month', people, left).map(x => x.id), ['q', 't']); assert.deepEqual([subOf(e, 't', 'last'), subOf(e, 'nobody', 'all'), subOf(null, 't', 'month')], [{ n: 1, ap: 50 }, { n: 0, ap: 0 }, { n: 0, ap: 0 }])
  assert.deepEqual([hasSubs(e), hasSubs({ ...e, sums: null }), hasSubs(null)], [true, false, false]); assert.deepEqual([subWord({ n: 1, ap: 900 }, 'month'), subWord({ n: 2, ap: 1900 }, 'all'), subWord({ n: 0, ap: 0 }, 'last')], ['1 policy in Eterna this month, $900', '2 policies in Eterna all time, $1,900', null])
})
test('the same name asks, a number or an email says why, two different numbers are two people, and "not the same" is never asked again', () => {
  const e = E([Q('a', 'Eli Park', { npn: '20010001', email: 'Eli@x.invalid' })], { a: [0, 0, 0, 0, 2, 900] }), P = (x, name = 'Eli Park') => ({ id: 'r', name, row: { id: 'r', name, npn: null, email: null, aliases: [], not_same: [], ...x } })
  assert.deepEqual(sameInEterna(P(), e), [{ id: 'a', name: 'Eli Park', why: 'Same name', eterna: { end: '0001', email: 'Eli@x.invalid', n: 2, ap: 900 } }])
  const why = (x, name, open) => sameInEterna(P(x, name), { ...e, open })[0].why
  assert.equal(why({ npn: '20010001' }, 'Elijah Park'), 'Same license number'); assert.equal(why({ npn: '20010001' }, 'Ana Agent', ['r']), 'Same license number, but another name', 'anybody can type a number: a leader sees that the names differ')
  assert.equal(why({ email: 'ELI@x.invalid' }), 'Same email'); assert.equal(why({ email: 'ELI@x.invalid' }, 'Eli Park', ['r']), 'Same email, but not confirmed yet'); assert.equal(why({ email: 'ELI@x.invalid' }, 'Someone', ['r']), 'Same email, but not confirmed yet and another name')
  assert.equal(sameInEterna(P({ aliases: ['eli  park'] }, 'EP'), e)[0].why, 'Same name')
  assert.deepEqual([sameInEterna(P({ npn: '20010009' }), e), sameInEterna(P({ not_same: ['a'] }), e), sameInEterna(P(), E([Q('a', 'Eli Park', { not_same: ['r'] })])), sameInEterna(P({}, 'Eli Parker'), e), sameInEterna({ id: 'x', name: 'Eli Park' }, e), sameInEterna(P(), null)], [[], [], [], [], [], []])
})
test('names that look alike are a question: a middle name, a short first name, a double last name. Two different first names aren’t', () => {
  const yes = [['Cal Carter', 'Cal Q Carter'], ['Mike Stone', 'Michael Stone'], ['Bob Fay', 'Robert Fay'], ['Beth Ash', 'Elizabeth Ash'], ['Tony Vale', 'Anthony J Vale'], ['Zoe Ash', 'ZOË ASH JR'], ['Ana Lopez', 'Ana Lopez-Garcia'], ['Ana B Lopez', 'Ana Belle Lopez'], ['Ana B Lopez', 'Ana Lopez']], no = [['Ann Stone', 'Bo Stone'], ['Eli Park', 'Eli Parker'], ['Eli', 'Eli Park'], ['Maria Lopez', 'Jose Lopez-Garcia'], ['Maria Lopez', 'Miguel Lopez'], ['Dana Cole', 'Drew Cole'], ['Ana B Lopez', 'Ana C Lopez'], ['Ana Belle Lopez', 'Ana Cora Lopez Jr'], ['', 'Eli Park']]
  for (const [a, b] of yes) assert.ok(looksLike(a, b) && looksLike(b, a), `${a} / ${b}`); for (const [a, b] of no) assert.ok(!looksLike(a, b) && !looksLike(b, a), `${a} / ${b}`)
  const e = E([Q('a', 'Michael R Stone')]); assert.equal(sameInEterna({ id: 'r', name: 'Mike Stone', row: { id: 'r', name: 'Mike Stone', npn: null, email: null } }, e)[0].why, 'The names look alike')
})
test('somebody a leader follows already, who signs up under another name: the account’s row asks, never the other one, and an exact name is the page’s own question', () => {
  const T = (id, name, x = {}, acc = null) => ({ id: acc || id, name, agent: acc && { agent_id: acc }, row: { id, name, npn: null, email: null, not_same: [], agent_id: acc, ...x } }), fol = T('f', 'Cal Q Carter', { npn: '20010001' }), mine = T('m', 'Cal Carter', {}, 'acc-m'), e = { ...E([]), known: ['f'] }
  assert.deepEqual(sameInEterna(mine, e, [fol, mine]).map(x => [x.id, x.why]), [['f', 'The names look alike']]); assert.deepEqual([sameInEterna(fol, e, [fol, mine]), sameInEterna(T('m', 'Cal Carter', { npn: '20010009' }, 'acc-m'), e, [fol]), sameInEterna(mine, { ...e, known: [] }, [fol, mine]), sameInEterna(T('m', 'Cal Q Carter', {}, 'acc-m'), e, [fol]), sameInEterna(T('m', 'Cal Carter', { not_same: ['f'] }, 'acc-m'), e, [fol])], [[], [], [], [], []])
})
test('where they stand, in words', () => {
  const Y = new Date().getFullYear() // another year is said, so these are this year's
  assert.deepEqual(standsOf(Q('a', 'A', { sold: `${Y}-12-28`, done: 3, status: 'Approved' })), { word: 'Last sold Dec 28', small: '3 contracts done' }); assert.deepEqual(standsOf(Q('a', 'A', { sold: `${Y}-12-28`, gone: `${Y}-12-29` })), { word: 'Gone from Eterna', small: 'Since Dec 29' })
  assert.deepEqual(standsOf(Q('a', 'A', { sent: 2, done: 1 })), { word: 'Has contracts', small: '2 of 3 contracts waiting' }); assert.deepEqual(standsOf(Q('a', 'A')), { word: 'In Eterna', small: null }); assert.equal(standsOf(Q('a', 'A', { status: 'Pending Review', at: `${Y}-12-20` })).small, 'Since Dec 20'); assert.equal(standsOf(Q('a', 'A', { status: 'Invalid' })).word, 'Invalid in Eterna')
  assert.deepEqual([stageWord(Q('a', 'A', { sold: D })), stageWord(Q('a', 'A', { only: true })), stageWord(Q('a', 'A'))], ['Selling', 'Onboarding', 'Contracting']); assert.deepEqual([statesWord('Spark', ['TX', 'OK']), statesWord(null, ['TX']), statesWord(null, null)], [['Program: Spark', '2 states: TX, OK'], ['1 state: TX'], []])
})
test('waiting means sent out and not done yet: Partial goes by the team’s own rule, and nothing else counts', () => {
  const e = readEterna(E([Q('a', 'A', { done: 2, sent: 1, part: ['Mutual of Omaha', 'Foresters'] }), Q('b', 'B', { done: 3 })]), DEFAULT_RULES)
  assert.deepEqual(e.people.map(p => standsOf(p).small), ['2 of 5 contracts waiting', '3 contracts done']); assert.equal(readEterna(null, DEFAULT_RULES), null)
})
test('a day in another year says the year', () => {
  const now = new Date(`${D}T12:00:00`); assert.deepEqual([onDay('2026-01-14', now), onDay('2025-01-14', now)], ['Jan 14', 'Jan 14, 2025'])
})
test('somebody followed whose last sale is Eterna’s: the reason says so, a deal from Ohvara reads as before', () => {
  const now = new Date(`${D}T12:00:00`), say = sales => { const p = { id: 'r', name: 'A B', step: 'selling', dates: {}, carriers: [], sales }; return teamPeople({ rows: [{ ...p, ...statusOf(p, DEFAULT_RULES, now) }] })[0].reason }
  assert.deepEqual([say({ last: '2026-12-28', from: 'eterna' }), say({ last: '2026-12-28' })], ['Last sold in Eterna 2 days ago', 'Last deal 2 days ago'])
})
test('a policy says what it is in plain words, and a word nobody knows stays Eterna’s', () => {
  const w = (cls, word) => policyState({ cls, word }).word
  assert.deepEqual([w('ok', 'PAID'), w('approved', 'APPROVED'), w('approved', 'PAYMENT PROCESSING'), w('pending', 'PENDING'), w('declined', 'DECLINED'), w('missed', 'EFF MISSED'), w('unknown', 'SOMETHING NEW'), w('unknown', null)], ['Paid', 'Approved', 'Payment processing', 'Pending', 'Declined', 'Payment missed', 'SOMETHING NEW', 'Not sure'])
})
