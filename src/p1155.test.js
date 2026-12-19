// P1155 — Leads: an empty page is just its empty lists (no "Get leads to work" banner, no "Your leads show here" card).
// Billing › Team: no agency finder; an agent on no team can only ask to join our team, and admins can decide it too.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ourTeam, teamApi } from './lib/team1120.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const sql = read('../supabase/migrations/318_p1155_join_our_team.sql')

test('Leads: no start banner or big empty card, Import leads in the header on All leads', () => {
  const desk = read('./template/screens/Leads.jsx')
  const prod = read('./template/Products955.jsx')
  const phone = read('./template/m/ALeads.jsx')
  for (const s of [desk, prod, phone]) {
    assert.doesNotMatch(s, /Get leads to work|Your leads show here|StartLeadsCard|StartButtons/)
  }
  assert.doesNotMatch(desk, /FirstRun/)
  assert.match(prod, /if \(picked\.length === 0\) return null/)
  assert.match(desk, /\(tab === 'outreach' \|\| tab === 'all'\) && <button.{0,120}onClick=\{\(\) => setReact\(true\)\}/) // P1212
  assert.match(phone, /\(tab === 'outreach' \|\| tab === 'all'\) && <button.{0,120}openSub\('import'\)/)
  assert.match(desk, /<Empty title="Nothing here"/) // the five sections keep their own small empty line
})

test('Team card: Join our team only, no agency finder, no leader name', () => {
  const team = read('./template/Team1120.jsx')
  const card = team.slice(team.indexOf('export function TeamCard'), team.indexOf('export function KinwardLineCard'))
  assert.match(card, /Join our team/)
  assert.match(card, /Request to join/)
  assert.doesNotMatch(card, /Join a team|JoinAgency|owner.s email|ours\.leader/)
  assert.doesNotMatch(read('./template/Agency1131.jsx'), /export function JoinAgency|agency_find|api\.find\(/)
  assert.doesNotMatch(read('./lib/agency1131.js'), /agency_find/)
})

test('ourTeam: Saint Imperial first, else the oldest', () => {
  assert.equal(ourTeam([]), null)
  assert.equal(ourTeam(null), null)
  assert.equal(ourTeam([{ id: 'a', name: 'Old' }, { id: 'b', name: ' saint imperial ' }]).id, 'b')
  assert.equal(ourTeam([{ id: 'a', name: 'Old' }, { id: 'c', name: 'New' }]).id, 'a')
})

test('admin requests API calls the new functions', async () => {
  const calls = []
  const api = teamApi({ rpc: async (fn, args) => { calls.push([fn, args]); return { data: [], error: null } } })
  await api.adminRequests()
  await api.adminDecide('r1', true)
  assert.deepEqual(calls.map(c => c[0]), ['admin_team_requests', 'admin_team_decide'])
  assert.deepEqual(calls[1][1], { p_request: 'r1', p_approve: true })
})

test('migration: our team only, admins alerted and can decide, finder closed', () => {
  assert.match(sql, /create or replace function public\.agent_team_ours\(\)/)
  assert.match(sql, /'saint imperial'/)
  assert.match(sql, /hint = 'invite_only'/)
  assert.match(sql, /route_notify_admins\('team_join_request_admin'/)
  assert.match(sql, /revoke all on function public\.agency_find\(text\) from public, anon, authenticated;/)
  assert.match(sql, /function public\.admin_team_decide\(p_request uuid, p_approve boolean\)[\s\S]*if not is_admin\(\)/)
  assert.match(sql, /revoke all on function public\.admin_team_decide\(uuid, boolean\) from public, anon;/)
  assert.match(sql, /revoke all on function public\.agent_team_ours\(\) from public, anon, authenticated;/)
})
