import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from './useAuth'
import { toLead, toClient, wallOf, weekOf, weekToPortal, portalToRows, toActivity, boughtOf, DEFAULT_TZ } from '../lib/agentReal'
import { atLabel, whenLabel, minutesFrom, needsYouNow, forYourInfo } from '../template/leadLifecycle'
import { bestTimeOf, nextTeamTime } from '../template/bookReal1274.js'
import { canMove, RESULT_LABEL, unsubmittedSales } from '../template/agentView'
import { normalizeSettings } from '../lib/agentSettings'
import { outcomeArgs } from '../lib/leadOutcomes'
// P1011: the reason saved when Not interested is one tap (the agent gives none).
export const NI_ONE_TAP = 'Said not interested on the call'
import { openMethods } from '../lib/payHere'
import { loadProducts, planState, productQuote, productAdd, productRemove, productKeep, signupQuote, signupPay, cardCheck, loadBilling, setLeadProduct, changePlan as planChange, payNow as payNowCall, failedNightOf } from '../lib/leadSpend'
import { loadSignupDetails, saveSignupDetails } from '../lib/signupDetails'
import { productsWord, pickedOf } from '../template/productsView'
import { servicingTurnedOn, withServicing } from '../lib/servicingOn.js'
import { chargeRows } from '../template/billing1148.js'
import { canServe } from '../lib/products.js'
import { zoneOf } from '../lib/callSlots'
import { checkLists, withEmailCover } from '../lib/clientCheck'
import { whyNot } from '../lib/saveWords'
import { nightly as nightlyOf, expected, TIERS } from '../template/spendPlan'
import { DEFAULT_LIVE_HOURS } from '../lib/leadSplit'
import { useNote } from '../template/kit'
import { REAL_DEEDSTONE } from './deedstoneReal'
import { REAL_REACTIVATION } from './reactivationReal'
import { REAL_DIALER } from './dialerReal'
import { REAL_FRESH } from './freshReal'
import { REAL_SERVICING } from './servicingReal'
import { REAL_CARRIER_EMAILS } from './carrierEmailsReal'
import { launchOf } from '../lib/admReal'
import { isNotReadyError } from '../lib/clientPageLog'
import { verifyPassword } from '../lib/verifyPassword'
import { webUrl } from '../lib/native'
import { weekShare, weekAgo } from '../template/weekPace.js'
import { billedAgent, oldSubscriber } from '../lib/portalAccess'

// P848 — the agent portal on real data. The same names and record shapes as the sample door (src/template/data/index.js), read through
// the existing tables, views and RPCs under RLS (an agent reads only their own rows). Nothing here writes on its own.
// A table or function that isn't on the database yet reads as empty (never an error), like P855's fallbacks.
const LIVE = { refetchInterval: 30000 }
const MISSING = ['42P01', 'PGRST205', '42883', 'PGRST202']
export const isMissing = e => !!e && (MISSING.includes(e.code) || /does not exist|could not find/i.test(e.message || ''))
// A query whose source may not exist yet: missing = [] (or the fallback); any other error is a real error.
export async function soft(q, fallback = []) {
  const { data, error } = await q
  if (error) { if (isMissing(error)) return fallback; throw error }
  return data ?? fallback
}

// P890: an agent_lead_pause row as Billing's paused: { from, until } (until null = until they resume).
const dayWord = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
export const pausedOf = row => (row?.active ? { from: dayWord(String(row.paused_at).slice(0, 10)), until: row.resume_on ? dayWord(row.resume_on) : null } : null)

export function useTz() {
  const { profile } = useAuth()
  return profile?.timezone || DEFAULT_TZ
}

// The agent's own wall clock, ticking each minute.
export function useWallNow() {
  const tz = useTz()
  const [ms, setMs] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setMs(Date.now()), 60000); return () => clearInterval(t) }, [])
  return wallOf(ms, tz)
}
export const realClock = tz => () => wallOf(Date.now(), tz)

export function useWeekReal() {
  const now = useWallNow()
  return useMemo(() => weekOf(now), [now])
}

// ── Leads ────────────────────────────────────────────────────────────────────────────────────────────────────────
function useInboundRows() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['p848', 'inbounds', profile?.id], enabled: !!profile?.id, ...LIVE,
    queryFn: () => soft(supabase.rpc('agent_inbounds')),
  })
}
// P1169: the agent's sold leads with their AP (migration 331).
function useMySales() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['p848', 'my-sales', profile?.id], enabled: !!profile?.id, ...LIVE,
    queryFn: async () => { const { data, error } = await supabase.rpc('my_sales'); return error ? [] : (data || []) },
  })
}
// Every event on the agent's leads (RLS: inbound_events follow the lead), grouped by lead.
function useAllLeadEvents() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['p848', 'inbound-events', profile?.id], enabled: !!profile?.id, ...LIVE,
    queryFn: async () => {
      const rows = await soft(supabase.from('inbound_events').select('id, lead_id, kind, state, at, label, detail, actor_name, actor_role, created_at').order('at', { ascending: true }).limit(5000))
      const by = {}
      rows.forEach(e => { (by[e.lead_id] ||= []).push(e) })
      return by
    },
  })
}
export function useLeadsReal() {
  const tz = useTz()
  const rows = useInboundRows()
  const ev = useAllLeadEvents()
  const sales = useMySales()
  // P1169: each sold lead carries its sale (AP, carrier, product) from my_sales.
  const data = useMemo(() => {
    const by = new Map((sales.data || []).map(s => [s.lead_id, s]))
    return (rows.data || []).map(r => {
      const l = toLead(r, ev.data?.[r.lead_id] || [], tz)
      const s = by.get(r.lead_id)
      return s ? { ...l, sale: { ap: s.ap == null ? null : Number(s.ap), carrier: s.carrier || null, product: s.product || null } } : l
    })
  }, [rows.data, ev.data, tz, sales.data])
  return { data, isLoading: rows.isLoading || ev.isLoading, error: rows.error || ev.error || null, refetch: rows.refetch }
}
export function useLeadReal(id) {
  const all = useLeadsReal()
  return { ...all, data: all.data.find(l => l.id === id) || null }
}

// ── Clients (the agent's own policies, RLS policies_select) ─────────────────────────────────────────────────────
const POLICY_COLS = 'id, agent_id, created_at, policy_number, client_first_name, client_last_name, client_phone, carrier_name, product_type, product_name, client_city, state, draft_day, monthly_premium, annual_premium, status, archived_at, sale_ap, sale_product, check_from, checked_through, fixing_reason, fixing_since, closed_at, fulfillment_assigned'
function useClientRows() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['p848', 'clients', profile?.id], enabled: !!profile?.id, ...LIVE,
    queryFn: async () => {
      // P891: agent_added_clients is the Added → Welcomed → Serviced status of clients the agent brought in; until
      // migration p891 is applied it is missing and reads as none.
      // P1106: my_notice_carriers (migration 289) = which policies' carrier emails come through; those skip the check.
      const [policies, status, tasks, added, notices] = await Promise.all([
        soft(supabase.from('policies').select(POLICY_COLS).eq('agent_id', profile.id).is('archived_at', null).order('created_at', { ascending: false })),
        soft(supabase.from('policy_servicing_status').select('policy_id, stage, next_step, next_date, open_requests, is_sample').eq('agent_id', profile.id)),
        soft(supabase.rpc('agent_servicing_items')),
        soft(supabase.rpc('agent_added_clients')),
        // Never blocks the list: any error reads as "nothing covered", so the check is asked as before.
        supabase.rpc('my_notice_carriers').then(r => (r.error ? null : r.data), () => null),
      ])
      return { policies, status, tasks, added, notices }
    },
  })
}
// P891: a client the agent added gets "Added by you" and its book status; the welcome call shows as its next step.
function withBook(c, b, tz) {
  if (!b) return c
  const book = ['added', 'welcomed', 'serviced', 'problem'].includes(b.book_status) ? b.book_status : 'added'
  const due = b.welcome_due_at ? whenLabel(wallOf(b.welcome_due_at, tz)) : null
  return { ...c, added: true, book, next_step: book === 'added' ? `Welcome call ${due || 'soon'}` : book === 'problem' ? (b.problem || 'The welcome call found a problem') : c.next_step,
    note: book === 'problem' ? (b.problem || 'The welcome call found a problem') : c.note, face_amount: b.face_amount, draft_day: b.draft_day ?? c.draft_day, effective: b.effective_date }
}

