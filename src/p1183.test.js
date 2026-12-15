// P1183 — the Team tab for every agent on a team (members' view): who sees the tab, the board/rank/wins logic, and the
// wiring (nav, phone More/Account, search, Team page switch, nothing leader-only in the members' page).
// Database checks (member of team A can't read team B, solo gets nothing, no billing): supabase/tests/p1183_team_member_page.sql.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isTeamMember, memberBoard, memberTotal, youLine, nextUp, winWhat, winWhen, memberRoster } from './lib/team1183.js'
import { showsTeamTab } from './lib/team1120.js'
import { agentIndex } from './template/findIndex.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const row = (id, name, week, rank, extra = {}) => ({ agent_id: id, name, week: { ap: week, rank }, ...extra })

test('who sees the Team tab: leaders/owners (show) and anyone on a team (member)', () => {
  assert.equal(isTeamMember({ team: { id: 't', kind: 'house' }, leader: false }), true)
  assert.equal(isTeamMember({ team: { id: 't', kind: 'agency' }, leader: false }), true)
  assert.equal(isTeamMember({ team: null, leader: false }), false)       // solo agent: no tab
  assert.equal(isTeamMember(null), false)
  // a member is not a leader: leader tools stay off
  assert.equal(showsTeamTab({ team: { id: 't', kind: 'house' }, leader: false }), false)
  assert.equal(showsTeamTab({ team: { id: 't', kind: 'house' }, leader: true }), true)
})

test('memberBoard follows the server rank; youLine and nextUp', () => {
  const agents = [row('a', 'Ana R.', 4200, 2), row('d', 'Dev P.', 5400, 1), row('y', 'Dana S.', 2100, 4, { you: true }), row('c', 'Cara M.', 2600, 3)]
  const b = memberBoard(agents, 'week')
  assert.deepEqual(b.map(x => x.agent_id), ['d', 'a', 'c', 'y'])
  assert.deepEqual(b.map(x => x.rank), [1, 2, 3, 4])
  assert.equal(youLine(b, 'week'), 'You’re #4 this week')
  assert.equal(nextUp(b), '$500 AP to pass Cara M.')
  assert.equal(memberTotal(agents, 'week'), 14300)
  const top = memberBoard([row('y', 'Dana S.', 9000, 1, { you: true }), row('a', 'Ana R.', 1, 2)], 'week')
  assert.equal(youLine(top, 'week'), 'You’re #1 this week')
  assert.equal(nextUp(top), 'You’re in front. Keep it there.')
  assert.equal(youLine(memberBoard([row('a', 'Ana R.', 1, 1)], 'week'), 'week'), '')
  assert.match(nextUp(memberBoard([row('a', 'Ana R.', 100, 1), row('y', 'Dana S.', 100, 2, { you: true })], 'week')), /^Tied with Ana R\./)
})

test('wins and roster words', () => {
  assert.equal(winWhat({ carrier: 'Mutual of Omaha', product: 'Term life' }), 'Mutual of Omaha · Term life')
  assert.equal(winWhat({ carrier: null, product: null }), 'A sale')
  const now = Date.parse('2026-12-15T18:00:00Z')
  assert.equal(winWhen('2026-12-15T17:59:30Z', now), 'Just now')
  assert.equal(winWhen('2026-12-15T17:48:00Z', now), '12 min ago')
  assert.equal(winWhen('2026-12-15T15:00:00Z', now), '3 h ago')
  assert.equal(winWhen('2026-12-14T15:00:00Z', now), 'Yesterday')
  const r = memberRoster([{ name: 'Zed', on_call: false }, { name: 'Amy', on_call: true }, { name: 'Lee', leader: true }, { name: 'Bob' }])
  assert.deepEqual(r.map(x => x.name), ['Lee', 'Amy', 'Bob', 'Zed'])
})

test('nav, phone and search show Team to members; leader tools stay leader-only', () => {
  assert.match(read('./template/TemplateFrame.jsx'), /t\.key === 'team' && teamTab\.visible/)
  assert.match(read('./template/TemplateFrame.jsx'), /canInvite\(teamTab\)/)          // + menu Invite: leaders only
  assert.match(read('./template/roleLabel1166.js'), /canInvite = tab => !!tab\?\.show/)
  assert.match(read('./template/m/MMore.jsx'), /teamTab\.visible && <MoreRow/)
  assert.match(read('./template/m/AAccount.jsx'), /teamTab\.visible && <Row/)
  assert.match(read('./template/useTeamPage.js'), /visible: show \|\| member/)
  const ids = ctx => agentIndex({ nav: new Set(['home']), has: () => false, ...ctx }).map(e => e.id)
  assert.ok(ids({ member: true }).includes('p-team'))
  assert.ok(!ids({ member: true }).some(id => /^p-team-|^s-t-|a-invite/.test(id)))   // no leader tabs or Invite
  assert.ok(!ids({}).includes('p-team'))                                                  // solo: no Team
})

test('the Team page: members get Team1183, leaders keep Team1159; nothing leader-only on the members page', () => {
  const page = read('./template/Team1159.jsx')
  assert.match(page, /if \(!tab\.show && tab\.member\) return <MemberTeam/)
  const m = read('./template/Team1183.jsx')
  for (const bad of [/Invite/, /TeamBilling/, /Listen/, /LiveCalls/, /requests?\b/i, /Settings/, /team_page|TEAM\.page/, /dialer_minutes|appointments|calls_today|last_active/])
    assert.doesNotMatch(m, bad)
  assert.match(m, /t69-podium/)
  assert.match(m, /Team wins/)
  assert.match(m, /youLine\(board, period\)/)
  assert.match(read('./lib/team1120.js'), /memberPage: \(\) => rpc\(db, 'team_member_page'\)/)
  for (const f of ['./template/Team1183.jsx', './lib/team1183.js']) assert.doesNotMatch(read(f), /Brayden|Jordan|Kinward/)
})
