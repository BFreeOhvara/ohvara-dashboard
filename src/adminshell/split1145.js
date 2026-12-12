// P1145 — Admin › Agents split the way the business is: Our team (Saint Imperial: its Team Leader, his agents, and any
// sub-teams inside it), Agencies (every team that isn't ours, run by its owner on the $299 Agency plan), and Solo agents
// (on no team). Plain logic, no React, so node --test covers it. Teams come from agent_teams (kind 'house' = ours,
// 'agency' = someone else's) and agent_team_members; sample data has its own (data.js SAMPLE_TEAMS).

// An agency that ended or was turned off has no team any more: its agents count as solo (they pay public prices).
const AGENCY_GONE = ['ended', 'removed']
export const teamIsOn = t => !!t && (t.kind === 'agency' ? !AGENCY_GONE.includes(t.status) : t.active !== false)

// Our main team: the one named Saint Imperial, else the oldest house team. The other house teams are its sub-teams.
export const MAIN_NAME = 'Saint Imperial'
export function mainTeamOf(teams) {
  const house = (teams || []).filter(t => t.kind !== 'agency' && teamIsOn(t))
  return house.find(t => /saint\s*imperial/i.test(t.name || '')) || [...house].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))[0] || null
}

// agents: the admin agent list. teams: [{ id, name, kind, status, active, leader_id, created_at, ... }]. members:
// [{ agent_id, team_id }]. A leader is on his own team even without a member row.
export function splitAgents(agents = [], teams = [], members = []) {
  const on = (teams || []).filter(teamIsOn)
  const byId = new Map(on.map(t => [t.id, t]))
  const teamOf = new Map()
  for (const m of members || []) if (byId.has(m.team_id)) teamOf.set(m.agent_id, m.team_id)
  for (const t of on) teamOf.set(t.leader_id, t.id)
  const agentById = new Map(agents.map(a => [a.id, a]))
  const group = t => {
    const leader = agentById.get(t.leader_id) || null
    const list = agents.filter(a => teamOf.get(a.id) === t.id && a.id !== t.leader_id)
    return { team: t, leader, agents: list, count: list.length + (leader ? 1 : 0) }
  }
  const main = mainTeamOf(on)
  const subs = on.filter(t => t.kind !== 'agency' && t !== main).sort((a, b) => String(a.name).localeCompare(String(b.name))).map(group)
  const mainG = main ? group(main) : null
  const agencies = on.filter(t => t.kind === 'agency').sort((a, b) => String(a.name).localeCompare(String(b.name))).map(group)
  const solo = agents.filter(a => !teamOf.has(a.id))
  const oursCount = (mainG?.count || 0) + subs.reduce((n, g) => n + g.count, 0)
  return {
    ours: { main: mainG, subs, count: oursCount },
    agencies,
    solo,
    counts: { all: agents.length, ours: oursCount, agencies: agencies.reduce((n, g) => n + g.count, 0), solo: solo.length },
  }
}

// What an agency owner pays: the plan, then whatever he covers for his agents (309's bill lines, worded by lineText).
export function ownerPays(team, planCents, lineText) {
  const plan = Number(team?.plan_cents ?? planCents ?? 29900)
  const lines = (team?.sponsored?.lines || []).map(lineText)
  return { plan, lines, none: lines.length === 0 }
}

// P1156 (Brayden, Dec 11): every agent shows in Admin › Agents, paid or not. The ones who haven't bought anything
// (useAdmIdleSignups, a.idle) join the split like anyone else (Solo until they're on a team) with a "Nothing on yet" tag.
// They stay out of the head counts and every other admin number, as before.
export const IDLE_WORD = 'Nothing on yet'
export function withIdle(agents = [], idle = []) {
  const seen = new Set((agents || []).map(a => a.id))
  return [...(agents || []), ...(idle || []).filter(a => !seen.has(a.id)).map(a => ({ ...a, idle: true }))]
}

// The tab a ?tab= value opens. Old links (?tab=teams from P1129, the old All list) land on Our team.
export const SPLIT_TABS = [['ours', 'Our team'], ['agencies', 'Agencies'], ['solo', 'Solo agents']]
export const splitTabOf = v => (v === 'agencies' ? 'agencies' : v === 'solo' ? 'solo' : 'ours')
