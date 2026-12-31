import { useMemo } from 'react'
import { adminTeamData } from '../data'
import { SERVICING } from './switches'
import { onSampleDays } from './clock'
import { TRAININGS } from './agency.js'
import { useInAgency } from './useAgency'

// P1293 — the same made-up people as today's sample (template/data), with Servicing off (switches.js). A screen that asks "is Servicing
// on?" hears no, so its words for our team go by themselves, and the calls, messages and checks our VAs would do aren't in the lists.
const BASE = adminTeamData(false, null)
const OURS = new Set(['ap1', 'ap5', 'ap6', 'ap7'])   // packet check, reviews, check-in: our team's calls
const useOnly = (r, f) => { const data = useMemo(() => f(r.data), [r.data, f]); return useMemo(() => ({ ...r, data }), [r, data]) }
const noPlan = b => ({ ...b, picked: b.picked.filter(k => k !== 'servicing') })
const noCalls = l => l.filter(a => !OURS.has(a.id))
const noThreads = l => l.filter(t => !t.client_id)
const noChecks = d => ({ ...d, now: d.now.filter(n => n.kind !== 'check') })
const TEAM = /fulfillment|packet|review call|welcome call|check-in|our team|the team/i
const noTeam = l => (Array.isArray(l) ? l.filter(a => !TEAM.test(`${a.text || ''} ${a.what || ''} ${a.label || ''} ${a.by || ''} ${a.sub || ''}`)) : l)

// The Dialer's week is worked out when the page loads, before the clock says Nov 2 (clock.js).
const onDay = d => (d?.subscription ? { ...d, subscription: (s => ({ ...s, weekday: new Date(`${s.period_end}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) }))(onSampleDays(d.subscription)) } : d)
// One time per person: Mark's lead says 11, today's calendar says 10. Their agency's trainings are on it too.
const oneTime = l => l.map(a => (a.id === 'ap9' ? { ...a, time: '11:00 AM', ...(a.iso ? { iso: new Date(Date.parse(a.iso) + 36e5).toISOString() } : {}) } : a)), withClass = l => [...oneTime(l), ...TRAININGS]
const useAppointments = f => useOnly(useOnly(BASE.useAppointments(), f), useInAgency() ? withClass : oneTime)
const asIs = l => l
const NOW = { ...BASE, useAppointments: () => useAppointments(asIs), dialer: { ...BASE.dialer, useDialer: o => useOnly(BASE.dialer.useDialer(o), onDay) } }

export const IMPL = SERVICING ? NOW : {
  ...NOW,
  useBilling: () => useOnly(BASE.useBilling(), noPlan),
  useAppointments: () => useAppointments(noCalls),
  useThreads: () => useOnly(BASE.useThreads(), noThreads),
  useNeeds: () => useOnly(BASE.useNeeds(), noChecks),
  useActivity: () => useOnly(BASE.useActivity(), noTeam),
}