export function useClientsReal() {
  const tz = useTz()
  const q = useClientRows()
  const data = useMemo(() => {
    const { policies = [], status = [], tasks = [], added = [], notices = null } = q.data || {}
    const st = Object.fromEntries(status.filter(r => !r.is_sample).map(r => [r.policy_id, r]))
    const book = Object.fromEntries((added || []).map(r => [r.policy_id, r]))
    return withEmailCover(policies.map(p => withBook(toClient(p, st[p.id], tasks, tz), book[p.id], tz)), { covered: notices?.covered || [] })
  }, [q.data, tz])
  return { data, isLoading: q.isLoading, error: q.error || null, refetch: q.refetch }
}
export function useClientReal(id) {
  const all = useClientsReal()
  return { ...all, data: all.data.find(c => c.id === id) || null }
}
// P918: the Clients page shows clients with a draft date only; a sale not yet submitted is a to-do (agentView.js).
// P1274: every client, also one with no draft day yet (the card says "Draft day missing"): a sold client never vanishes.
export const useClientsBoardReal = () => useClientsReal()
export function useClientBoardReal(id) {
  const all = useClientsBoardReal()
  return { ...all, data: all.data.find(c => c.id === id) || null }
}
export function useServicingTasks() {
  const q = useClientRows()
  return q.data?.tasks || []
}

// ── Messages: one thread per client with the team (my_message_threads + policy_messages, RLS) ───────────────────
function useThreadRows() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['p848', 'threads', profile?.id], enabled: !!profile?.id, ...LIVE,
    queryFn: async () => {
      const threads = await soft(supabase.rpc('my_message_threads'))
      const ids = threads.map(t => t.policy_id)
      const msgs = ids.length ? await soft(supabase.from('policy_messages').select('id, policy_id, sender_id, sender_name, body, created_at').in('policy_id', ids).order('created_at', { ascending: true }).limit(2000)) : []
      return { threads, msgs }
    },
  })
}
export function useThreadsReal() {
  const { profile } = useAuth()
  const tz = useTz()
  const q = useThreadRows()
  const now = useWallNow()
  const data = useMemo(() => {
    const { threads = [], msgs = [] } = q.data || {}
    return threads.map(t => ({
      id: t.policy_id, client_id: t.policy_id, name: `${t.client_first_name || ''} ${t.client_last_name || ''}`.trim() || 'Client', unread: Number(t.unread_count) || 0,
      messages: msgs.filter(m => m.policy_id === t.policy_id).map(m => ({ id: m.id, from: m.sender_id === profile?.id ? 'me' : 'team', text: m.body, at: atLabel(wallOf(m.created_at, tz), now) })),
    }))
  }, [q.data, profile?.id, tz, now])
  return { data, isLoading: q.isLoading, error: q.error || null, refetch: q.refetch }
}

// ── Settings: profile, hours (my_agent_settings), notifications, caller ID, licence (interim) ──
const NOTE_ROWS = [
  ['lead', 'New lead', 'new_lead'], ['appt', 'Appointment reminders', 'appointment_1h'], ['msg', 'Messages from the team', null],
  ['client', 'Client needs you', 'needs_attention'], ['payment_missed', 'A client missed a payment (chargeback risk)', null],
  ['portal_action_needed', 'Something to do in a carrier portal', null], ['weekly', 'Your week, every Monday', null],
]
export const NOTE_TYPE = Object.fromEntries(NOTE_ROWS.map(([k, , t]) => [k, t]))
function useSettingsRows() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['p848', 'settings', profile?.id], enabled: !!profile?.id,
    queryFn: async () => {
      const [raw, states, licences] = await Promise.all([
        soft(supabase.rpc('my_agent_settings'), null),
        soft(supabase.from('agent_lead_settings').select('states').eq('agent_id', profile.id).maybeSingle(), null),
        soft(supabase.from('agent_licenses').select('state, license_number, expires_on').eq('profile_id', profile.id), []),
      ])
      return { raw, states, licences }
    },
  })
}
export function useSettingsReal() {
  const { profile } = useAuth()
  const q = useSettingsRows()
  const data = useMemo(() => {
    const { raw, states, licences = [] } = q.data || {}
    const n = normalizeSettings(raw)
    const week = weekToPortal(n.week)
    const server = Array.isArray(raw?.notifications) ? raw.notifications : []
    return {
      profile: { name: raw?.full_name ?? profile?.full_name ?? '', email: profile?.email || '', phone: raw?.phone ?? profile?.phone ?? '', plan: 'Your plan shows here once billing is set up',
        ...(Array.isArray(raw?.carriers) ? { carriers: raw.carriers } : {}) },
      hours: { start: week.Mon.start, end: week.Mon.end, days: Object.keys(week).filter(d => week[d].on) },
      week, zoneConfirmed: !!profile?.timezone_confirmed_at, calendarSync: { provider: null, status: 'not_connected' },
      licence: { states: (states?.states || licences.map(l => l.state)).filter(x => x !== 'NY'), licensed: null }, // the tick's log is a door: ticked again after a reload
      timeZone: n.timezone || profile?.timezone || DEFAULT_TZ,
      paymentIntake: { address: 'Starts when payment tracking goes live', recent: [], soon: true },
      notifications: NOTE_ROWS.map(([key, label, type]) => { const r = type && server.find(x => x.type === type); return { key, label, push: !!r?.push_on, email: !!r?.email_on, soon: !type } }),
      liveTransferPhone: n.phone,
    }
  }, [q.data, profile])
  return { data, isLoading: q.isLoading, error: q.error || null, refetch: q.refetch }
}

