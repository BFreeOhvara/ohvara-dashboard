// P1165 — the Team page for Team Leaders: live status on the Agents tab, Listen in, tabs and drawers, no join requests,
// and Messages without the "Kinward number" box. Database checks: supabase/tests/p1165_team_live.sql.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { withLive, liveOf, onCallLine, clock, teamTabFor, TEAM_TABS, listeningWords, lineThreads } from './lib/team1120.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('live status: words, and agents on a call first, then dialing, available, offline', () => {
  assert.equal(liveOf('call').word, 'On a call')
  assert.equal(liveOf('dialing').word, 'Dialing')
  assert.equal(liveOf('available').word, 'Available')
  assert.equal(liveOf('nope').word, 'Offline')
  const rows = withLive(
    [{ agent_id: 'a', name: 'Zed' }, { agent_id: 'b', name: 'Amy' }, { agent_id: 'c', name: 'Bo' }, { agent_id: 'd', name: 'Cy' }],
    [{ agent_id: 'a', status: 'call', calls_today: 5, call: { id: 'x', client: 'Mary', since: new Date().toISOString() } },
      { agent_id: 'c', status: 'available', calls_today: 1 }, { agent_id: 'd', status: 'dialing', calls_today: 9 }])
  assert.deepEqual(rows.map(r => r.name), ['Zed', 'Cy', 'Bo', 'Amy'])
  assert.equal(rows[0].call.client, 'Mary')
  assert.equal(rows[3].status, 'offline') // no live row yet (or team_live not applied): Offline, 0 calls
  assert.equal(rows[3].calls_today, 0)
})

test('"On a call with Mary · 2:14"', () => {
  const now = Date.parse('2026-12-12T22:00:00Z')
  assert.equal(onCallLine({ client: 'Mary', since: '2026-12-12T21:57:46Z' }, now), 'On a call with Mary · 2:14')
  assert.equal(onCallLine(null, now), '')
  assert.equal(clock(-3), '0:00')
  assert.equal(clock(605), '10:05')
})

test('tabs and old links: board/billing land on their tab, invite and live open their drawer, requests → Agents', () => {
  assert.deepEqual(TEAM_TABS.map(t => t[1]), ['Agents', 'Leaderboard', 'Retention', 'Recruiting', 'What the team pays for']) // P1244: the Tracker is the Agents tab; P1210: Recruiting (house team only, teamTabsFor)
  assert.deepEqual(teamTabFor(null), { tab: 'agents' })
  assert.deepEqual(teamTabFor('board'), { tab: 'board' })
  assert.deepEqual(teamTabFor('billing'), { tab: 'pays' })
  assert.deepEqual(teamTabFor('invite'), { tab: 'agents', open: 'invite' })
  assert.deepEqual(teamTabFor('live'), { tab: 'agents', open: 'settings' })
  assert.deepEqual(teamTabFor('requests'), { tab: 'agents' })
})

test('the agent sees who is listening', () => {
  assert.equal(listeningWords(['Nate']), 'Nate is listening')
  assert.equal(listeningWords(['Nate', 'Sam']), 'Nate and Sam are listening')
  assert.equal(listeningWords([]), '')
})

test('Messages: the line texts and voicemails become one conversation per caller, newest first', () => {
  const t = lineThreads({
    number: '+18065913386',
    texts: [{ id: 1, from: '+15125550101', name: 'Ann Lee', body: 'Call me', at: '2026-12-12T15:00:00Z', read: false },
      { id: 2, from: '+15125550102', name: null, body: 'Hi', at: '2026-12-12T10:00:00Z', read: true }],
    voicemails: [{ call_id: 'v1', from: '+15125550101', name: 'Ann Lee', secs: 12, at: '2026-12-12T16:00:00Z' }],
  })
  assert.equal(t.length, 2)
  assert.equal(t[0].name, 'Ann Lee')
  assert.equal(t[0].messages.length, 2)
  assert.equal(t[0].messages[1].vm, 'v1')
  assert.equal(t[0].unread, 1)
  assert.match(t[1].name, /512/) // no name: their number
  assert.ok(t.every(x => x.line))
  assert.deepEqual(lineThreads(null), [])
  assert.doesNotMatch(JSON.stringify(t), /Kinward/)
})

test('wiring: tab order, Team page tabs and drawers, Listen, presence, Dialer indicator, admins answer requests', () => {
  const frame = read('./template/TemplateFrame.jsx')
  const order = [...frame.matchAll(/key: '(overview|leads|clients|team|calendar|activity|billing)', label/g)].map(m => m[1])
  assert.deepEqual(order, ['overview', 'leads', 'clients', 'team', 'calendar', 'activity', 'billing'])
  assert.match(frame, /usePresence\(source === 'real'\)/)
  assert.match(read('./template/m/MobileFrame.jsx'), /usePresence\(source === 'real'\)/)
  const page = read('./template/Team1159.jsx') + read('./template/Agents1244.jsx') + read('./template/Person1244.jsx')
  assert.match(page, /data-add-open/)
  assert.match(page, /aria-label="Team settings"/)
  assert.match(page, /<LiveCalls api=\{api\} \/>/) // Team calling: behind the gear
  assert.match(page, /teamCallId: callId, mode: 'listen'/) // Listen joins muted
  assert.match(page, /data-listen-stop/)
  assert.doesNotMatch(page, /Join requests|<Requests|<Applications/)
  assert.match(read('./template/Dialer.jsx'), /data-testid="dialer-listening"/)
  const msgs = read('./template/screens/Messages.jsx')
  assert.doesNotMatch(msgs, /Kinward/)
  const voice = read('../supabase/functions/fulfillment-voice/core.ts')
  assert.match(voice, /store\.listenStart/)
  assert.match(voice, /event === 'listen_end'/)
  const sql = read('../supabase/migrations/328_p1165_team_live.sql')
  assert.match(sql, /update public\.notification_types set fires = false where type in \('team_join_request', 'team_application'\)/)
  assert.doesNotMatch(sql, /perform notify\(lead_id|perform notify\(t\.leader_id/)
})
