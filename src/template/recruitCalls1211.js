import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useAdminTeam, useDataSource } from './data'
import { apiKey } from '../lib/keep.js'
import { useKept } from '../hooks/useKept'
import { TEAM } from '../hooks/teamReal'
import { useTeamTab } from './useTeamPage'
import { LAYER_KEY, DEFAULT_RECRUIT_WEEK } from '../lib/recruitCall1211.js'

// P1211 — recruitment calls booked on saintimperialgroup.com, for every Team Leader of our house team: the Calendar's
// "Recruiting" layer (desktop + phone), the call pop-up and the Recruiting cards. Real: migration 351 through
// TEAM (lib/team1120.js). Sample: four calls in the sample week (Mon Nov 2, 2:14 PM), changed in memory only.

// The sample clock as an instant: Mon, Nov 2 2026, 2:14 PM Central (CST).
export const SAMPLE_CLOCK_MS = Date.parse('2026-11-02T20:14:00Z')
const ME = { id: 's-own', name: 'Dana Whitfield' }
const MARCUS = { id: 's-marcus', name: 'Marcus Taylor' }
const app = (id, first, last, st, licensed, path, stage, i, utm = {}, note = null) => ({
  id, first, name: `${first} ${last}`, email: `${first.toLowerCase()}.${last.toLowerCase()}@example.com`, phone: `+1512555${String(1010 + i).slice(-4)}`,
  state: st, licensed, path, years: ['new', '1-2', '6-10', '3-5'][i] || 'new', note, source: utm.landing || 'saintimperialgroup.com/apply', utm, stage, status: 'pending',
})
const START = () => [
  { id: 'sc-tyler', at: '2026-11-02T17:00:00Z', minutes: 15, owner_id: ME.id, owner_name: ME.name, outcome: null, requests: [],
    app: app('sr4', 'Tyler', 'Brooks', 'NC', true, 'licensed', 'booked', 3) },
  { id: 'sc-andre', at: '2026-11-02T22:30:00Z', minutes: 15, owner_id: ME.id, owner_name: ME.name, outcome: null,
    requests: [{ id: 'sq-1', from_id: MARCUS.id, from_name: MARCUS.name, at: '2026-11-02T19:40:00Z' }],
    app: app('sr2', 'Andre', 'Wallace', 'GA', true, 'licensed', 'booked', 1, { source: 'ig', medium: 'paid', campaign: 'dec-recruit', landing: 'saintimperialgroup.com/licensed' }) },
  { id: 'sc-maria', at: '2026-11-03T16:00:00Z', minutes: 15, owner_id: null, owner_name: null, outcome: null, requests: [],
    app: app('sr1', 'Maria', 'Lopez', 'TX', false, 'getting_licensed', 'booked', 0, { source: 'fb', medium: 'paid', campaign: 'dec-recruit', content: 'vsl-30s', landing: 'saintimperialgroup.com/get-licensed' }, 'Ready to start ASAP. Evenings work best.') },
  { id: 'sc-keisha', at: '2026-11-05T00:30:00Z', minutes: 15, owner_id: MARCUS.id, owner_name: MARCUS.name, outcome: null, requests: [],
    app: app('sr3', 'Keisha', 'Morgan', 'FL', true, 'team', 'booked', 2, { source: 'fb', medium: 'paid', campaign: 'leaders-q1', landing: 'saintimperialgroup.com/leaders' }, 'I run 6 agents now.') },
]

let sample = null
const subs = new Set()
const st = () => (sample ||= { calls: START(), hours: null })
const put = patch => { sample = { ...st(), ...patch }; subs.forEach(f => f()) }
const wait = () => new Promise(r => setTimeout(r, 250))
const edit = (id, fn) => put({ calls: st().calls.map(c => (c.id === id ? fn(c) : c)) })
const one = id => { const c = st().calls.find(x => x.id === id); if (!c) throw new Error('That call was canceled'); return c }

