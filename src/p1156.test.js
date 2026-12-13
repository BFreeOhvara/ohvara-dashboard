// P1156 — every agent shows in Admin › Agents (paid or not, "Nothing on yet" tag); the first Team Leader an admin picks
// makes Saint Imperial; our Team Leader gets the agency owner's team page with no team fee (migration 319).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { splitAgents, withIdle, IDLE_WORD, MAIN_NAME } from './adminshell/split1145.js'
import { sampleAgency } from './template/agencySample.js'
import { isHouse, billTotal } from './lib/agency1131.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const sql = read('../supabase/migrations/319_p1156_house_leader_pays.sql')

const ag = (id, extra = {}) => ({ id, name: id, ...extra })

test('withIdle: unpaid agents join the list once, tagged', () => {
  const all = withIdle([ag('a')], [ag('n'), ag('a')])
  assert.deepEqual(all.map(a => a.id), ['a', 'n'])
  assert.equal(all[1].idle, true)
  assert.equal(all[0].idle, undefined)
  assert.equal(IDLE_WORD, 'Nothing on yet')
})

test('an unpaid agent is Solo, then on Saint Imperial once Team Leader', () => {
  const agents = withIdle([ag('a')], [ag('nate')])
  let s = splitAgents(agents, [], [])
  assert.deepEqual(s.solo.map(a => a.id), ['a', 'nate'])
  const team = { id: 't1', name: MAIN_NAME, kind: 'house', active: true, leader_id: 'nate', created_at: '2026-12-12' }
  s = splitAgents(agents, [team], [{ agent_id: 'nate', team_id: 't1' }])
  assert.equal(s.ours.main.team.name, 'Saint Imperial')
  assert.equal(s.ours.main.leader.id, 'nate')
  assert.deepEqual(s.solo.map(a => a.id), ['a'])
})

test('Admin › Agents desktop and phone list unpaid agents with the tag', () => {
  const desk = read('./adminshell/screens/Agents.jsx')
  const phone = read('./adminshell/m/AAgents.jsx')
  for (const s of [desk, phone]) {
    assert.match(s, /splitAgents\(withIdle\(agents, idle\)/)
    assert.match(s, /a\.idle (&&|\?) <.{0,60}\{IDLE_WORD\}/)
    assert.doesNotMatch(s, /Signed up, not paying'/)
  }
})

test('Prices and team tools: first Team Leader makes Saint Imperial, after a confirm', () => {
  const t = read('./adminshell/screens/Teams1120.jsx')
  assert.match(t, /api\.setLeader\(id, true, MAIN_NAME\)/)
  assert.match(t, /Make our Team Leader/)
  assert.match(t, /data-confirm-leader/)
  assert.match(t, /No team fee/)
})

test('agent side: Team Leader card, Billing tab for our team, no fee lines', () => {
  const team = read('./template/Team1120.jsx')
  assert.match(team, /You lead \{t\.team\.name\}/)
  assert.match(read('./template/Team1159.jsx'), /<TeamBilling \/>/) // P1159: in the Team tab for agencies and our team
  const ag = read('./template/Agency1131.jsx')
  assert.match(ag, /if \(isHouse\(a\.team\)\) return null/) // no Start a team card
  assert.match(ag, /\{!house && <div><small>Agency plan<\/small>/)
  assert.match(ag, /\{on && !house && t\.status !== 'canceling'/) // no Cancel my team
})

test('sample our team: Saint Imperial, no plan, our team prices', () => {
  const d = sampleAgency('house')
  assert.ok(isHouse(d.team))
  assert.equal(d.team.name, 'Saint Imperial')
  assert.equal(billTotal(d.bill).plan, 0)
  assert.equal(d.prices.dialer_cents, 10900)
  assert.ok(!d.charges.some(c => c.kind === 'agency_month'))
})

test('migration 319: our team pays like an agency, never past due, no fee', () => {
  assert.match(sql, /kind in \('agency', 'house'\)/)
  assert.match(sql, /if t\.kind = 'house' and \(select card_on_file_at from agent_billing_plans where agent_id = me\) is null/)
  assert.match(sql, /function public\.agency_past_due[\s\S]*if t\.kind = 'house' then[\s\S]*return;/)
  assert.match(sql, /a\.plan_cents := 0;/)
  assert.match(sql, /create trigger agent_team_house_off after update of active on public\.agent_teams/)
  assert.match(sql, /revoke all on function public\.agency_covers\(uuid, text\) from public, anon, authenticated;/)
  assert.match(sql, /grant execute on function public\.my_agency\(\) to authenticated;/)
  assert.doesNotMatch(sql, /drop trigger if exists lead_spend_charge_zz_team_pays/) // the 309 trigger stays as is
})
