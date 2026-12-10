// P1145 — the team structure for Admin › Agents. Real: agent_teams + agent_team_members (admins read both, migration 298
// RLS) and what each agency owner pays (admin_agencies, migration 308/309). Sample: data.js SAMPLE_TEAMS.
// Kept out of data.js so node tests of the sample store never load the Supabase client.
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAdmSource, SAMPLE_TEAMS } from './data'

export async function loadTeams(db) {
  const [t, m, ag] = await Promise.all([
    db.from('agent_teams').select('id, name, kind, status, active, leader_id, plan_cents, created_at'),
    db.from('agent_team_members').select('agent_id, team_id'),
    db.rpc('admin_agencies'),
  ])
  if (t.error) throw new Error(t.error.message)
  if (m.error) throw new Error(m.error.message)
  // Owner-pays lines are extra: if admin_agencies fails the split still shows, just without them.
  const agencies = ag.error ? [] : ag.data?.agencies || []
  const pays = new Map(agencies.map(a => [a.id, a.sponsored || null]))
  return {
    teams: (t.data || []).map(x => ({ ...x, sponsored: pays.get(x.id) || null })),
    members: m.data || [],
    planCents: ag.error ? null : ag.data?.settings?.plan_cents ?? null,
  }
}

export function useAdmTeams() {
  const src = useAdmSource()
  const q = useQuery({ queryKey: ['p1145', 'admin', 'teams'], enabled: src === 'real', refetchInterval: 60000, queryFn: () => loadTeams(supabase) })
  if (src !== 'real') return { data: SAMPLE_TEAMS, ready: true }
  return { data: q.data || { teams: [], members: [], planCents: null }, ready: !!q.data, error: q.error?.message || null }
}
