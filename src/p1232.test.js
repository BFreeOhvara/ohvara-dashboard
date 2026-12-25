// P1232 — Join our team (apply + the 15-minute call) and Build your own team are two separate things.
// Run: node --test src/p1232.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { startForm, missingFacts, joinErrors, applyBody, joinState, monthGrid, byDay, YEARS } from './lib/join1232.js'
import { sourceOf, sourceKey, canInvite, canLetIn, accountFacts, YEARS_WORD } from './lib/recruit1210.js'
import { teamApi } from './lib/team1120.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const ME = { first: 'Dana', last: 'Whitfield', email: 'dana@example.com', phone: '(214) 555-0100', states: ['TX'], npn: '19283746' }
const NOW = Date.parse('2026-12-22T18:00:00Z')

test('the form starts from the account and asks only for what is missing', () => {
  assert.deepEqual(missingFacts(startForm(ME)), [])
  assert.equal(startForm(ME).licensed, 'yes') // an NPN on file
  assert.deepEqual(missingFacts(startForm({ ...ME, phone: '', states: [] })), ['phone', 'states'])
  assert.deepEqual(Object.keys(joinErrors(startForm(ME))).sort(), ['contracted', 'years'])
})

test('what is sent is what the database takes', () => {
  const f = { ...startForm(ME), years: '3-5', contracted: 'yes', contracted_with: ' Lakeside ', why: ' Training ' }
  assert.deepEqual(joinErrors(f), {})
  assert.deepEqual(applyBody(f), { first: 'Dana', last: 'Whitfield', email: 'dana@example.com', phone: '+12145550100', states: ['TX'], npn: '19283746', licensed: true, years: '3-5', contracted: true, contracted_with: 'Lakeside', why: 'Training' })
  assert.equal(applyBody({ ...f, contracted: 'no' }).contracted_with, null)
  const sql = read('../supabase/migrations/365_p1232_join_apply.sql')
  for (const { value } of YEARS) { assert.ok(sql.includes(`'${value}'`), value); assert.ok(YEARS_WORD[value], value) }
})

test('the card says where they are', () => {
  const app = o => ({ team: 'Saint Imperial', app: { status: 'pending', stage: 'new', call: null, offered: false, again_on: null, ...o } })
  assert.equal(joinState({ team: 'Saint Imperial', app: null }, NOW), 'none')
  assert.equal(joinState(app(), NOW), 'pick')
  assert.equal(joinState(app({ stage: 'booked', call: { at: '2026-12-24T20:30:00Z', minutes: 15 } }), NOW), 'booked')
  assert.equal(joinState(app({ stage: 'booked', call: { at: '2026-12-22T17:30:00Z', minutes: 15 } }), NOW), 'review') // the call happened
  assert.equal(joinState(app({ stage: 'joined', offered: true }), NOW), 'offer')
  assert.equal(joinState(app({ status: 'declined', stage: 'not_fit', again_on: '2027-01-20' }), NOW), 'no')
  assert.equal(joinState(app({ status: 'declined', stage: 'not_fit', again_on: '2026-12-22' }), NOW), 'none') // can apply again
  assert.equal(joinState({ ...app(), owner: { name: 'Summit' } }, NOW), 'owner')
  assert.equal(joinState({ team: null, app: null }, NOW), 'off')
})

test('the month calendar', () => {
  assert.equal(monthGrid('2026-12').filter(Boolean).length, 31)
  assert.equal(monthGrid('2026-12').indexOf('2026-12-01'), 2) // a Tuesday
  assert.deepEqual([...byDay(['2026-12-24T03:00:00Z'], 'America/Chicago').keys()], ['2026-12-23'])
})

test('Recruiting: source, their answers, Let them in instead of an email', () => {
  const a = { source: 'Ohvara account', utm: {}, account: true, status: 'pending', stage: 'joined', states: ['TX', 'FL'], npn: '123456', contracted: false }
  assert.equal(sourceOf(a), 'Ohvara account'); assert.equal(sourceKey(a), 'Ohvara account')
  assert.deepEqual([canInvite(a), canLetIn(a)], [false, true])
  assert.equal(canLetIn({ ...a, stage: 'new' }), true)
  for (const o of [{ offered: true }, { on_team: true }, { status: 'invited' }, { account: false }]) assert.equal(canLetIn({ ...a, ...o }), false)
  assert.equal(canInvite({ ...a, account: false }), true)
  assert.deepEqual(accountFacts(a), ['TX, FL', 'NPN 123456', 'Not contracted anywhere'])
  assert.deepEqual(accountFacts({ source: '/' }), [])
})

test('Let them in calls the offer', async () => {
  const calls = []
  await teamApi({ rpc: async (fn, args) => { calls.push([fn, args]); return { data: {}, error: null } } }).recruitOffer('a1')
  assert.deepEqual(calls, [['team_recruit_offer', { p_id: 'a1' }]])
})

test('two separate things: no one-tap request left, nobody named', () => {
  for (const f of ['./template/teamJoin1180.jsx', './template/TeamCards1232.jsx', './template/Join1232.jsx', './template/Team1120.jsx', './template/helpFaq.js', './template/helpOld1255.js']) {
    const s = read(f)
    assert.doesNotMatch(s, /Request to join/, f)
    assert.doesNotMatch(s.replace(/\/\/.*|\{\/\*[\s\S]*?\*\//g, ''), /Brayden|Jordan/, f)
  }
  assert.match(read('./template/m/ABilling.jsx'), /<TeamCards phone canPay=\{false\}/) // the phone app never takes a payment
})