// ── Calendar: lead appointments + the team's client calls (review calls, packet checks) on the agent's clock ────
// P1118: the agent's own calendar calls (agent_calendar_calls: a check-in call with a client), from yesterday on.
function useCalendarCalls() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['p848', 'calendar-calls', profile?.id], enabled: !!profile?.id, ...LIVE,
    queryFn: () => soft(supabase.from('agent_calendar_calls').select('id, policy_id, at, label, old_id, who, tz').eq('agent_id', profile.id).is('cancelled_at', null)
      .gte('at', new Date(Date.now() - 86400000).toISOString()).order('at')),
  })
}
export function useAppointmentsReal() {
  const leads = useLeadsReal()
  const clients = useClientsReal()
  const tasks = useServicingTasks()
  const calls = useCalendarCalls()
  const tz = useTz()
  const data = useMemo(() => {
    const out = []
    ;(calls.data || []).forEach(k => {
      const c = clients.data.find(x => x.id === k.policy_id)
      out.push({ id: `ap-c-${k.id}`, ...clockParts(wallOf(k.at, tz)), who: c ? `${c.client_first_name} ${c.client_last_name}`.trim() : k.who || 'Client', label: k.label || 'Check-in call', kind: 'client', ref: k.policy_id, iso: k.at, tz: k.tz || (c ? zoneOf(c.state, c.city) : tz), ...(k.old_id ? { old: k.old_id } : {}) })
    })
    leads.data.forEach(l => {
      if (!l.apptAt || !['booked', 'showed'].includes(l.stage)) return
      const ev = l.apptAt
      out.push({ id: `ap-${l.id}`, ...clockParts(ev), who: `${l.first_name} ${l.last_name}`.trim(), label: 'Appointment', kind: 'lead', ref: l.id, iso: isoOfWall(ev, tz), tz: zoneOf(l.state, l.city) })
    })
    tasks.filter(t => t.due_at && !t.done_at && ['review_call', 'packet_check', 'check_in'].includes(t.kind)).forEach(t => {
      const c = clients.data.find(x => x.id === t.policy_id)
      const w = wallOf(t.due_at, tz)
      out.push({ id: `ap-t-${t.task_id}`, ...clockParts(w), who: c ? `${c.client_first_name} ${c.client_last_name}`.trim() : t.client_name || 'Client', label: t.kind === 'review_call' ? 'Review call' : t.kind === 'check_in' ? 'Check-in call' : 'Packet check', kind: 'client', ref: t.policy_id, iso: t.due_at, tz: c ? zoneOf(c.state, c.city) : null })
    })
    return out.sort((a, b) => (a.iso < b.iso ? -1 : 1))
  }, [leads.data, clients.data, tasks, tz, calls.data])
  return { data, isLoading: leads.isLoading || clients.isLoading, error: leads.error || clients.error || null }
}
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function clockParts(w) {
  const d = new Date(`${w.slice(0, 10)}T12:00:00Z`)
  const h = Number(w.slice(11, 13))
  return { day: DOW[d.getUTCDay()], date: d.getUTCDate(), mon: MON[d.getUTCMonth()], time: `${h % 12 || 12}:${w.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`, wall: w }
}
// A wall-clock string on tz back to an instant (good to the minute, DST-safe by one correction pass).
function isoOfWall(w, tz) {
  const guess = Date.parse(`${w}:00Z`)
  const off = Date.parse(`${wallOf(guess, tz)}:00Z`) - guess
  return new Date(guess - off).toISOString()
}

// ── Activity (agent_activity_feed, own rows: p_agent = me), the last 30 days ───────────────────────────────────
export function useActivityReal() {
  const { profile } = useAuth()
  const tz = useTz()
  const now = useWallNow()
  const q = useQuery({
    queryKey: ['p848', 'activity', profile?.id], enabled: !!profile?.id, ...LIVE,
    queryFn: () => soft(supabase.rpc('agent_activity_feed', { p_from: new Date(Date.now() - 30 * 86400000).toISOString(), p_to: new Date().toISOString(), p_agent: profile.id, p_limit: 300 })),
  })
  const data = useMemo(() => [...(q.data || [])].sort((a, b) => new Date(b.at) - new Date(a.at)).map(r => toActivity(r, atLabel(wallOf(r.at, tz), now))), [q.data, tz, now])
  return { data, isLoading: q.isLoading, error: q.error || null }
}

// P1114: a self-signup (not comped) pays per product: nothing on until they start something.
// P1153: so does an invited agent who isn't on an old weekly subscription (Nate's case: invited, nothing bought).
const isSelf = profile => billedAgent(profile) && !oldSubscriber(profile)

