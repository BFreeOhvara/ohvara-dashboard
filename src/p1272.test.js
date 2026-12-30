// P1272 — after somebody deletes their account: what the delete window says, and the admin's list of clients who need an agent.
// The rules themselves: supabase/tests/p1272_after_delete.sql. Stripe: supabase/functions/_shared/stopCharges.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { agentsFor, aloneSub, aloneTitle, BOOKINGS, nextFor, stopLines } from './lib/afterDelete1272.js'
import { adminTodos } from './adminshell/todos.js'
import { kindOf } from './lib/notifications.js'
import { DECIDED } from '../scripts/delete-decisions.mjs'

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const none = { dialer: false, team: null, ends: null, agents: 0, pays: false, card: false }
const FREE = 'Nothing is charged to you again. Time you already paid for isn’t refunded.'

test('the delete window: only what this agent has, in plain words', () => {
  assert.deepEqual(stopLines(none), [FREE, BOOKINGS])
  assert.deepEqual(stopLines({ ...none, dialer: true, card: true }), ['Nothing is charged to you again, and your card comes off. Time you already paid for isn’t refunded.', 'Your Dialer stops right away.', BOOKINGS])
  assert.deepEqual(stopLines({ ...none, team: 'Harbor House', ends: '2027-01-23', agents: 3, pays: true }), [FREE, 'Harbor House ends Jan 23. Its 3 agents are told.', 'You stop paying for your agents. What they keep goes on their own bills.', BOOKINGS])
  assert.equal(stopLines({ ...none, team: 'Harbor House', agents: 1 })[1], 'Harbor House ends right away. Its agent is told.')
  assert.equal(stopLines({ ...none, team: 'Harbor House', ends: '2027-01-23' })[1], 'Harbor House ends Jan 23.', 'nobody on it: nobody to tell')
})
test('where it isn’t on, the window says exactly what it always did', () => {
  assert.equal(stopLines(null), null)
  assert.equal(stopLines(undefined), null)
  const win = src('./components/shared/DeleteAccount.jsx')
  assert.match(win, /agent: 'Your plan is cancelled right away\. Bookings you made stay on the calls Fulfillment already handled, without your name\.'/)
  assert.match(win, /lines \? <ul[^>]*data-delete-stops>.*: <p style=\{\{ margin: 0 \}\}>\{KEPT\[profile\.role\]\}<\/p>/)
  assert.match(src('./hooks/useAccount.js'), /return error \? null : data \?\? null/)
})

const x = (over = {}) => ({ client: 'c1', first: 'Clara', last: 'Cole', state: 'wait', old_car: 'Globe Life', ours: false, couldnt: false, test: false, team_id: 't1', n: 1, ...over })
test('the to-do: one row for all of them, right after leads, and none when everybody has an agent', () => {
  const ap = (p, id) => `/admin/${p}${id ? `/${id}` : ''}`
  const rows = alone => adminTodos({ ap, alone, unassigned: [{ id: 'l1', name: 'Lee', came: 'now' }], notices: [{ id: 'n1' }] })
  assert.deepEqual(rows([]).map(r => r.kind), ['lead', 'notice'])
  assert.deepEqual(rows([x(), x({ client: 'c2' })]).map(r => r.kind), ['lead', 'alone', 'notice'])
  const [, one] = rows([x()])
  assert.deepEqual([one.title, one.sub, one.action, one.to], ['Clara Cole needs an agent', 'Between two policies, and their agent is gone', 'Look', '/admin/overview?alone=1'])
  assert.equal(aloneTitle([x(), x(), x()]), '3 clients need an agent')
})
test('made-up clients of the test team say so', () => {
  assert.match(aloneSub([x({ test: true })]), / · Test team$/)
  assert.doesNotMatch(aloneSub([x({ test: true }), x()]), /Test team/, 'a real one is among them')
})
test('who makes the call, only once the old one may go', () => {
  assert.equal(nextFor(x()), null)
  assert.equal(nextFor(x({ state: 'bad' })), null)
  assert.equal(nextFor(x({ state: 'ok', ours: true })), 'Our team makes the call to cancel it.')
  assert.equal(nextFor(x({ state: 'ok' })), 'Somebody has to call Globe Life with them to cancel it.')
  assert.equal(nextFor(x({ state: 'ok', couldnt: true, old_car: null })), 'Our team couldn’t finish this one. Somebody has to call the old carrier with them to cancel it.')
})
test('who they can be given to: the test team stays apart, their old team comes first, and a name finds them', () => {
  const agents = [{ id: 'a', name: 'Zoe', team: 'House', team_id: 't1' }, { id: 'b', name: 'Ann', team: 'Other', team_id: 't2' }, { id: 'c', name: 'Bea', team: null, team_id: null }, { id: 'd', name: 'Tess', team: 'CC', team_id: 't9', test: true }]
  assert.deepEqual(agentsFor(x(), agents).map(a => a.id), ['a', 'b', 'c'])
  assert.deepEqual(agentsFor(x({ test: true }), agents).map(a => a.id), ['d'])
  assert.deepEqual(agentsFor(x(), agents, ' oth').map(a => a.id), ['b'])
  assert.deepEqual(agentsFor(x(), null), [])
})
test('the bell has the risk look, and the row outlives the agent', () => {
  assert.equal(kindOf('client_alone'), 'risk')
  assert.match(DECIDED.old_policies, /^name off: a client between two policies keeps/)
})
test('the switch, the undo and the function that needs both are all here', () => {
  const up = src('../supabase/migrations/407_p1272_after_delete.sql'), down = src('../supabase/undo/407_undo.sql')
  assert.match(up, /delete_stops_charges boolean not null default false/, 'off for everyone until Brayden says yes')
  assert.match(down, /drop column if exists delete_stops_charges/)
  assert.match(src('../supabase/functions/delete-account/index.ts'), /PGRST202'\) return false/, 'the function works with or without 407')
})
