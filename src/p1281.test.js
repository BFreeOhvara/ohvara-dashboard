import test from 'node:test'
import assert from 'node:assert/strict'
import { BEST, callStep, cancelSlot, carrierOpen, EMPTY_OLD, oldSent, oldWrong, textDue, textOf, titleOf, whenOf, workDays } from './lib/oldCall1281.js'

const CT = 'America/Chicago', ET = 'America/New_York', PT = 'America/Los_Angeles'
const NONE = {}, WEEK = Object.fromEntries(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(d => [d, { on: true, start: '9:00 AM', end: '6:00 PM' }]))
const NOW = '2027-01-05T16:00:00.000Z' // a Tuesday
const at = (o = {}) => cancelSlot({ day: '2027-01-12', now: NOW, best: 'afternoon', tz: CT, agentTz: CT, week: NONE, appts: [], ...o })

test('working days skip the weekend, both ways', () => {
  assert.equal(workDays('2027-01-07', 3), '2027-01-12')
  assert.equal(workDays('2027-01-08', 1), '2027-01-11')
  assert.equal(workDays('2027-01-11', -1), '2027-01-08')
  assert.equal(workDays('2027-01-09', 0), '2027-01-09')
})
test('the time: their time of day, their clock, a weekday', () => {
  assert.equal(at(), '2027-01-12T18:00:00.000Z')
  assert.equal(at({ best: 'morning' }), '2027-01-12T14:00:00.000Z')
  assert.equal(at({ best: 'evening', tz: PT, agentTz: ET }), '2027-01-13T01:00:00.000Z', '5 PM in California')
  assert.equal(at({ day: '2027-01-16' }), '2027-01-18T18:00:00.000Z', 'a Saturday waits for Monday')
  assert.equal(at({ day: '2026-12-01' }), at({ day: '2027-01-05' }), 'never in the past')
  assert.equal(at({ tz: null }), '2027-01-12T18:00:00.000Z', 'their clock unknown: the agent’s')
})
test('the time: the agent’s hours, other calls, and the old carrier’s checked hours', () => {
  assert.equal(at({ best: 'evening', week: WEEK }), '2027-01-12T23:00:00.000Z', '5 PM, done by their 6 PM')
  assert.equal(at({ appts: [{ id: 'a', iso: '2027-01-12T18:30:00.000Z' }] }), '2027-01-12T19:30:00.000Z', 'an hour clear of another call')
  const line = { tz: ET, hours: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map(d => [d, { open: '08:00', close: '17:00' }])) }
  assert.equal(at({ best: 'evening', line }), '2027-01-12T14:00:00.000Z', 'closed in the evening: their hours win')
  assert.equal(carrierOpen('2027-01-12T21:30:00.000Z', line), true); assert.equal(carrierOpen('2027-01-12T22:00:00.000Z', line), false)
  assert.equal(carrierOpen('2027-01-12T23:00:00.000Z', null), true)
  const full = Array.from({ length: 24 * 9 }, (_, i) => ({ id: i, iso: new Date(Date.parse('2027-01-12T00:00:00Z') + i * 36e5).toISOString() }))
  assert.equal(at({ appts: full }), null, 'a full week: they pick')
})
test('the question: one tap, and only what’s missing', () => {
  assert.equal(oldWrong(EMPTY_OLD)[0], 'old'); assert.equal(oldWrong({ yes: false }), null)
  assert.equal(oldWrong({ yes: true, carrier: '' })[0], 'old_carrier')
  assert.equal(oldWrong({ yes: true, carrier: '123-45-6789' })[0], 'old_carrier')
  assert.equal(oldWrong({ yes: true, carrier: 'Globe Life', best: 'morning' })[0], 'phone')
  assert.equal(oldWrong({ yes: true, carrier: 'Globe Life' }, { phone: '6145550142' })[0], 'old_best')
  assert.equal(oldWrong({ yes: true, carrier: 'Globe Life', best: 'morning' }, { phone: '6145550142' }), null)
  assert.deepEqual(oldSent({ yes: true, carrier: ' Globe  Life ', best: 'morning', at: null }, { tz: CT }), { yes: true, carrier: 'Globe Life', best: 'morning', at: null, tz: CT })
  assert.deepEqual(oldSent({ yes: false, carrier: 'x' }), { yes: false }); assert.equal(oldSent(EMPTY_OLD), undefined)
  assert.equal(BEST.length, 3)
})
test('both clocks are said', () => {
  assert.deepEqual(whenOf('2027-01-12T20:00:00Z', CT, CT), { main: 'Tue, Jan 12 at 2:00 PM', sub: '' })
  assert.equal(whenOf('2027-01-12T20:00:00Z', CT, ET).sub, 'their time, 3:00 PM ET for you')
  assert.match(whenOf('2027-01-12T20:00:00Z', null, ET).sub, /your time/)
  assert.match(whenOf('2027-01-13T06:30:00Z', PT, ET).sub, /Wed, Jan 13, 1:30 AM/)
})
test('the words for the client, on their clock', () => {
  const x = { name: 'Rosa Marin', agent: 'Dana Whitfield', car: 'Globe Life', at: '2027-01-12T20:00:00Z', tz: CT, mine: ET }
  assert.equal(textOf('booked', x), 'Hi Rosa, it’s Dana Whitfield, your life insurance agent. I’ll call you Tue, Jan 12 at 2:00 PM so we can cancel your old Globe Life policy together. Please keep it until then so you stay covered.')
  assert.equal(textOf('moved', x), 'Hi Rosa, it’s Dana Whitfield. I moved our call about your old Globe Life policy to Tue, Jan 12 at 2:00 PM. Please keep the old one until then.')
  assert.equal(textOf('day', { ...x, now: '2027-01-11T20:00:00Z' }), 'Hi Rosa, it’s Dana Whitfield. We’re set for tomorrow at 2:00 PM to cancel your old Globe Life policy. Have the policy or a bill handy if you can.')
  assert.match(textOf('day', { ...x, at: '2027-01-11T20:00:00Z', now: '2027-01-08T20:00:00Z' }), /set for Monday at 2:00 PM/)
  assert.match(textOf('day', { ...x, now: '2027-01-12T15:00:00Z' }), /set for today at/)
  assert.equal(titleOf('Rosa Marin'), 'Cancel Rosa’s old policy'); assert.equal(titleOf(''), 'Cancel their old policy')
})
test('what a card asks for next', () => {
  const x = { want: true, state: 'wait', pay_on: '2027-01-07', call: { at: '2027-01-12T20:00:00Z', near: false } }
  assert.equal(callStep(x), 'on'); assert.equal(callStep({ ...x, ask: true }), 'ask'); assert.equal(callStep({ ...x, call: null, pick: 'full' }), 'pick')
  assert.equal(callStep({ ...x, call: null, pay_on: null }), 'later'); assert.equal(callStep({ ...x, state: 'bad' }), null); assert.equal(callStep({ ...x, ours: true }), null); assert.equal(callStep({ ...x, want: false }), null); assert.equal(callStep({ ...x, with_: true }), null)
  assert.equal(textDue(x), 'booked'); assert.equal(textDue({ ...x, told: true }), null); assert.equal(textDue({ ...x, told_other: true }), 'moved')
  assert.equal(textDue({ ...x, told: true, state: 'ok', call: { ...x.call, near: true } }), 'day'); assert.equal(textDue({ ...x, told: true, call: { ...x.call, near: true } }), null, 'not before it’s safe'); assert.equal(textDue({ ...x, call: null }), null)
})