// ── Billing (interim, until P884's my_billing is on the database): spend per type, nightly charge (P909), card state ───
export function useBillingReal() {
  const { profile } = useAuth()
  const now = useWallNow()
  const q = useQuery({
    queryKey: ['p848', 'billing', profile?.id], enabled: !!profile?.id,
    queryFn: async () => {
      const [spend, balance, pause, products, plan, view] = await Promise.all([
        soft(supabase.from('agent_inbound_spend').select(['inbound_type', 'weekly_cents', 'paused'].join(',')).eq('agent_id', profile.id)),
        soft(supabase.from('agent_lead_balance').select('balance_cents').eq('agent_id', profile.id).maybeSingle(), null),
        // P890: Pause leads (p890_cleanup.sql). Missing until it's applied: never paused.
        soft(supabase.from('agent_lead_pause').select('active, paused_at, resume_on').eq('agent_id', profile.id).maybeSingle(), null),
        // P955: what they bought (268_products.sql) and the bill month (for "Ends on <next bill date>"). Either one not
        // on the database yet reads as nothing: the screens fall back to the old one-word products.
        loadProducts(supabase, profile.id).catch(() => null),
        planState(supabase).catch(() => null),
        // P1118: the real spend (one daily total, what starts tomorrow), how they take leads.
        loadBilling(supabase).catch(() => null),
      ])
      return { spend, balance, pause, products, plan, view }
    },
  })
  const clients = useClientsReal()
  const leads = useLeadsReal()
  const settings = useSettingsReal()
  const data = useMemo(() => {
    const { spend = [], balance } = q.data || {}
    const d0 = new Date(`${now.slice(0, 10)}T12:00:00Z`)
    const weekFrom = new Date(d0.getTime() - ((d0.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10)
    const monthFrom = `${now.slice(0, 7)}-01`
    const daily = t => Math.round(((spend.find(r => r.inbound_type === t && !r.paused)?.weekly_cents || 0) / 7) / 100)
    const pr = q.data?.products
    const month = q.data?.plan?.month
    const self = isSelf(profile)
    const b = {
      plan: 'paid', products: pr?.picked?.length ? productsWord(pr.picked) : self ? 'none' : 'leads',
      // P955: picked + a removal waiting (next from nextFrom), the setups paid, the bill month.
      ...(pr ? { picked: pr.picked, next: pr.next, nextFrom: pr.nextFrom, setupPaid: pr.setupPaid, leadsSetupPaid: pr.leadsSetupPaid, signedUp: pr.signedUp } : {}),
      // P1114: a self-signup's picks are exactly what's on (empty = nothing yet; pickedOf reads b.self).
      ...(self ? { self: true, picked: pr?.picked || [], signedUp: !!pr?.signedUp } : {}),
      ...(month?.next ? { planMonth: { today: now.slice(0, 10), start: month.start, next: month.next } } : {}),
      ...(q.data?.plan?.tier ? { tier: q.data.plan.tier } : {}),
      // P889: one daily spend (the old per-type rows add up until p889's lead_product_set is live).
      spend: { daily: daily('booked_appointment') + daily('live_call') }, pending: null, booked: 0, usual: 0,
      // P924: one set of hours: the agent's working hours are their live-call hours too (258 keeps the server in step).
      take: { mode: 'both', hours: settings.data?.week || DEFAULT_LIVE_HOURS, tz: settings.data?.timeZone || profile?.timezone || DEFAULT_TZ },
      // P909: lead spend is charged nightly; until the P909 reads are live, the balance stands in as credit.
      nightly: { at: 'Tonight, 8 PM', forDay: 'tomorrow', nights: [], credit: Math.max(0, (balance?.balance_cents || 0) / 100) },
      // P1114: the real card (card_check's "Visa ending 4242"). A self-signup without one has no card; an invited
      // agent's card lives on their old Stripe subscription, so it reads as on file as before.
      card: pr?.card || (self ? { label: null, onFile: false } : { label: null, onFile: true }),
      va: { on: false, hours: 0, rate: 0 }, bought: { week: boughtOf(leads.data, weekFrom), month: boughtOf(leads.data, monthFrom) }, saved: [], paused: pausedOf(q.data?.pause), cancel: null,
      payment: { card: null, failed: profile?.billing_status === 'past_due' || profile?.billing_status === 'unpaid' },
      // P1119: a declined nightly lead-spend charge (the banner on every page): the day it's for, the last paid day.
      spendFailed: spendFailedOf(q.data?.view, now.slice(0, 10)),
      ...billingFromServer(q.data, pr),
      next_charge: 'Tonight, 8 PM', nextBill: month?.next ? dayWord(month.next) : null, servicing: { status: 'active', next: null }, cancellations: null, history: [], real: true,
    }
    // P1179: Servicing turned on for a free account is one of its products, so Billing and every screen agree.
    if (servicingTurnedOn(profile)) {
      b.picked = withServicing(pickedOf(b), profile)
      b.products = productsWord(b.picked)
    }
    return { ...b, submitted: clients.data.length, nightNow: nightlyOf(b.nightly, b.spend, b.plan), expected: expected(b.spend, b.take.mode), servicing: { ...b.servicing, status: b.products === 'leads' || b.products === 'none' ? 'off' : 'active' } }
  }, [q.data, profile, now, clients.data.length, leads.data, settings.data])
  return { data, isLoading: q.isLoading, error: q.error || null }
}
// P1118: what the server says (my_billing, my_plan_state, the products row) over the interim fields above.
const tierLabel = k => TIERS.find(t => t.key === k)?.label || k
function billingFromServer(d, pr) {
  const out = {}
  const v = d?.view
  if (v?.spend && v.spend.daily != null) out.spend = { daily: Math.round(v.spend.daily / 100) }
  if (v?.spend?.next != null && v.spend.next_from && v.spend.next !== v.spend.daily) out.pending = { daily: Math.round(v.spend.next / 100), starts: `${Math.round(v.spend.next / 100) > Math.round((v.spend.daily || 0) / 100) ? 'Up' : 'Down'} to $${Math.round(v.spend.next / 100)} a day from ${dayWord(v.spend.next_from)}` }
  if (v?.lead_product?.mode) out.take = { mode: v.lead_product.mode, hours: v.lead_product.hours, tz: v.lead_product.tz }
  // P1135: the first day Fresh leads run (the day after the first payment lands); the go-live line shows until then.
  if (v?.leads_live_on) out.liveOn = v.leads_live_on
  // P1148: the real charges list (my_billing, last 30) for Billing's Charges and This month.
  if (Array.isArray(v?.charges)) out.charges = chargeRows(v.charges)
  const p = d?.plan
  if (p?.pending?.tier) out.planNext = { key: p.pending.tier, on: p.pending.from ? dayWord(p.pending.from) : 'the next bill' }
  if (p?.upgrade?.status === 'failed') out.upgradeFailed = { to: tierLabel(p.upgrade.to), amount: (p.upgrade.cents || 0) / 100 }
  const monthly = k => k === 'leads' || k === 'servicing'
  if (pr?.next && pr.picked?.some(monthly) && !pr.next.some(monthly)) out.cancel = { on: pr.nextFrom ? dayWord(pr.nextFrom) : 'the next bill date' }
  return out
}
function spendFailedOf(view, today) {
  const f = failedNightOf(view, today)
  return f ? { day: dayWord(f.forDay), lastPaid: f.lastPaid ? dayWord(f.lastPaid) : null } : null
}
function billingNeedsOf(b) {
  return b.payment.failed ? [{ key: 'failed', title: 'Payment failed', name: 'Update your card', what: 'Your leads are stopped until it goes through. Servicing keeps going for 3 days.', when: 'Now' }] : []
}

// ── Your to-dos (P910), Overview ─────────────────────────────────────────────────────────────────────────────────
export function useNeedsReal() {
  const leads = useLeadsReal()
  const clients = useClientsReal()
  const billing = useBillingReal()
  const now = useWallNow()
  const data = useMemo(() => ({
    // P1107: the servicing checks only with a plan that includes servicing.
    now: needsYouNow({ leads: leads.data, checks: canServe(billing.data?.picked) ? checkLists(clients.data, now.slice(0, 10)) : [], toSubmit: canServe(billing.data?.picked) ? unsubmittedSales(leads.data, clients.data) : [] }, now),
    fyi: forYourInfo({ leads: leads.data }),
    notices: billingNeedsOf(billing.data),
  }), [leads.data, clients.data, billing.data, now])
  return { data, isLoading: leads.isLoading || clients.isLoading, error: leads.error || clients.error || null }
}

const TASK_WORD = { packet_check: 'Packet check', review_call: 'Review call', check_in: 'Check-in call', lapse_save: 'Save call', chargeback_watch: 'Payment watch' }
const DONE_KEY = { packet_check: 'packet', review_call: 'review', cancellation: 'cancel', cancel_old: 'cancel', lapse_save: 'save' }
export function useOverviewReal() {
  const { profile } = useAuth()
  const tz = useTz()
  const now = useWallNow()
  const leads = useLeadsReal()
  const clients = useClientsReal()
  const appts = useAppointmentsReal()
  const settings = useSettingsReal()
  const tasks = useServicingTasks()
  const data = useMemo(() => {
    const by = st => clients.data.filter(c => c.stage === st).length
    const nameOf = id => { const c = clients.data.find(x => x.id === id); return c ? `${c.client_first_name} ${c.client_last_name}`.trim() : '' }
    const open = tasks.filter(t => !t.done_at && t.status !== 'done' && t.status !== 'cancelled')
    const soon = open.filter(t => t.due_at && minutesFrom(now, wallOf(t.due_at, tz)) < 7 * 1440).sort((a, b) => new Date(a.due_at) - new Date(b.due_at)).slice(0, 6)
    const d0 = new Date(`${now.slice(0, 10)}T12:00:00Z`)
    const back = (d0.getUTCDay() + 6) % 7 + 7 // last week's Monday
    const days = Array.from({ length: 7 }, (_, i) => { const x = new Date(d0.getTime() - (back - i) * 86400000); return { iso: x.toISOString().slice(0, 10), day: DOW[x.getUTCDay()], date: `${MON[x.getUTCMonth()]} ${x.getUTCDate()}` } })
    const doneByDay = days.map(d => {
      const row = { day: d.day, date: d.date, packet: 0, review: 0, cancel: 0, save: 0 }
      tasks.filter(t => t.done_at && wallOf(t.done_at, tz).slice(0, 10) === d.iso).forEach(t => { const k = DONE_KEY[t.kind]; if (k) row[k]++ })
      return row
    })
    // Booked per week, by the week each lead was booked; the range follows how long the agent has been with Ohvara.
    const age = profile?.created_at ? Math.max(0, minutesFrom(wallOf(profile.created_at, tz), now) / 1440) : 0
    const bookedAt = leads.data.map(l => l.events.find(e => e.kind === 'booked')?.at).filter(Boolean)
    const thisMon = new Date(d0.getTime() - ((d0.getUTCDay() + 6) % 7) * 86400000)
    const weekStart = i => new Date(thisMon.getTime() - i * 7 * 86400000)
    const inWeek = (w, i) => { const s = weekStart(i).toISOString().slice(0, 10); const e = weekStart(i - 1).toISOString().slice(0, 10); return w.slice(0, 10) >= s && w.slice(0, 10) < e }
    const thisWeek = bookedAt.filter(w => inWeek(w, 0)).length
    // P1029: the finished weeks (up to 12, oldest first) that overlap the time the agent has been here; the desktop chart's
    // 4 / 8 / 12 filter reads these. `points` is untouched (the phone keeps using it).
    const joinedAt = d0.getTime() - age * 86400000
    const past = Array.from({ length: 12 }, (_, k) => 12 - k).filter(i => weekStart(i - 1).getTime() > joinedAt)
      .map(i => { const s = weekStart(i); return [`${MON[s.getUTCMonth()]} ${s.getUTCDate()}`, bookedAt.filter(w => inWeek(w, i)).length] })
    // P1175: this week by day (Mon-Sun, the agent's clock): the desktop chart draws it under 2 finished weeks. Days ahead are 0.
    const dayIdx = (d0.getUTCDay() + 6) % 7
    const thisWeekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((dd, i) => {
      const iso = new Date(thisMon.getTime() + i * 86400000).toISOString().slice(0, 10)
      return [dd, i > dayIdx ? 0 : bookedAt.filter(w => w.slice(0, 10) === iso).length, i > dayIdx, iso]
    })
    let bookedChart
    if (age < 14) {
      const todayIdx = (d0.getUTCDay() + 6) % 7
      bookedChart = { mode: 'days', range: 'This week, day by day', empty: thisWeek === 0, prev: null, prevSoFar: null, share: weekShare(now), past, days: thisWeekDays, points: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((dd, i) => [dd, bookedAt.filter(w => w.slice(0, 10) === new Date(thisMon.getTime() + i * 86400000).toISOString().slice(0, 10)).length, i > todayIdx]) }
    } else {
      const n = Math.min(8, Math.max(2, Math.ceil(age / 7)))
      const points = Array.from({ length: n }, (_, k) => { const i = n - 1 - k; const s = weekStart(i); return [`${MON[s.getUTCMonth()]} ${s.getUTCDate()}`, bookedAt.filter(w => inWeek(w, i)).length] })
      // P991: last week by this same time (same weekday and clock), for "N by this time last week · M by the end".
      const ago = weekAgo(now)
      const prevSoFar = points.length > 1 ? bookedAt.filter(w => inWeek(w, 1) && w.slice(0, 16) <= ago).length : null
      bookedChart = { mode: 'weeks', range: age < 56 ? 'Since you joined' : 'Last 8 weeks', empty: false, prev: points.length > 1 ? points[points.length - 2][1] : null, prevSoFar, share: weekShare(now), past, days: thisWeekDays, points }
    }
    const nowMin = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16))
    const today = appts.data.filter(a => a.wall?.slice(0, 10) === now.slice(0, 10))
    const minOf = a => Number(a.wall.slice(11, 13)) * 60 + Number(a.wall.slice(14, 16))
    const inText = a => { const d = minOf(a) - nowMin; return d <= 0 ? 'now' : `in ${d >= 60 ? `${Math.floor(d / 60)} h ` : ''}${d % 60} min` }
    const next = today.find(a => minOf(a) > nowMin)
    const d = new Date(`${now.slice(0, 10)}T12:00:00Z`)
    const h = Number(now.slice(11, 13))
    return {
      name: (profile?.full_name || '').split(' ')[0] || 'there',
      book: { protected: by('protected'), settingUp: by('setting_up'), needsAttention: by('needs_attention'), requestsOpen: by('requests') },
      stepsOpen: open.length, attention: clients.data.filter(c => c.stage === 'needs_attention'),
      dueSoon: soon.map(t => { const w = wallOf(t.due_at, tz); const p = clockParts(w); return { id: t.task_id, label: TASK_WORD[t.kind] || 'Servicing step', clientName: nameOf(t.policy_id) || t.client_name || 'Client', clientId: t.policy_id, dueAt: whenLabel(w), day: p.day, date: p.date, done: false } }),
      doneByDay, bookedChart,
      upNext: appts.data.filter(a => a.wall >= now).slice(0, 3), leadsToday: leads.data.length,
      today: `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()]}, ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()]} ${d.getUTCDate()}`,
      clock: { time: `${h % 12 || 12}:${now.slice(14, 16)}`, ampm: h < 12 ? 'AM' : 'PM' },
      doneRange: `${days[0].date} to ${days[6].date}`,
      dutySince: settings.data.dutySince ? clockParts(wallOf(settings.data.dutySince, tz)).time : '',
      nextAppt: next ? { ...next, inText: inText(next) } : null,
      todayAppts: today.map(a => ({ ...a, inText: inText(a) })),
      newLeads: leads.data.filter(l => ['booked', 'ringing', 'missed'].includes(l.stage)).map(l => ({ id: l.id, name: `${l.first_name} ${l.last_name}`.trim(), kind: l.kind, stage: l.stage, appt: l.appt })),
    }
  }, [profile, tz, now, leads.data, clients.data, appts.data, settings.data, tasks])
  return { data, isLoading: leads.isLoading || clients.isLoading || settings.isLoading, error: leads.error || clients.error || null }
}