export const SAMPLE_RECRUIT_API = {
  async recruitCalls() { return { me: ME.id, admin: false, leader: true, leaders: [ME, MARCUS], calls: st().calls.filter(c => c.status !== 'canceled') } },
  async recruitClaim(id) {
    await wait(); const c = one(id)
    if (c.owner_id && c.owner_id !== ME.id) throw new Error(`${c.owner_name.split(' ')[0]} already took it. You can ask to take it.`)
    edit(id, x => ({ ...x, owner_id: ME.id, owner_name: ME.name })); return { ok: true }
  },
  async recruitAsk(id) {
    await wait(); const c = one(id)
    if (!c.requests.some(q => q.from_id === ME.id)) edit(id, x => ({ ...x, requests: [...x.requests, { id: `sq-${Date.now()}`, from_id: ME.id, from_name: ME.name, at: new Date().toISOString() }] }))
    return { ok: true }
  },
  async recruitAnswer(requestId, accept) {
    await wait()
    const c = st().calls.find(x => x.requests.some(q => q.id === requestId))
    if (!c) throw new Error('That ask was already answered')
    const q = c.requests.find(x => x.id === requestId)
    edit(c.id, x => ({ ...x, requests: [], ...(accept ? { owner_id: q.from_id, owner_name: q.from_name } : null) }))
    return { ok: true, accepted: !!accept }
  },
  async recruitOutcome(id, outcome) {
    await wait()
    edit(id, x => ({ ...x, outcome, owner_id: x.owner_id || ME.id, owner_name: x.owner_name || ME.name, ...(outcome === 'no_show' ? { status: 'canceled' } : null) }))
    return { ok: true }
  },
  async recruitHours() { await wait(); return { week: st().hours?.week || DEFAULT_RECRUIT_WEEK, tz: st().hours?.tz || 'America/Chicago', saved: !!st().hours } },
  async recruitHoursSave(week, tz) { await wait(); put({ hours: { week, tz } }); return { ok: true } },
}

// P1285: an admin sees the calls and never takes one (the server says leader: false too).
const ADMIN_SAMPLE_CALLS = { ...SAMPLE_RECRUIT_API, async recruitCalls() { return { ...(await SAMPLE_RECRUIT_API.recruitCalls()), me: 'admin', admin: true, leader: false } } }

// Who has the layer: a Team Leader of our house team (Saint Imperial). Admins see calls on Recruiting, not here.
export function useIsHouseLeader() {
  const t = useTeamTab()
  return !!t.show && t.kind === 'house'
}

// The calls, loaded when `on`, and again every minute and when the page comes back (so a new booking shows up).
export function useRecruitCalls(on = true) {
  const real = useDataSource() === 'real', admin = useAdminTeam()
  return useRecruitCallsWith(real ? TEAM : admin ? ADMIN_SAMPLE_CALLS : SAMPLE_RECRUIT_API, real, on)
}
// The same with the API handed in (admin shell: its own data source switch).
export function useRecruitCallsWith(api, real, on = true) {
  const snap = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => sample, () => sample)
  // "now" is read when the calls load (every minute on real data), so the pop-up's "How did it go?" turns on by itself.
  const { data: s, error, reload: load } = useKept(apiKey(api, 'recruit-calls'), () => api.recruitCalls().then(d => ({ d, at: real ? Date.now() : SAMPLE_CLOCK_MS })), on)
  const seen = useRef(snap)
  useEffect(() => { if (seen.current !== snap) { seen.current = snap; load() } }, [load, snap]) // a sample change
  useEffect(() => {
    if (!on || !real) return undefined
    const t = setInterval(load, 60000)
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back) }
  }, [on, real, load])
  return { data: s?.d ?? null, error, reload: load, api, real, now: s?.at ?? SAMPLE_CLOCK_MS }
}

// The Calendar's "Recruiting" layer: on unless the leader turned it off (kept on this device).
export function useRecruitLayer() {
  const [on, setOn] = useState(() => { try { return localStorage.getItem(LAYER_KEY) !== 'off' } catch { return true } })
  const set = v => { setOn(v); try { localStorage.setItem(LAYER_KEY, v ? 'on' : 'off') } catch { /* private mode */ } }
  return [on, set]
}
