// P1237 — the Eterna door: what it reads, refuses, matches and holds. The whole thing with the database: node scripts/p1237-door.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DOOR, packDoor } from '../scripts/sync-athena.mjs'
import { changesOf, dayOf, isStale, planDrop, readDrop, readIdeas, whenWord, whoIs } from './lib/door1237.js'
import { botText } from './lib/doorText1237.js'

const D = '2026-12-24', drop = (type, rows, x) => readDrop({ type, run: 'run-1', rows, ...x }, D)
const one = (type, r) => drop(type, [r]).rows[0]

test('the packed door is up to date', async () => assert.equal(readFileSync(DOOR, 'utf8').replaceAll('\r', ''), await packDoor(), 'run: npm run sync:athena'))
test('contracting: Eterna’s words, a date in the cell or beside it, blanks left alone', () => {
  const r = one('contracting', { 'Agent Name': 'Doe, Jane', 'Program Type': 'Spark', 'Licensed States': 'TX, West Virginia', TransAmerica: 'Sent to Carrier Dec 20, 2026', 'Fidelity & Guaranty': 'completed', 'Fidelity & Guaranty Date': '12/19/26', NLG: '', SBLI: '—', Ethos: 'N/A', Americo: 'Banana' })
  assert.equal(r.name, 'Jane Doe'); assert.deepEqual(r.states, ['TX', 'WV'])
  assert.deepEqual(r.cars, [{ name: 'TransAmerica', status: 'Sent to Carrier', at: '2026-12-20' }, { name: 'Ethos', status: 'N/A', at: null }, { name: 'Fidelity & Guaranty', status: 'Completed', at: '2026-12-19' }])
})
test('the export’s own CSV reads the same', () => {
  const r = readDrop({ type: 'contracting', run: 'run-1', csv: 'Agent Name,Agent NPN,TransAmerica Status,TransAmerica Date\n"Sample, Jane",20012345,Completed,2026-12-01\n' }, D)
  assert.deepEqual([r.rows[0].name, r.rows[0].npn, r.rows[0].cars[0].at], ['Jane Sample', '20012345', '2026-12-01'])
})
test('onboarding: the license number inside the name, days in status, an unknown word', () => {
  const r = one('onboarding', { 'Agent Name (with NPN)': 'Ana Ruiz NPN: 20012345', Email: 'ANA@x.com', Status: 'DocuSign Sent to Agent', 'Days in Status': 4 })
  assert.deepEqual([r.name, r.npn, r.email, r.onb], ['Ana Ruiz', '20012345', 'ana@x.com', { status: 'DocuSign Sent to Agent', at: '2026-12-20' }])
  assert.equal(one('onboarding', { 'Agent Name': 'Ana Ruiz', Status: 'Brand new word' }).onb, null)
})
test('calls: the page’s column names and the export’s', () => {
  assert.deepEqual(one('calls', { Agent: 'A B', 'Inbound calls': '1,042', 'Closing %': '12%', 'AP per call': '$41.50', 'Hours per week': 22, Submissions: 5, '3-month %': 81 }).calls, { calls: 1042, close: 12, ap_call: 41.5, hours: 22, subs: 5, m3: 81, d30: null, rcb: null })
  assert.equal(one('calls', { Agent: 'A B', Closing: '900%', 'AP/Call': '$1' }).calls.close, null)
})
test('private things are refused, pay is left out, and a phone, a date or a business name isn’t mistaken for them', () => {
  for (const r of [{ SSN: 'x' }, { 'Social Security #': '' }, { 'Bank account': '1' }, { Ethos: '123 45 6789' }, { Ethos: '4111111111111111' }]) assert.equal(drop('contracting', [{ 'Agent Name': 'A B', Ethos: 'Partial', ...r }]).status, 422, JSON.stringify(r))
  const fine = drop('contracting', [{ 'Agent Name': 'A B', Ethos: 'Partial', Phone: '+1 (512) 555-0102', 'Business name': 'x', 'Last Updated': '2026-12-24 08:05', 'Commission Tier': '95', Comp: '80%', 'Commission Balance': '$5.00' }])
  assert.equal(fine.rows[0].phone, '5125550102'); assert.match(fine.notes.join(), /Pay/)
  // P1284: the comp level goes to that agent's own Pay and is in nothing else a run holds: not to save, not to ask, not in the history. Pay off: it's in nothing at all.
  // And only to an account: one that's settled gets it, one that only has the same name is a question for an admin
  const people = [{ id: 'a', name: 'A B' }], acc = x => ({ id: 'u', name: 'A B', npn: null, mail: 'u@x.invalid', person: 'a', tie: null, ...x }), plan = list => planDrop(fine, { people, pay: { people: list, others: [] } })
  const off = planDrop(fine, { people }), nobody = plan([]), asked = plan([acc()]), sure = plan([acc({ tie: { id: 't', npn: null, names: ['A B'], clear: true } })])
  assert.doesNotMatch(JSON.stringify(off), /95|tier/i); for (const x of [nobody, asked, sure]) assert.doesNotMatch(JSON.stringify({ ...x, pay: 0 }), /95|tier/i)
  assert.deepEqual(nobody.pay.who, []); assert.deepEqual(asked.pay.who.map(w => [w.a, w.t, w.how, w.level]), [['u', undefined, undefined, 95]]); assert.deepEqual(sure.pay.who.map(w => [w.a, w.t, w.level]), [['u', 't', 95]])
  assert.equal(one('contracting', { 'Agent Name': 'A B', NPN: '123456789', Ethos: 'Partial' }).npn, null, 'nine digits is a Social Security number')
})
test('no run name, too many rows, the wrong shape', () => {
  assert.match(readDrop({ type: 'calls', rows: [] }, D).error, /^run is/); assert.equal(drop('calls', Array(501).fill({})).status, 413)
  assert.ok(drop('calls', ['x']).error); assert.ok(readDrop([], D).error); assert.match(readDrop({ type: 'xcel', run: 'run-1' }, D).error, /isn’t open/)
})
test('dates: never the future, never nonsense', () => { assert.equal(dayOf('12/25/2026', D), null); assert.equal(dayOf('13/45/2026', D), null); assert.equal(dayOf('Dec 3, 2026', D), '2026-12-03') })

