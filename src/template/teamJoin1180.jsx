import { useState } from 'react'
import { UserPlus, Building2, RotateCcw, CalendarDays, Hourglass, PartyPopper } from 'lucide-react'
import { useNote } from './kit'
import { useDataSource } from './data'
import { useMyTeam } from './useMyTeam'
import { useAgency } from './useAgency'
import { TEAM, JOIN } from '../hooks/teamReal'
import { TEAM_PRICES } from '../lib/priceBook'
import { DIALER_DEFAULTS } from '../lib/dialer'
import { AGENCY_PRICES, START_REFUSAL, isOn, money } from '../lib/agency1131.js'
import { joinState, applyBody, shortWhen, myZone } from '../lib/join1232'
import { SAMPLE_JOIN, useSampleJoin } from './joinSample1232'
import { useJoinView } from './useJoin1232'

// P1180 / P1232 (Brayden, Dec 22: "build your own team and join our team are two completely different things") — the two
// team cards' words and buttons for Billing (desktop and phone) and Settings. Join our team = apply + book a call, free.
// Build your own team = the P1131 agency, $299 a month. One card never mentions the other's button.

export function useJoinTeam() {
  const real = useDataSource() === 'real'
  const live = useJoinView(real)
  const sample = useSampleJoin()
  const view = real ? live.data : sample
  const { data: agency } = useAgency()
  const { refresh: refreshTeam } = useMyTeam()
  const note = useNote()
  const [sheet, setSheet] = useState(null)   // 'apply' | 'pick' | 'confirm'
  const [busy, setBusy] = useState(false)
  // Sample: their own team on (?agency=active) = the owner's Join card.
  const own = !real && agency?.team && !agency.member && isOn(agency.team.status) ? { name: agency.team.name } : null
  const v = view && own ? { ...view, owner: view.owner || own } : view
  const state = joinState(v)
  const api = real ? JOIN : SAMPLE_JOIN
  const run = async (fn, ok) => {
    setBusy(true)
    try { const r = await fn(); if (real) await live.refresh(); if (ok) note(real ? ok : `${ok}. Sample only`); return r } finally { setBusy(false) }
  }
  const quiet = (fn, ok) => run(fn, ok).catch(e => note.bad(e.message))
  return {
    view: v, state, team: v?.team || 'our team', sheet, busy, loading: real && live.loading,
    openApply: () => setSheet('apply'), openPick: () => setSheet('pick'), openConfirm: () => setSheet('confirm'), close: () => setSheet(null),
    apply: async f => { await run(() => api.apply(applyBody(f)), 'Application sent'); setSheet('pick') },
    book: (at, tz) => run(() => api.book(at, tz, v?.app?.token)),
    cancelCall: () => quiet(() => api.cancel(v?.app?.token), 'Call canceled. Pick a new time any time'),
    withdraw: () => quiet(() => api.withdraw(), 'Application withdrawn'),
    accept: async () => { await run(() => api.accept(), `You’re on ${v?.team || 'the team'}`); setSheet(null); if (real) await refreshTeam() },
    cancelOther: () => quiet(() => TEAM.cancelRequest(), 'Request cancelled'),
  }
}

const day = d => new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' }).format(new Date(`${d}T12:00:00`))
const wk = c => money(c)