// Not on the database (doors): setup progress, talk requests, the feedback list. Empty in real mode.
const EMPTY = { data: [], isLoading: false, error: null }
const NONE = { data: null, isLoading: false, error: null }
// P1118: the agent's blocked days (agent_blocked_days), as the day names of this week's Mon-Fri (the Calendar's week).
export function useBlocksReal() {
  const { profile } = useAuth()
  const now = useWallNow()
  const q = useQuery({
    queryKey: ['p848', 'blocks', profile?.id], enabled: !!profile?.id, ...LIVE,
    queryFn: () => soft(supabase.from('agent_blocked_days').select('day').eq('agent_id', profile.id).gte('day', now.slice(0, 10))),
  })
  const data = useMemo(() => { const days = weekOf(now).days; return (q.data || []).map(r => days.find(d => d[3] === r.day)?.[0]).filter(Boolean) }, [q.data, now])
  const dates = useMemo(() => (q.data || []).map(r => r.day), [q.data]) // P1274: every blocked date from today on (Book a call)
  return { data, dates, isLoading: q.isLoading, error: q.error || null }
}
export const useTalksReal = () => EMPTY
export const useFeedbackReal = () => EMPTY
export const useSetupReal = () => NONE

// P941: the agent's own launch checks (my_launch_checks, migration 264), in the Setup ticket's shape. Not in the
// database yet: null, and the setup progress stays hidden.
export function useLaunchReal() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['p848', 'launch', profile?.id],
    enabled: !!profile?.id,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_launch_checks')
      if (error) { if (isNotReadyError(error)) return null; throw error }
      return data?.facts ? launchOf({ checks: data }) : null
    },
  })
}

