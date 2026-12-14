// P1159 — the Team tab's data. Real account: my_team (who sees the tab), team_page (agents and their numbers),
// team_invites, team_live_calls, team_live (P1165: live status, every few seconds). Sample (/template, ?agency=house|active|past_due|canceling): the
// same shapes from the sample agency, with Invite, Cancel, Approve and Decline changing them in memory only.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useDataSource } from './data'
import { useAccount } from './kit'
import { useMyTeam } from './useMyTeam'
import { useAgency } from './useAgency'
import { showsTeamTab } from '../lib/team1120'
import { isOn } from '../lib/agency1131.js'

const at = n => new Date(Date.now() - n * 3600000).toISOString()
// P1169: the sample team's AP by day (last 30) and by month (last 12), for the header's sparkline.
const SAMPLE_TREND = {
  days: Array.from({ length: 30 }, (_, i) => Math.max(0, Math.round(1800 + 1400 * Math.sin(i / 3.2) + i * 90 - (i % 6 === 0 ? 1600 : 0)))),
  months: Array.from({ length: 12 }, (_, i) => Math.round(26000 + i * 4200 + 6000 * Math.sin(i / 1.7))),
}

// Sample numbers per agent: [week appts, week sales, week AP, month appts, month sales, month AP, dialer min this week, hours since active, on]
const NUMBERS = {
  's-own': [6, 2, 3600, 21, 6, 11400, 310, 1, true],
  's-ana': [5, 2, 4200, 18, 5, 12600, 280, 3, true],
  's-ben': [4, 1, 1500, 16, 4, 8800, 240, 5, true],
  's-cara': [3, 1, 2100, 11, 3, 6300, 95, 26, true],
  's-dev': [7, 3, 5400, 22, 7, 14100, 400, 2, true],
  's-eli': [0, 0, 0, 2, 0, 0, 0, 120, false],
  's-fay': [2, 1, 1800, 9, 2, 3900, 60, 30, true],
  's-gus': [1, 0, 0, 4, 1, 1200, 30, 48, true],
  's-hana': [0, 0, 0, 0, 0, 0, 0, 200, false],
}
// P1169: today and all time from the same numbers; Fay has one sale with no AP yet (the "add AP" nudge).
// s-own is the sample account (Dana): red = the colour her name gives the nav avatar, which has no saved colour here.
const COLORS = { 's-own': 'red', 's-ana': 'green', 's-ben': 'yellow', 's-cara': 'red', 's-dev': 'blue', 's-eli': 'green', 's-fay': 'yellow', 's-gus': 'red', 's-hana': 'blue' }
const row = (id, name, extra = {}) => {
  const n = NUMBERS[id] || [0, 0, 0, 0, 0, 0, 0, 2, false]
  const noAp = id === 's-fay' ? 1 : 0
  return {
    agent_id: id, name, avatar_color: COLORS[id] || null, on: n[8], last_active: at(n[7]), joined_at: at(24 * 12),
    today: { appointments: Math.ceil(n[0] / 4), sales: n[1] ? 1 : 0, ap: n[1] ? Math.round(n[2] / n[1]) : 0, no_ap: 0 },
    week: { appointments: n[0], sales: n[1], ap: n[2], no_ap: noAp }, month: { appointments: n[3], sales: n[4], ap: n[5], no_ap: noAp },
    all: { appointments: n[3] * 5, sales: n[4] * 5, ap: n[5] * 5, no_ap: noAp },
    dialer_minutes_week: n[6], dialer_month: { dials: n[6] * 3, connects: Math.round(n[6] / 4), talk_secs: n[6] * 25, sold: n[4] },
    ...extra,
  }
}

// ── Sample store (invites, join requests, agents who joined): shared by the page, reset on reload ──────────────────
let sample = null
const subs = new Set()
const emit = () => subs.forEach(f => f())
const state = () => {
  if (!sample) {
    sample = {
      invites: [
        { id: 'i1', channel: 'email', to: 'jordan.reyes@example.com', sent_at: at(30), expires_at: at(-24 * 5) },
        { id: 'i2', channel: 'sms', to: '+15125550147', sent_at: at(4), expires_at: at(-24 * 6.8) },
      ],
      requests: [
        { id: 'r1', agent_id: 's-ivy', name: 'Ivy Moreno', email: 'ivy.moreno@example.com', at: at(5) },
        { id: 'r2', agent_id: 's-jon', name: 'Jon Price', email: 'jon.price@example.com', at: at(28) },
      ],
      joined: [],
      listening: null,  // P1165: the sample call he's listening to
    }
  }
  return sample
}
const set = patch => { sample = { ...state(), ...patch }; emit() }
const wait = () => new Promise(r => setTimeout(r, 300))