// The Join card: { chip, line, gets, actions: [{ key, label, icon, main, onClick }] }
export function joinCard(join) {
  const { state, view, team } = join
  const base = { k: 'join', tone: 'teal', phoneTone: 'butter', icon: UserPlus, title: 'Join our team', price: 'Free', who: 'You want to sell with us.', state }
  const withdraw = { key: 'withdraw', label: 'Withdraw', onClick: join.withdraw }
  if (state === 'none') {
    return { ...base,
      gets: ['We get you contracted', 'Training, and leaders who coach your calls', `Team prices: Dialer + Text ${wk(TEAM_PRICES.dialer_cents ?? DIALER_DEFAULTS.team_cents)} a week, not ${wk(DIALER_DEFAULTS.public_cents)}`],
      actions: [{ key: 'apply', label: 'Apply', icon: UserPlus, main: true, onClick: join.openApply }] }
  }
  if (state === 'pick') return { ...base, icon: CalendarDays, chip: ['warn', 'Pick a time'], who: 'Your application is in. Next, pick a time for a 15-minute call with a Team Leader.', actions: [{ key: 'pick', label: 'Pick a time', icon: CalendarDays, main: true, onClick: join.openPick }, withdraw] }
  if (state === 'booked') return { ...base, icon: CalendarDays, chip: ['blue', `Call ${shortWhen(view.app.call.at, myZone())}`], who: 'A Team Leader calls you. It takes about 15 minutes.', actions: [{ key: 'move', label: 'Move', icon: CalendarDays, main: true, onClick: join.openPick }, { key: 'cancel', label: 'Cancel call', onClick: join.cancelCall }] }
  if (state === 'review') return { ...base, icon: Hourglass, chip: ['blue', 'We’re reviewing'], who: 'Thanks for talking with us. We’ll let you know here and by email. Nothing on your plan or bill has changed.', actions: [withdraw] }
  if (state === 'offer') return { ...base, icon: PartyPopper, chip: ['green', 'You’re in'], who: `${team} wants you on the team. Team prices start with your next bill once you join.`, actions: [{ key: 'accept', label: 'Join the team', main: true, onClick: join.openConfirm }, { ...withdraw, label: 'No thanks' }] }
  if (state === 'no') return { ...base, chip: ['mute', 'Not right now'], who: `It’s not a fit right now. You can apply again on ${day(view.app.again_on)}. Your account stays the same.`, actions: [] }
  if (state === 'owner') return { ...base, chip: null, who: `You run ${view.owner.name}, and you can only be on one team. To apply to ours, close your team first (Team, then Billing).`, actions: [] }
  if (state === 'other') return { ...base, chip: ['warn', 'Request sent'], who: `Your request to join ${view.other.team || 'another team'} is with its owner. Cancel it if you’d rather apply to ours.`, actions: [{ key: 'cancel-other', label: 'Cancel request', onClick: join.cancelOther }] }
  return null
}

// Build your own team. canPay false = the phone app (no payments there, P775): its button points at the website.
export function useBuildTeam({ canPay = true } = {}) {
  const real = useDataSource() === 'real'
  const { data: a, api, refresh } = useAgency()
  const note = useNote()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const t = a?.team && !a.member ? a.team : null   // a team they own that's off
  const locked = t && (t.status === 'paused' || t.status === 'removed')
  const price = a?.prices?.plan_cents ?? AGENCY_PRICES.plan_cents
  const retry = async () => {
    setBusy(true)
    try { await api.start({ name: t.name, npn: t.npn, size: t.size }); await refresh(); note(real ? 'Trying your card again' : 'Paid. You’re an Agency Owner. Sample only') } catch (e) { note.bad(START_REFUSAL[e.code] || e.message) }
    setBusy(false)
  }
  const pending = t?.status === 'pending'
  const card = {
    k: 'build', tone: 'blue', phoneTone: 'sky', icon: Building2, title: 'Build your own team', price: money(price), per: ' a month',
    chip: t ? [pending ? 'warn' : 'mute', `${t.name} · ${pending ? 'Payment pending' : 'Off'}`] : null,
    who: locked ? `${t.name} is turned off. Message Support about it.` : t ? 'Your team is off. Turn it back on any time.' : 'You run your own agents.',
    gets: ['Your own Team page: invite agents, see their numbers, listen in on calls', `Agency prices for you and your agents: Dialer + Text ${wk(a?.prices?.dialer_cents ?? AGENCY_PRICES.dialer_cents)} a week`, 'Pay for things for your agents if you want to'],
    actions: locked ? [] : !canPay ? [] : pending
      ? [{ key: 'retry', label: 'Try my card again', icon: RotateCcw, main: true, onClick: retry }]
      : [{ key: 'start', label: t ? 'Start my team again' : 'Start your team', icon: Building2, main: true, onClick: () => setOpen(true) }],
  }
  return { card, open, setOpen, busy, prev: t, saved: a?.card, price, canStart: !locked }
}
