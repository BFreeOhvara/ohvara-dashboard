// P1231 — Activity: the page's catalog and the server's agree, server rows read right, and every action has a decision.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { GROUPS, KINDS, byDay, fromServer, linkOf, rollUp } from './activity1231.js'
import { DECIDED, TWICE } from '../../scripts/activity-decisions.mjs'
import { actions } from '../../scripts/activity-actions.mjs'
import { wallOf } from './agentReal.js'

const dir = new URL('../../supabase/migrations/', import.meta.url)
const sql = readFileSync(new URL('367_p1231_activity.sql', dir), 'utf8')
const later = readdirSync(dir).filter(f => f.endsWith('.sql')).map(f => readFileSync(new URL(f, dir), 'utf8')).filter(t => /activity_kinds/.test(t))
const server = {}
for (const t of later) for (const ins of t.matchAll(/insert into public\.activity_kinds[\s\S]*?;/g)) {
  for (const m of ins[0].matchAll(/\('([a-z_]+)', '([a-z]+)', '([a-z]+)', (true|false), (true|false)\)/g)) server[m[1]] = { grp: m[2], vis: m[3], shared: m[4] === 'true', roll: m[5] === 'true' }
}

test('every action the app can take has an Activity decision', () => {
  const all = actions()
  const left = all.filter(a => !(a in DECIDED))
  assert.deepEqual(left, [], `\nNo Activity decision for: ${left.join(', ')}\nRecord it (public.activity_add, or a table with the zz_activity trigger) and add it to scripts/activity-decisions.mjs with its kind, or add it there with "no: why". The rule is in brain/Gotchas.md.`)
  assert.ok(all.length > 300, 'the list of actions was read')
  assert.deepEqual(TWICE, [], 'nothing is decided twice')
})
test('a decision is a kind the page knows, or a reason', () => {
  for (const [name, why] of Object.entries(DECIDED)) {
    if (why.startsWith('no: ')) assert.ok(why.length > 12, name)
    else for (const k of why.split(' ')) assert.ok(KINDS[k], `${name}: ${k} is not in KINDS`)
  }
})
test('the page and the server know the same kinds, in the same filters, folded the same way', () => {
  assert.deepEqual(Object.keys(server).sort(), Object.keys(KINDS).sort())
  for (const [k, [group, , x]] of Object.entries(KINDS)) { assert.equal(server[k].grp, group, k); assert.equal(server[k].roll, !!x?.roll, `${k} folds`) }
})
test('team and recruiting are never an agent’s; a leader sees only sessions, bookings and sales of a teammate; billing is private', () => {
  const leaderOnly = GROUPS.filter(g => g.who === 'leader').map(g => g.key)
  for (const [k, v] of Object.entries(server)) {
    if (leaderOnly.includes(v.grp)) assert.ok(['team', 'admin'].includes(v.vis), k)
    if (v.grp === 'billing') assert.equal(v.vis, 'private', k)
  }
  assert.deepEqual(Object.keys(server).filter(k => server[k].shared).sort(), ['booked', 'dialer', 'sold'])
})
test('nothing can call the recorder or read the log but the feed', () => {
  for (const f of ['activity_add', 'activity_take', 'activity_trg', 'activity_backfill', 'activity_mine', 'activity_json']) assert.match(sql, new RegExp(`revoke all on function public\\.${f}\\([^;]*from public, anon, authenticated;`), f)
  assert.match(sql, /revoke all on public\.activity_kinds, public\.activity_log from public, anon, authenticated;/)
})

const at = { tz: 'America/Chicago', me: 'me-id', scope: 'agent', wallOf }
test('a server row in this person’s own time', () => {
  const r = fromServer({ id: 5, at: '2026-12-23T03:30:00Z', kind: 'booked', who: 'Dana Example', what: 'Appointment booked', by: 'me-id', by_name: 'Ana', agent: 'me-id', lead: 'L1', meta: { when: '2026-12-24T18:15:00Z' } }, at)
  assert.equal(r.at.slice(0, 16), '2026-12-22T21:30')
  assert.equal(r.what, 'Appointment booked · Thu, Dec 24, 12:15 PM')
  assert.deepEqual([r.by, r.byName, r.to.lead], ['me', 'You', 'L1'])
  assert.equal(fromServer({ id: 5, at: '2026-12-23T03:30:00Z', kind: 'sold', who: 'x', what: 'y' }, { ...at, tz: 'America/New_York' }).at.slice(0, 16), '2026-12-22T22:30')
})
test('Dialer session, a fold, and what somebody told Athena', () => {
  assert.equal(fromServer({ id: 1, at: '2026-12-22T18:00:00Z', kind: 'dialer', who: 'Dialer', what: '', meta: { calls: 48, connected: 6, booked: 1, secs: 4320 } }, at).what, '48 calls, 6 connected, 1 booked · 1 h 12 min')
  const f = fromServer({ id: 2, at: '2026-12-22T18:00:00Z', kind: 'text_auto', who: 'Dana', what: 'Welcome text sent', n: 9, x: 4, agent: 'me-id', lead: 'L1' }, at)
  assert.deepEqual([f.who, f.what, f.count, f.to], ['9 automatic texts', 'sent to 4 people', 9, null])
  assert.equal(byDay([f], true)[0].rows[0], f)
  const c = fromServer({ id: 3, at: '2026-12-22T18:00:00Z', kind: 'va_call', who: 'a', what: 'b', n: 5, x: 2 }, at)
  assert.deepEqual([c.who, c.what], ['5 calls by our team', '2 reached'])
  const a = fromServer({ id: 4, at: '2026-12-22T18:00:00Z', kind: 'athena', who: 'Jasmine', what: 'Exam booked → Passed', by: 'me-id', by_name: 'Lee Leader', said_name: 'Lee Leader', undo: 'A1', meta: { said: 'She passed' } }, { ...at, scope: 'leader' })
  assert.equal(a.what, 'Exam booked → Passed · You said “She passed”')
  assert.equal(a.undo, 'A1')
  assert.match(fromServer({ id: 4, at: '2026-12-22T18:00:00Z', kind: 'athena', who: 'J', what: 'w', by: 'z', by_name: 'Lee Leader', said_name: 'Mo Other', meta: { said: 'ok' } }, at).what, /Mo said/)
})
test('a teammate’s work never links into their leads; an admin’s rows open the record', () => {
  assert.equal(linkOf({ agent: 'other', lead: 'L1' }, 'leader', 'me-id'), null)
  assert.deepEqual(linkOf({ meta: { link: 'team:tracker' } }, 'leader', 'me-id'), { team: 'tracker' })
  assert.deepEqual(linkOf({ agent: 'other', lead: 'L1' }, 'admin', 'me-id'), { admLead: 'L1' })
  assert.deepEqual(linkOf({ agent: 'other' }, 'admin', 'me-id'), { admAgent: 'other' })
})
test('sample rows fold from three', () => {
  const r = i => ({ id: i, at: '2026-12-22T10:00', kind: 'lead_in', by: 'me', who: 'a', what: 'b' })
  assert.equal(rollUp([r(1), r(2)]).length, 2)
  assert.equal(rollUp([r(1), r(2), r(3)])[0].who, '3 new leads')
})