export const SAMPLE_TEAM_API = {
  async invites() { return state().invites },
  async invite(channel, to) {
    await wait()
    const s = state()
    const rest = s.invites.filter(i => i.to !== to)
    set({ invites: [{ id: `i${Date.now()}`, channel, to, sent_at: new Date().toISOString(), expires_at: at(-24 * 7) }, ...rest] })
    return { ok: true }
  },
  async inviteCancel(id) { await wait(); set({ invites: state().invites.filter(i => i.id !== id) }); return { ok: true } },
  async requests() { return state().requests },
  async decide(id, approve) {
    await wait()
    const s = state()
    const r = s.requests.find(x => x.id === id)
    set({ requests: s.requests.filter(x => x.id !== id), joined: approve && r ? [...s.joined, row(r.agent_id, r.name, { joined_at: new Date().toISOString(), on: false, last_active: at(1) })] : s.joined })
    return { ok: true }
  },
  async live() { return [] },
  // P1165: live status per agent (sample: Ana on a call, Dev dialing, a few available, the rest offline).
  async agentsLive() {
    const since = new Date(Date.now() - 134000).toISOString()
    const call = { id: 'sc-ana', kind: 'dialer', client: 'Mary', since, listening: state().listening === 'sc-ana', can_listen: true }
    const live = { 's-ana': ['call', 7], 's-dev': ['dialing', 12], 's-own': ['available', 4], 's-ben': ['available', 9], 's-fay': ['available', 2], 's-cara': ['offline', 3] }
    return Object.keys(NUMBERS).concat(state().joined.map(j => j.agent_id)).map(id => ({
      agent_id: id, status: live[id]?.[0] || 'offline', calls_today: live[id]?.[1] ?? 0, call: id === 's-ana' ? call : null,
    }))
  },
  async listenStart(callId) { await wait(); set({ listening: callId }); return { ok: true } },
  async listenStop() { await wait(); set({ listening: null }); return { ok: true, ended: 1 } },
}

// Who sees the Team tab. Sample: ?agency=house (our Team Leader) or an agency that's on.
export function useTeamTab() {
  const real = useDataSource() === 'real'
  const { data: mine } = useMyTeam()
  const { data: a } = useAgency()
  if (real) return { show: showsTeamTab(mine), kind: mine?.team?.kind || null }
  const t = a?.team
  const show = !!t && (t.kind === 'house' || isOn(t.status))
  return { show, kind: show ? (t.kind === 'house' ? 'house' : 'agency') : null }
}

// The page's data: { team, role, agents, roster } plus the api for its buttons.
export function useTeamPage() {
  const real = useDataSource() === 'real'
  const account = useAccount()
  const agency = useAgency()
  const snap = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => sample, () => sample)
  const [s, setS] = useState({ data: null, loading: real, error: null })
  const refresh = useCallback(() => (real
    ? TEAM.page().then(d => setS({ data: d, loading: false, error: null }), e => setS({ data: null, loading: false, error: e.message }))
    : Promise.resolve()), [real])
  useEffect(() => { if (real) refresh() }, [real, refresh])
  if (real) return { ...s, refresh, api: TEAM, agency, real }
  void snap
  const a = agency.data
  const t = a?.team
  // P1169: ?team=N shows the first N people (1 to 5 for the podium checks).
  const only = Number(new URLSearchParams(window.location.search).get('team'))
  const data = t ? {
    team: { id: t.id, name: t.name, kind: t.kind === 'house' ? 'house' : 'agency', status: t.status },
    role: t.kind === 'house' ? 'leader' : 'owner',
    agents: [
      ...(a.roster || []).map(r => row(r.agent_id, r.owner ? (account?.name || 'You') : r.name, { leader: !!r.owner, you: !!r.owner, joined_at: r.joined_at })),
      ...state().joined,
    ].slice(0, only > 0 ? only : undefined),
    trend: SAMPLE_TREND,
  } : null
  return { data, loading: false, error: null, refresh, api: SAMPLE_TEAM_API, agency, real }
}