// ── Actions: the writes that already have a backend, exactly as the old pages made them. Everything else says it
// starts soon and changes nothing (the door list in brain/ohvara/agent-backend-map.md). ─────────────────────────
export function useActionsReal() {
  const { profile, refreshProfile } = useAuth()
  const me = profile?.id
  const qc = useQueryClient()
  const note = useNote()
  const clients = useClientsReal().data
  const leads = useLeadsReal().data
  const billing = useBillingReal().data
  const tz = useTz()
  const nowWall = useWallNow()
  return useMemo(() => {
    // The screen shows its own confirmation first; ours lands just after, so "starts soon" or a failure is what stays.
    const later = (text, ok = false) => setTimeout(() => (ok ? note(text) : note.bad(text)), 60)
    const soon = what => () => later(`${what} starts soon. Nothing changed yet`)
    const again = () => qc.invalidateQueries({ queryKey: ['p848'] })
    // P1273: read the clients again and wait for them, so a page can't be tapped on what was there before. At most 8
    // seconds: without internet the read waits until it's back. Everything else that shows them follows by itself.
    const clientsAgain = async () => {
      qc.invalidateQueries({ queryKey: ['p848'], predicate: q => q.queryKey[1] !== 'clients' })
      await Promise.race([qc.invalidateQueries({ queryKey: ['p848', 'clients'] }), new Promise(r => setTimeout(r, 8000))])
    }
    // P1114: after a Start (paid or not), the profile and the portal's access are read again too, so what was paid
    // opens (Submit, Clients) without a reload.
    const afterPay = async () => {
      again()
      try { await refreshProfile?.() } catch { /* the next read catches up */ }
      qc.invalidateQueries({ queryKey: ['portal-access'] })
    }
    // P1114: a self-signup who never signed up starts their first product through the sign-up charge
    // (lead-spend signup → billing_signup_start, products [one]); everyone else adds it (lead-spend product_add).
    const fresh = () => isSelf(profile) && !qc.getQueryData(['p848', 'billing', me])?.products?.signedUp
    const asSignup = x => ({ tier: x.product === 'leads' ? x.tier : 'servicing', daily: x.product === 'leads' ? x.daily : null, products: [x.product] })
    const run = async (p, fail = 'Could not save. Nothing changed') => {
      try { const { error } = await p; if (error) throw error; again() } catch (e) { later(e?.message && !/fetch|network/i.test(e.message) ? `${fail}: ${e.message}` : fail) }
    }
    const rpc = (fn, args, fail) => run(supabase.rpc(fn, args), fail)
    const rpcOrSoon = async (fn, args, what) => {
      const { error } = await supabase.rpc(fn, args)
      if (error) return later(isMissing(error) ? `${what} starts soon. Nothing changed yet` : `Could not save. Nothing changed: ${error.message}`)
      again()
    }
    const saveSettings = (p, fail) => rpc('save_my_agent_settings', { p }, fail)
    const outcome = (id, stage, extra = {}) => {
      // P894: only the results the lead's status allows (agentView.js AGENT_RESULTS).
      const lead = leads.find(l => l.id === id)
      // P1126: a hot lead (Your own leads) takes the live-call results whatever its board status (extra.hot).
      if (lead && !extra.hot && !canMove(lead, stage)) return later(`That lead can’t be moved to ${RESULT_LABEL[stage] || stage} from where it is. Nothing changed`)
      if (stage === 'no_show') return rpc('lead_mark_no_show', { p_lead: id })
      const o = { sold: 'sold', follow_up: 'follow_up', not_interested: 'not_interested' }[stage]
      if (!o) return later('Only Sold, Follow up and Not interested save for now. The team moves the rest')
      // P1169: Sold saves its AP in the same call (lead_mark_sold: the same locks as set_inbound_outcome).
      if (o === 'sold' && extra.sale?.ap) return rpc('lead_mark_sold', { p_lead: id, p_ap: extra.sale.ap, p_carrier: extra.sale.carrier || null, p_product: extra.sale.product || null, p_note: extra.note || null }, 'Not marked sold')
      const followUpAt = extra.followAt ? isoOfWall(extra.followAt, tz) : extra.followUpAt
      // P1011 (Dec 19): the database needs a reason for Not interested; the one-tap button (P929) asks none, so it said
      // "Say why they are not interested" and nothing saved. One tap sends the plain reason.
      const reason = extra.reason || (o === 'not_interested' ? NI_ONE_TAP : undefined)
      return rpc('set_inbound_outcome', outcomeArgs(id, { outcome: o, note: extra.note, followUpAt, reason }), o === 'not_interested' ? 'Not marked not interested' : undefined)
    }
    const carrierId = async name => {
      if (!name) return null
      const { data } = await supabase.from('carriers').select('id, name').ilike('name', name).limit(1)
      return data?.[0]?.id || null
    }
    // P1118: an appointment id → its lead ('ap-<lead id>'; client calls and team tasks aren't leads).
    const leadOfAppt = id => (/^ap-(t|c)-/.test(String(id)) ? null : String(id).replace(/^ap-/, ''))
    const dateOfDay = day => weekOf(nowWall).days.find(d => d[0] === day)?.[3] || null
    // A call that gives back a result for the screen: the error's words (the database's own) when it fails.
    const ask = async (fn, args, fail) => {
      const { data, error } = await supabase.rpc(fn, args)
      if (error) { later(error.message && !/fetch|network/i.test(error.message) ? `${fail}: ${error.message}` : fail); return null }
      again(); return data ?? true
    }
    // P1118 Billing: one daily spend + how they take leads (lead_product_set). The new spend starts tomorrow and is
    // charged tonight with the nightly charge (one day ahead); nothing is charged now.
    const take = () => billing?.take || { mode: 'both', hours: null, tz }
    const spendSave = async (daily, t = take()) => {
      try { await setLeadProduct(supabase, { daily, mode: t.mode === 'appts' ? 'appts' : 'both', hours: t.hours, tz: t.tz || tz }); again(); return true } catch (e) { later(e?.message ? `Lead spend not saved: ${e.message}` : 'Lead spend not saved'); return false }
    }
    const KIND = { 'Change address': 'address_change', 'Change beneficiary': 'beneficiary_change', 'Change billing date': 'draft_date_change', 'Reinstate policy': 'lapse_save' }
    return {
      moveLead: outcome,
      // P1169: change the AP of a sale later (true when it saved).
      setSale: async (id, s) => !!(await ask('lead_sale_set', { p_lead: id, p_ap: s.ap, p_carrier: s.carrier || null, p_product: s.product || null }, 'AP not saved')),
      setClientSale: async (id, s) => !!(await ask('policy_sale_set', { p_policy: id, p_ap: s.ap, p_product: s.product || null }, 'AP not saved')),
      markNoShow: id => outcome(id, 'no_show'),
      // A rebook comes from the lead's one-tap link or the team's booking, never the agent.
      rebookLead: () => {},
      undoNoShow: id => ask('lead_undo_no_show', { p_lead: id }, 'Not undone'),
      sendNoShowText: () => {},
      addLeadNote: (id, text) => rpc('add_inbound_note', { p_lead: id, p_note: text }),
      callBack: id => ask('lead_call_back', { p_lead: id }, 'Could not close the call task'),
      // P1118: the time frees, the lead gets an apology and a rebook link (texts start when texting goes live), and our
      // VA calls if they don't pick a time.
      cantMakeIt: apptId => { const lead = leadOfAppt(apptId); return lead ? ask('agent_cant_make_it', { p_lead: lead }, 'Not moved') : later('That call is our team’s. Nothing changed') },
      blockDay: (day, moves = []) => {
        const date = dateOfDay(day)
        if (!date) return later('Pick a day this week. Nothing changed')
        return ask('agent_block_day', { p_day: date, p_move: moves.map(leadOfAppt).filter(Boolean) }, `${day} not blocked`)
      },
      unblockDay: day => { const date = dateOfDay(day); return date ? ask('agent_unblock_day', { p_day: date }, `${day} not opened`) : later('Pick a day this week. Nothing changed') },
      moveAppts: ids => { const ls = ids.map(leadOfAppt).filter(Boolean); return ls.length ? ask('agent_move_appointments', { p_leads: ls, p_why: 'hours' }, 'Not moved') : null },
      saveWeek: week => saveSettings({ working_hours: portalToRows(week) }, 'Could not save your hours'),
      // P1118: Google / Outlook linking needs its own sign-in app (not set up); the picker is hidden on real data.
      connectCalendar: () => {},
      // P848 licence states: the picked states go on agent_lead_settings.states (the agent's own row, as the old Leads
      // settings page saved it). The tick's log (time + states) needs a table: door.
      saveLicence: async v => {
        const states = (v?.states || []).filter(x => x !== 'NY')
        const { data: row } = await supabase.from('agent_lead_settings').select('agent_id').eq('agent_id', me).maybeSingle()
        const q = supabase.from('agent_lead_settings')
        await run(row ? q.update({ states, updated_at: new Date().toISOString() }).eq('agent_id', me) : q.insert({ agent_id: me, states }), 'Could not save your states')
      },
      // P1118: feedback goes to Ohvara on the agent's standing line with admin (direct_messages, peer admin): they
      // answer in Messages.
      sendFeedback: fb => run(supabase.from('direct_messages').insert({ agent_id: me, peer_id: null, sender_id: me,
        body: `Feedback on how the team handled ${fb.who} · ${fb.mood === 'good' ? 'Praise' : 'To fix'} · ${fb.about}: ${fb.text}` }), 'Feedback not sent'),
      setSpend: spend => spendSave(Number(spend?.daily ?? ((spend?.appts || 0) + (spend?.live || 0)))),
      // P921/P990 lead-spend plan_change: up = the difference charged now (paid / failed / due), down = from the next
      // bill, the plan they're on = Undo. Returns the sample's shape for the screen's words.
      changePlan: async (toKey, daily) => {
        try {
          const r = await planChange(supabase, { tier: toKey, daily })
          again()
          const from = TIERS.find(t => t.key === billing?.tier) || null
          const to = TIERS.find(t => t.key === toKey) || null
          const direction = r?.direction || (r?.charge_id ? 'up' : r?.from ? 'down' : 'same')
          return { ...r, direction, from, to, chargeCents: r?.charge_cents ?? r?.amount_cents ?? 0, nextBill: r?.next_bill || billing?.planMonth?.next || null,
            result: direction === 'up' ? (r?.result === 'paid' ? 'paid' : r?.result === 'failed' ? 'failed' : 'due') : null }
        } catch (e) { later(e?.message ? `Plan not changed: ${e.message}` : 'Plan not changed'); return null }
      },
      undoPlanChange: async () => { if (!billing?.tier) return later('Could not find your plan. Nothing changed'); try { await planChange(supabase, { tier: billing.tier }); again() } catch (e) { later(e?.message || 'Not undone') } },
      setTake: t => spendSave(billing?.spend?.daily || 0, { ...take(), ...t }),
      // P1114: the wallet top-up is gone (lead spend is charged nightly, one day ahead); no screen offers it.
      topUp: () => {},
      // Cancel's "Keep servicing only": Leads ends on the next bill date, Servicing goes on.
      setProducts: async products => { if (products !== 'servicing') return later('Change products in Your products. Nothing changed'); try { await productRemove(supabase, 'leads') } catch (e) { later(e?.message || 'Not switched') } finally { again() } },
      // P955: Billing → Your products. The server quotes and charges (lead-spend product_add); errors keep their code
      // (lead-spend: .code, the RPCs: .hint) for the screen's words. Every add, remove and keep reloads billing.
      quoteProduct: q => (fresh() ? signupQuote(supabase, asSignup(q)) : productQuote(supabase, q)),
      addProduct: async q => { try { return fresh() ? await signupPay(supabase, asSignup(q)) : await productAdd(supabase, q) } finally { await afterPay() } },
      // P1114: the card form saved a card (agent-billing set_default_card): record brand + last 4, then reload billing.
      cardSaved: async () => { try { await cardCheck(supabase) } catch { /* the label shows on the next check */ } finally { again() } },
      removeProduct: async p => { try { return await productRemove(supabase, p) } finally { again() } },
      keepProduct: async p => { try { return await productKeep(supabase, p) } finally { again() } },
      loadDetails: () => loadSignupDetails(supabase),
      saveDetails: d => saveSignupDetails(supabase, d),
      // P890: lead_pause_set / lead_pause_resume (p890_cleanup.sql). Until applied they say "starts soon".
      pause: p => rpcOrSoon('lead_pause_set', { p_resume_on: p?.untilIso || null }, 'Pausing here'),
      resume: () => rpcOrSoon('lead_pause_resume', {}, 'Resuming here'),
      // P1118: every monthly product ends on the next bill date (Reactivation stays, pay per list); admins are told why.
      cancelPlan: c => ask('billing_cancel_plan', { p_why: c?.why || null }, 'Not cancelled'),
      keepPlan: () => ask('billing_keep_plan', {}, 'Could not keep your plan'),
      // P1119: after the card is fixed, charge the declined lead-spend day now (lead-spend pay_now → lead_spend_retry).
      payNow: async () => {
        try {
          const r = await payNowCall(supabase)
          again()
          const res = (r?.charged?.results || []).map(x => x?.result?.status)
          later(res.includes('failed') ? 'Your card was declined again. Update your card, then press Pay now' : res.includes('paid') ? 'Paid. Your leads keep running' : 'Payment sent. It shows here once it goes through', !res.includes('failed'))
          return r
        } catch (e) { later(e?.message && !/fetch|network/i.test(e.message) ? `Not paid: ${e.message}` : 'Not paid. Try again in a minute') }
      },
      // Gap 1: change the card for a failed or late payment. P1160: in the portal (Payment method window), never Stripe's own page.
      fixCard: () => openMethods(),
      // The setup preview keeps its place on this device (Welcome's own keep()); the real setup is the launch checks.
      saveSetup: () => {},
      doneTask: () => {},
      clientAction: (id, action) => {
        if (action === 'confirm') { const c = clients.find(x => x.id === id); return rpc('agent_confirm_recovery_number', { p_policy: id, p_phone: c?.client_phone ? c.client_phone.replace(/\D/g, '').replace(/^(\d{10})$/, '+1$1') : null }) }
        // P1118: a note on the client (policies.notes, dated).
        if (typeof action === 'string' && action.startsWith('Note: ')) return rpc('agent_add_client_note', { p_policy: id, p_note: action.slice(6) }, 'Note not saved')
        return later('That change isn’t something you can make here. Nothing changed')
      },
      // P1273: a chat's id is the client's id, so the first message about a client needs no chat yet. True once it's saved.
      sendMessage: async (policyId, text) => {
        const { error } = await supabase.from('policy_messages').insert({ policy_id: policyId, sender_id: me, body: text })
        if (error) { note.bad(`Message not sent. ${whyNot(error)}`); return false }
        qc.invalidateQueries({ queryKey: ['p848', 'threads'] })
        return true
      },
      // P1273 (migration 246): Working, and a save call for our team. false = it didn't save and said why; 'already' = it was marked before.
      markLapsed: async id => {
        const { data, error } = await supabase.rpc('agent_mark_lapsed', { p_policy: id })
        if (error) { note.bad(`Not marked lapsed. ${whyNot(error)}`); clientsAgain(); return false }
        await clientsAgain()
        return data?.already ? 'already' : true
      },
      // P1273 (migration 246): the answers for ONE draft date. The page says what didn't save, then reads the clients again.
      answerChecks: async ({ yes = [], no = [], draft }) => {
        const { error } = await supabase.rpc('agent_books_check', { p_draft: draft, p_policies: [...yes, ...no], p_fell_off: no })
        return error ? { ok: false, why: whyNot(error) } : { ok: true }
      },
      clientsAgain,
      readThread: threadId => run(supabase.from('policy_message_reads').upsert({ policy_id: threadId, profile_id: me, last_read_at: new Date().toISOString() }, { onConflict: 'policy_id,profile_id' }), 'Could not mark it read'),
      submitSale: async form => {
        const [first, ...rest] = String(form.name || '').trim().split(/\s+/)
        const [carrier, old] = await Promise.all([carrierId(form.carrier), carrierId(form.replaces?.carrier)])
        // P1274: the server takes morning, afternoon or evening, and wants a call time when an old policy is replaced: the
        // booked one, else the next open time in the window they picked.
        const zone = form.booking?.tz || zoneOf(form.state, form.city) || tz
        const next = form.replaces && !form.booking?.iso ? nextTeamTime({ nowMs: Date.now(), tz: zone, window: form.bestTime, carrier: form.replaces.carrier }) : null
        const { data: policyId, error } = await supabase.rpc('agent_submit_deal', {
          p_first: first || '', p_last: rest.join(' '), p_phone: form.phone, p_city: form.city, p_state: form.state, p_timezone: zone,
          p_new_carrier: carrier, p_policy_number: form.policy?.number || null, p_replaced: !!form.replaces, p_old_carrier: old, p_at: form.booking?.iso || next?.iso || null, p_best_time: bestTimeOf({ window: form.bestTime, time: form.booking?.time }) || 'afternoon', p_sms_consent: false, p_effective_date: null,
        })
        if (error) return later(error.message && !/fetch|network/i.test(error.message) ? `Sale not submitted: ${error.message}` : 'Sale not submitted')
        // P1126: what servicing needs that agent_submit_deal doesn't keep (draft day, premium, email, notes, the old draft day).
        if (policyId) {
          const { error: e2 } = await supabase.rpc('agent_policy_details', {
            p_policy: policyId, p_draft_day: form.policy?.draftDay || null, p_premium: form.policy?.premium || null, p_policy_number: form.policy?.number || null,
            p_email: form.email || null, p_notes: form.notes || null, p_old_draft_day: form.replaces?.draftDay || null,
          })
          if (e2 && !isMissing(e2)) later(`Sale submitted, but some details didn’t save: ${e2.message}`)
        }
        // P1169: the AP from Submit goes on the sale: on the lead (marked Sold here, or already Sold), or on the client
        // itself when there's no lead.
        const sale = form.sale?.ap ? form.sale : null
        if (form.linked?.kind === 'lead') {
          const already = leads.find(l => l.id === form.linked.id)?.stage === 'sold'
          if (sale && already) await rpc('lead_sale_set', { p_lead: form.linked.id, p_ap: sale.ap, p_carrier: sale.carrier || form.carrier || null, p_product: sale.product || null }, 'AP not saved')
          else if (sale) await rpc('lead_mark_sold', { p_lead: form.linked.id, p_ap: sale.ap, p_carrier: sale.carrier || form.carrier || null, p_product: sale.product || null, p_note: null }, 'Not marked sold')
          else await rpc('set_inbound_outcome', outcomeArgs(form.linked.id, { outcome: 'sold' }))
        } else if (sale && policyId) await rpc('policy_sale_set', { p_policy: policyId, p_ap: sale.ap, p_product: sale.product || null }, 'AP not saved')
        else again()
        return true
      },
      // P891: rows = lib/bookImport checked rows (ok ones only); the server checks them again and skips duplicates.
      addClients: (rows, { ack } = {}) => rpc('agent_add_clients', { p_rows: rows, p_ack: !!ack }, 'Clients not added'),
      submitRequest: form => {
        const c = clients.find(x => `${x.client_first_name} ${x.client_last_name}`.trim() === String(form.name || '').trim())
        if (!c) return later('Pick the client again. Nothing was sent')
        return rpc('agent_submit_service_request', { p_policy: c.id, p_kind: KIND[form.kind] || 'other', p_note: form.kind, p_best_time: null }, 'Request not sent')
      },
      rotateIntake: () => rpc('rotate_my_payment_intake_address', {}, 'Could not make a new address'),
      // P1118 Settings › Password: the current password is checked on a throwaway client first (verifyPassword), then
      // changed. Returns the words for the screen; ok true only when it changed.
      changePassword: async (current, next) => {
        if (String(next || '').length < 8) return { ok: false, text: 'Your new password needs at least 8 characters' }
        const email = profile?.email
        if (!email || !(await verifyPassword(email, current).catch(() => false))) return { ok: false, text: 'That isn’t your current password' }
        const { error } = await supabase.auth.updateUser({ password: next })
        return error ? { ok: false, text: error.message || 'Password not changed. Try again' } : { ok: true, text: 'Password changed' }
      },
      sendPasswordReset: async () => {
        const email = String(profile?.email || '').trim().toLowerCase()
        const { error } = await supabase.functions.invoke('account-email', { body: { action: 'reset', email, redirect_to: webUrl('/reset-password') } })
        return error ? 'Couldn’t send that. Try again' : `A reset link is on its way to ${email}`
      },
      setNotification: (key, field, on) => {
        const type = NOTE_TYPE[key]
        if (!type) return later('That alert starts soon. Nothing changed yet')
        return saveSettings({ notifications: [{ type, [field === 'push' ? 'push' : 'email']: !!on }] }, 'Could not save the alert')
      },
      // P1118: a Follow-up lead's appointment (agent_book_lead) or a check-in call with a client (agent_calendar_calls).
      bookCall: w => (w?.kind === 'lead'
        ? ask('agent_book_lead', { p_lead: w.ref, p_at: w.iso }, 'Not booked')
        : ask('agent_book_client_call', { p_policy: w?.ref, p_at: w?.iso, p_label: w?.label || 'Check-in call' }, 'Not booked')),
      saveSettings: patch => {
        if (patch?.timeZone) return saveSettings({ timezone: patch.timeZone }, 'Could not save your time zone')
        // P1118: name, phone, carriers (save_my_profile). The sign-in email changes through Ohvara (it's the login).
        if (patch?.profile) {
          const p = patch.profile
          const body = { ...(p.name != null ? { full_name: p.name } : {}), ...(p.phone ? { phone: p.phone } : {}), ...(Array.isArray(p.carriers) ? { carriers: p.carriers } : {}) }
          return Object.keys(body).length ? run(supabase.rpc('save_my_profile', { p: body }).then(async r => { if (!r.error) { try { await refreshProfile?.() } catch { /* next read */ } } return r }), 'Profile not saved') : null
        }
        return later('That setting isn’t saved here. Nothing changed')
      },
      // P1118: a service or cancellation call with our team = a service request (agent_submit_service_request); the
      // team calls at the time asked for, or sets it.
      bookFulfillmentCall: w => {
        const c = clients.find(x => x.id === w?.ref) || clients.find(x => `${x.client_first_name} ${x.client_last_name}`.trim() === String(w?.who || '').trim())
        if (!c) return later('Pick the client from the list. Nothing was sent')
        // P1274: the server takes morning, afternoon or evening; the exact time or the words picked go in the note.
        const best = w.mode === 'none' ? null : bestTimeOf(w.mode === 'exact' ? { time: w.time } : { window: w.window })
        const note = w.kind === 'cancellation' ? `Cancel the old policy${w.oldCarrier ? ` with ${w.oldCarrier}` : ''}` : w.what || 'Service call'
        return ask('agent_submit_service_request', { p_policy: c.id, p_kind: w.kind === 'cancellation' ? 'carrier_call' : (KIND[w.what] || 'other'), p_note: w.asked ? `${note}. ${w.mode === 'exact' ? `Asked for ${w.asked}` : w.asked}` : note, p_best_time: best }, 'Call not sent')
      },
    }
  }, [me, qc, note, clients, leads, tz, profile, refreshProfile, billing, nowWall])
}