const P = [{ id: '1', name: 'Jon Smith', npn: '20010001', phone: '+15125550101', carriers: [] }, { id: '2', name: 'John Smith', email: 'j@x.com', carriers: [] }, { id: '3', name: 'Mia Cole', carriers: [] }]
const row = (name, x) => ({ name, npn: null, phone: null, email: null, ...x })
test('who it is: license number, phone, email, then name; two maybes are asked; an answer is kept', () => {
  assert.equal(whoIs(row('Jonathan A Smith', { npn: '20010001' }), P).id, '1'); assert.equal(whoIs(row('Jonny Smith', { phone: '5125550101' }), P).id, '1'); assert.equal(whoIs(row('John Smithson', { email: 'j@x.com' }), P).id, '2')
  // P1289: a number written here with another name on it, and an email with only an initial, are asked once
  assert.deepEqual(whoIs(row('Somebody Else', { npn: '20010001' }), P).ask, ['1']); assert.deepEqual(whoIs(row('J Smith', { email: 'j@x.com' }), P).ask, ['2'])
  assert.deepEqual(whoIs(row('J Smith'), P).ask, ['1', '2']); assert.equal(whoIs(row('J Smith'), P, [{ key: 'j smith', npn: null, person_id: '2' }]).id, '2')
  assert.deepEqual(whoIs(row('J Smith'), P, [{ key: 'j smith', npn: null, person_id: null }]), { fresh: true }, 'P1289: none of them, so it’s somebody new')
  assert.deepEqual(whoIs(row('Jon Smith', { npn: '20019999' }), P).ask, ['1'], 'the same name with another license number')
  assert.deepEqual(whoIs(row('Mia Cole'), P, [{ key: 'mia cole', npn: '20018888', person_id: null }]).ask, ['3'], 'a namesake who isn’t ours')
})
test('two license numbers under one name are asked, never guessed; somebody new comes in by themselves (P1289)', () => {
  const p = planDrop({ type: 'contracting', day: D, got: 3, total: null, rows: [row('Mia Cole', { npn: '20010008', cars: [] }), row('Mia Cole', { npn: '20010009', cars: [] }), row('New Person', { cars: [] })] }, { people: P })
  assert.deepEqual([p.items.length, p.asks.length, p.others.length, p.twice], [1, 2, 0, 0]); assert.deepEqual([p.items[0].new.name, p.items[0].p === p.items[0].new.id, p.items[0].words[0]], ['New Person', true, 'New from Eterna'])
})
test('an odd run says why; a small normal one doesn’t', () => {
  const base = { type: 'contracting', day: D, got: 1, total: null, rows: [row('Mia Cole', { cars: [] })] }
  assert.equal(planDrop(base, { people: P.map(p => ({ ...p, as: [p.name.toLowerCase()] })), last: ['3'] }).odd, null); assert.match(planDrop({ ...base, got: 0, rows: [] }, { people: P }).odd, /no rows/)
  assert.match(planDrop({ ...base, total: 2 }, { people: P }).odd, /2 people and only 1/); assert.match(planDrop(base, { people: P, last: ['1', '2', '3'] }).odd, /2 of the 3/)
})
test('what a leader said is never quietly replaced', () => {
  const p = { ...P[2], carriers: [{ name: 'Ethos', status: 'Completed', src: 'leader', on: '2026-12-20' }] }, w = c => changesOf('contracting', row('Mia Cole', { cars: [{ name: 'Ethos', ...c }] }), p, D).words[0]
  assert.match(w({ status: 'Rejected', at: null }), /We’ll ask/); assert.match(w({ status: 'Rejected', at: '2026-12-22' }), /before that/); assert.equal(w({ status: 'Completed', at: null }), undefined)
})
test('ideas: short, and nothing private', () => {
  assert.equal(readIdeas({ rows: [{ title: 'A title', saw: 'What I saw' }] }).ideas.length, 1)
  for (const saw of ['mail me a@b.com', 'call 512-555-0102', 'ssn 123-45-6789']) assert.equal(readIdeas({ rows: [{ title: 'A title', saw }] }).status, 422)
})
test('the words: when it came, and the bot’s instructions never hold a key', () => {
  const now = new Date('2026-12-24T20:00:00'); assert.equal(whenWord('2026-12-24T08:05:00', now), 'today 8:05 AM'); assert.equal(whenWord('2026-12-23T20:05:00', now), 'yesterday 8:05 PM')
  assert.equal(isStale(Date.now() - 27 * 3600000 ? new Date(Date.now() - 27 * 3600000).toISOString() : ''), true)
  const t = botText('https://x/y'); assert.ok(!/edoor_/.test(t)); for (const w of ['Read only', 'signed_out', 'never sign in again', 'Leave a cell out']) assert.ok(t.includes(w), w)
  // every example in the instructions is one the door takes
  for (const m of t.matchAll(/^\{"type":"(contracting|onboarding|calls)".*\}$/gm)) { const r = readDrop(JSON.parse(m[0]), '2026-12-28'); assert.equal(r.error, undefined); assert.equal(r.rows.length, 1); assert.deepEqual(r.notes, []) }
})
