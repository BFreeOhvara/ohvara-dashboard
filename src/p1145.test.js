import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { splitAgents, mainTeamOf, ownerPays, splitTabOf, teamIsOn } from './adminshell/split1145.js'
import { SAMPLE_TEAMS } from './adminshell/data.js'
import { admTitleOf } from './adminshell/paths.js'
import { titleOf } from './template/paths.js'
import { fulTitleOf } from './template/ful/paths.js'
import { fulTitleOf as oldFulTitleOf } from './fulshell/paths.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const ag = (id, name, o = {}) => ({ id, name, active: false, paused: null, billing: { status: 'ok' }, ...o })

test('P1145: agents split into Our team (main + sub-teams), Agencies and Solo', () => {
  const agents = [ag('nate', 'Nate'), ag('a1', 'Ann'), ag('a2', 'Bo'), ag('sub', 'Sue'), ag('a3', 'Cy'), ag('own', 'Olga'), ag('a4', 'Di'), ag('solo', 'Sol'), ag('gone', 'Gil'), ag('x', 'Xu')]
  const teams = [
    { id: 'si', name: 'Saint Imperial', kind: 'house', active: true, leader_id: 'nate', created_at: '2026-09-01' },
    { id: 'old', name: 'First house team', kind: 'house', active: true, leader_id: 'sub', created_at: '2026-01-01' },
    { id: 'ag', name: 'Olga Agency', kind: 'agency', status: 'past_due', leader_id: 'own' },
    { id: 'end', name: 'Ended Agency', kind: 'agency', status: 'ended', leader_id: 'gone' },
  ]
  const members = [{ agent_id: 'a1', team_id: 'si' }, { agent_id: 'a2', team_id: 'si' }, { agent_id: 'nate', team_id: 'si' }, { agent_id: 'a3', team_id: 'old' },
    { agent_id: 'a4', team_id: 'ag' }, { agent_id: 'x', team_id: 'end' }]
  const s = splitAgents(agents, teams, members)
  assert.equal(s.ours.main.team.id, 'si', 'Saint Imperial by name, even though another house team is older')
  assert.equal(s.ours.main.leader.id, 'nate')
  assert.deepEqual(s.ours.main.agents.map(a => a.id), ['a1', 'a2'], 'leader listed once, at the top, not among the agents')
  assert.deepEqual(s.ours.subs.map(g => [g.team.id, g.leader.id, g.agents.map(a => a.id)]), [['old', 'sub', ['a3']]])
  assert.deepEqual(s.agencies.map(g => [g.team.id, g.leader.id, g.count]), [['ag', 'own', 2]], 'a past-due agency still counts; an ended one does not')
  assert.deepEqual(s.solo.map(a => a.id).sort(), ['gone', 'solo', 'x'], 'an ended agency\'s owner and agent are solo')
  assert.deepEqual(s.counts, { all: 10, ours: 5, agencies: 2, solo: 3 })
  assert.equal(s.counts.ours + s.counts.agencies + s.counts.solo, s.counts.all, 'every agent in exactly one tab')
})

test('P1145: no Saint Imperial by name → the oldest house team is ours; no house team → none', () => {
  assert.equal(mainTeamOf([{ id: 'b', kind: 'house', name: 'B', created_at: '2026-05-01' }, { id: 'a', kind: 'house', name: 'A', created_at: '2026-02-01' }]).id, 'a')
  assert.equal(mainTeamOf([{ id: 'g', kind: 'agency', status: 'active', name: 'G' }]), null)
  assert.equal(splitAgents([ag('a', 'A')], [], []).solo.length, 1)
  assert.equal(teamIsOn({ kind: 'house', active: false }), false)
  assert.equal(teamIsOn({ kind: 'agency', status: 'removed' }), false)
})

test('P1145: owner pays the plan plus what he covers; old ?tab= links land on Our team', () => {
  const words = l => `${l.product} x${l.count}`
  assert.deepEqual(ownerPays({ plan_cents: 29900, sponsored: { lines: [{ product: 'dialer', count: 2 }] } }, null, words), { plan: 29900, lines: ['dialer x2'], none: false })
  assert.deepEqual(ownerPays({}, 31900, words), { plan: 31900, lines: [], none: true })
  assert.equal(splitTabOf('teams'), 'ours')
  assert.equal(splitTabOf(null), 'ours')
  assert.equal(splitTabOf('agencies'), 'agencies')
  assert.equal(splitTabOf('solo'), 'solo')
})

test('P1145: sample data fills all three tabs (sample agents only)', async () => {
  const ids = [...read('./adminshell/data.js').matchAll(/mkAgent\('([a-z-]+)'/g)].map(m => m[1])
  const agents = ids.map(id => ag(id, id))
  const s = splitAgents(agents, SAMPLE_TEAMS.teams, SAMPLE_TEAMS.members)
  assert.ok(s.ours.main && s.ours.subs.length >= 1, 'Saint Imperial and a sub-team')
  assert.ok(s.agencies.length >= 1 && s.agencies[0].count >= 2, 'an agency with agents')
  assert.ok(s.solo.length >= 1, 'solo agents')
  for (const m of SAMPLE_TEAMS.members) assert.ok(ids.includes(m.agent_id), `${m.agent_id} is a sample agent`)
})

test('P1145: every page has one plain title, no eyebrow line, in all three roles', () => {
  for (const p of ['overview', 'agents', 'setup', 'team', 'leads', 'clients', 'billing', 'messages', 'settings', 'bugs', 'numbers', 'compliance', 'teams', 'ads', 'creatives']) {
    assert.equal(typeof admTitleOf(p), 'string', `admin ${p}`)
  }
  assert.equal(admTitleOf('agents'), 'Agents')
  for (const p of ['/', '/leads', '/calendar', '/clients', '/submit', '/request-service', '/messages', '/activity', '/billing', '/settings', '/more', '/team', '/dialer']) {
    assert.equal(typeof titleOf(p), 'string', `agent ${p}`)
  }
  assert.equal(titleOf('/dialer'), 'Dialer')
  for (const p of ['overview', 'calendar', 'clients', 'schedule', 'pay', 'messages', 'settings', 'more', 'training']) assert.equal(typeof fulTitleOf(p), 'string', `fulfillment ${p}`)
  for (const p of ['today', 'calls', 'clients', 'servicing', 'pay']) assert.equal(typeof oldFulTitleOf(p), 'string', `old fulfillment ${p}`)
  // The four desktop title maps (admin, agent, Fulfillment, old Fulfillment) hold no ['Eyebrow', 'Title'] pair.
  for (const f of ['adminshell/paths.js', 'template/paths.js', 'template/ful/paths.js', 'fulshell/paths.js']) {
    assert.doesNotMatch(read(`./${f}`).match(/const TITLES = \{[\s\S]*?\n\}/)[0], /\['[^']*', '[^']*'\]/, f)
  }
})