export const useSignupReal = () => ({ data: { covers: ['Booked appointments and live calls, at a daily spend you set', 'An AI caller that calls every new lead within seconds and books them on your calendar', 'Servicing that keeps your policies on the books', 'Your own portal and phone app'] }, isLoading: false, error: null })

// The page as a whole: loading until the agent's leads, clients and settings are in; an error if one fails.
export function useStatusReal() {
  const qc = useQueryClient()
  const a = useLeadsReal(); const b = useClientsReal(); const c = useSettingsReal()
  return { loading: a.isLoading || b.isLoading || c.isLoading, error: a.error || b.error || c.error || null, retry: () => qc.cancelQueries({ queryKey: ['p848'] }).then(() => qc.invalidateQueries({ queryKey: ['p848'] })) }
}

export const REAL = {
  useStatus: useStatusReal,
  source: 'real', useNow: useWallNow, useWeek: useWeekReal,
  useLeads: useLeadsReal, useLead: useLeadReal, useClients: useClientsBoardReal, useClient: useClientBoardReal, useAppointments: useAppointmentsReal,
  useThreads: useThreadsReal, useActivity: useActivityReal, useBilling: useBillingReal, useTalks: useTalksReal, useFeedback: useFeedbackReal,
  useBlocks: useBlocksReal, useSetup: useSetupReal, useLaunch: useLaunchReal, useSettings: useSettingsReal, useNeeds: useNeedsReal, useSignup: useSignupReal,
  useOverview: useOverviewReal, useActions: useActionsReal,
  deedstone: REAL_DEEDSTONE,
  reactivation: REAL_REACTIVATION,
  carrierEmails: REAL_CARRIER_EMAILS,
  dialer: REAL_DIALER,
  fresh: REAL_FRESH,
  servicing: REAL_SERVICING,
}
