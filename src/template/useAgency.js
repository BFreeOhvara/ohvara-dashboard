// P1131 — the owner's agency (my_agency) and what an agent's team pays for them (my_team_pays). Real data on a real
// account; sample data otherwise, with the buttons changing it in memory only. Sample state from ?agency=
// (none · pending · active · past_due · canceling · ended · member), default none (the Start a team card). member = an
// agent on someone else's agency: the "Paid by" card, no Start a team.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { AGENCY } from '../hooks/agencyReal'
import { useDataSource } from './data'
import { sampleAgency, SAMPLE_SPONSORS, SAMPLE_TEAM_PAYS } from './agencySample'
import { openCard, openPay, sampleCard } from '../lib/payHere.js'
import { AGENCY_PRICES } from '../lib/agency1131'
import { sampleServicing } from '../lib/servicing1011.js'

const STATES = ['none', 'pending', 'active', 'past_due', 'canceling', 'ended', 'member', 'house']
const fromUrl = () => {
  if (typeof window === 'undefined') return 'none'
  const v = new URLSearchParams(window.location.search).get('agency')
  return STATES.includes(v) ? v : 'none'
}

// Sample store: shared by every component on the page, reset on reload. P1166: ?agency= is read when the page loads (the
// phone app moves to its tab addresses without the query before the store is first read).
const START = fromUrl()
let sample = null
const subs = new Set()
const emit = () => subs.forEach(f => f())
const sampleState = () => {
  if (!sample) sample = { state: START, sponsors: SAMPLE_SPONSORS.slice(), removed: [] }
  return sample
}
const setSample = patch => { sample = { ...sampleState(), ...patch }; emit() }
const sampleData = () => {
  const s = sampleState()
  if (s.state === 'member') return { ...sampleAgency('none'), member: true }
  const d = sampleAgency(s.state, s.sponsors.filter(x => x.status !== 'ended'))
  if (d.roster) d.roster = d.roster.filter(r => !s.removed.includes(r.agent_id))
  return d
}
const wait = () => new Promise(r => setTimeout(r, 350))

// The sample side of every call the page makes, so the flow can be clicked through end to end.
export const SAMPLE_AGENCY_API = {
  async quote() { const d = new Date(); const n = new Date(d.getFullYear(), d.getMonth() + 1, d.getDate()); return { today_cents: 29900, monthly_cents: 29900, then_cents: 29900, bill_to: n.toISOString().slice(0, 10), prorated: false } },
  async start() {
    if (!sampleCard.saved) { await openPay({ title: 'Agency plan', amount_cents: AGENCY_PRICES.plan_cents }); sampleCard.saved = true }
    await wait(); setSample({ state: 'active' }); return { status: 'active' }
  },
  async cancel() { await wait(); setSample({ state: 'canceling' }); return { status: 'canceling' } },
  async keep() { await wait(); setSample({ state: 'active' }); return { status: 'active' } },
  async retry() { await wait(); setSample({ state: 'active' }); return { retried: 1 } },
  async pay(product, agentId, on, words = {}) {
    // P1160: no saved sample card yet → the same in-portal card window as the real one (?card=none).
    if (on && !sampleCard.saved) { await openCard({ title: words.title || 'Pay for your agents', line: 'Your card is saved for what you pay for your agents. Sample only.' }); sampleCard.saved = true }
    await wait()
    const s = sampleState()
    const same = x => x.product === product && (x.agent_id || null) === (agentId || null) && x.status !== 'ended'
    // P1011: like the server (migration 333), no new paying for Servicing while it's Coming soon.
    if (on && product === 'servicing' && !sampleServicing.get() && !s.sponsors.some(same)) throw new Error('Servicing is coming soon. Nothing was changed.')
    const sponsors = on
      ? (s.sponsors.some(same) ? s.sponsors.map(x => (same(x) ? { ...x, status: 'active', ends_on: null } : x))
        : [...s.sponsors, { id: `sp${Date.now()}`, product, agent_id: agentId || null, status: 'active' }])
      : s.sponsors.map(x => (same(x) ? { ...x, status: 'ending', ends_on: sampleAgency('active').team.period_end } : x))
    setSample({ sponsors })
    return { ok: true }
  },
  async remove(agentId) { await wait(); setSample({ removed: [...sampleState().removed, agentId] }); return { ok: true } },
  async leave() { await wait(); return { ok: true } },
  async find(contact) { await wait(); return contact.includes('@') || contact.replace(/\D/g, '').length >= 10 ? { id: 's-team', name: 'Summit Life Group', owner: 'Dana' } : null },
  async requestJoin() { await wait(); return { ok: true } },
}

export function useAgency() {
  const real = useDataSource() === 'real'
  const snap = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => sample, () => sample)
  const [s, setS] = useState({ data: null, loading: real })
  const refresh = useCallback(() => (real
    ? AGENCY.mine().then(d => setS({ data: d, loading: false }), () => setS({ data: null, loading: false }))
    : Promise.resolve()), [real])
  useEffect(() => { if (real) refresh() }, [real, refresh])
  const api = real ? AGENCY : SAMPLE_AGENCY_API
  if (!real) { void snap; return { data: sampleData(), loading: false, refresh, api, real } }
  return { ...s, refresh, api, real }
}

export function useTeamPays() {
  const real = useDataSource() === 'real'
  const [pays, setPays] = useState(real ? null : SAMPLE_TEAM_PAYS)
  useEffect(() => {
    if (!real) return undefined
    let alive = true
    AGENCY.teamPays().then(d => { if (alive) setPays(d) }, () => { if (alive) setPays(null) })
    return () => { alive = false }
  }, [real])
  return real ? pays : (fromUrl() === 'member' ? SAMPLE_TEAM_PAYS : null)
}
