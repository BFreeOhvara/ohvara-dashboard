import { useState, useEffect, Fragment } from 'react'
import { useLocation, useSearchParams, Link, Navigate } from 'react-router-dom'
import { Menu, ChevronRight, Home, Inbox } from 'lucide-react'
import { Sidebar, COLLAPSE_KEY, SIDEBAR_W, SIDEBAR_W_COLLAPSED } from './Sidebar'
import { GlobalSearch } from './GlobalSearch'
import { ActiveCallProvider } from '../../contexts/ActiveCallContext'
import { NotificationBell } from '../notifications/NotificationBell'
import { useAuth } from '../../hooks/useAuth'
import { usePortal } from '../../hooks/usePortalAccess'
import { useAgentBookings } from '../../hooks/useAgentBookings'
import { useWeeklyUsage } from '../../hooks/useBillingTiers'
import { useSubmitLive } from '../../hooks/useAppSettings'
import { usePolicyEvents } from '../../hooks/useAgentActivity'
import { useStandingThreads, dmId } from '../../hooks/useDirectMessages'
import { useInbounds, useInboundActivity } from '../../hooks/useInbounds'
import { tabOf, sameLocalDay } from '../../lib/agentBookings'
import { capState, formatReset, formatBillingDate, shownStatus, renewsAt } from '../../lib/billing'
import { navEntry, isInboundDetail, PAGE_TONE } from '../../lib/nav'
import { leadName } from '../../lib/inbounds'
import { BillingGate } from './BillingGate'
import { ErrorBoundary } from '../shared/ErrorBoundary'
import { PhoneShell } from './PhoneShell'
import { ConfirmEmailBanner } from './ConfirmEmailBanner'
import { useIsPhone } from '../../hooks/usePhoneLayout'
import { TransferAlert } from '../agent/TransferAlert'
import { personName } from '../../lib/personName'
// The transfer alert's styles (.pv-ta) live with the v2 pages.
import '../../pages/agent/v2/portalV2.css'

// Shell — Prompt 669 restyle to Restorix Portal's Layout.jsx, a 32/24 padded
// main capped at 1280px. Prompt 722 rethought the header: a 72px sticky bar
// (translucent surface + blur) with a per-page title and live line on the
// left, then the header search and the bell; the account chip is gone (the
// sidebar's account card is the one place for the account).
// Prompt 675 dropped Restorix's dot-network background for Ohvara's own
// static two-glow backdrop (.app-backdrop in index.css).
//
// Deliberately NOT ported: the export's "Viewing as Closer / Admin" switcher.
// That's a mockup affordance for demoing both roles in one file — real roles
// come from the signed-in profile.

// Export's TITLES map, keyed by route instead of by mockup page id.
const TITLES = {
  '/agent': ['Overview', 'Your day at a glance'],
  '/agent/live': ['Live Call', 'Duty status & incoming transfers'],
  '/agent/calls': ['My Calls', 'Schedule, activity, and graded calls'],
  '/agent/quoter': ['Quoter', 'InsuranceToolkits — multi-carrier instant quoting'],
  '/agent/underwriting': ['Underwriting', 'AI chat assistant for carrier placement based on client health'],
  '/agent/submit': ['Submit', 'Submit a deal for servicing or request a service'],
  '/agent/clients': ['Clients', 'Calls in progress on one side, your clients on the other'],
  '/agent/activity': ['Activity', 'What happened with your clients, newest first'],
  '/agent/calendar': ['Calendar', 'Every appointment, whoever booked it'],
  '/agent/leads': ['Leads', 'Everyone who came in for you, and what we’re doing with each one'],
  '/agent/billing': ['Billing', 'Products, card and charges'],
  '/agent/carriers': ['Carrier Portals', 'Every carrier login in one directory'],
  '/agent/stats': ['Performance', 'Production, persistency, and leaderboard — switch the view'],
  '/agent/hierarchy': ['Team', 'Your hierarchy, team chat, and DMs'],
  '/agent/commissions': ['Commissions', 'Compensation grid & balance — switch the view'],
  '/admin': ['Overview', 'The business at a glance'],
  '/admin/pipeline': ['Pipeline', "Everyone's clients and where each cancellation stands"],
  '/admin/fulfillment': ['Fulfillment', 'The whole desk, live'],
  '/admin/payouts': ['Payouts', 'Reps are paid per verified cancel, automatically every Monday'],
  '/admin/users': ['Users', 'Everyone with a login, what they’ve done, and their access'],
  '/fulfillment': ['Overview', 'Your day at a glance'],
  '/fulfillment/desk': ['My calls', 'Your day, call by call'],
  '/fulfillment/leads': ['Leads', 'People nobody has reached yet and callers who need policy help. Tap one to take it.'],
  '/fulfillment/pipeline': ['Pipeline', 'Every client on your book and where each cancellation stands'],
  '/fulfillment/pay': ['My pay', "Your cancels, what you've earned, and when it's paid"],
  '/messages': ['Messages', 'Fulfillment and Admin, in one place'],
  '/settings': ['Settings', 'Your account, security and preferences'],
}

// Prompt 767 — one bell for every role (the old admin bell, the shared
// agent/fulfillment bell and the agent toasts are gone).
function HeaderBell() {
  const { profile } = useAuth()
  if (!['admin', 'agent', 'fulfillment'].includes(profile?.role)) return null
  return <NotificationBell profileId={profile.id} />
}

// ── Page header (Prompt 722) ─────────────────────────────────────────────────
// Every page gets its own: an icon tile in the page's colour, "Group / Page",
// and a live line about that page (agent pages), built from data the page
// already loads through the same react-query hooks and keys — no new fetches.
// Other roles' pages get the TITLES subtitle as plain text. See
// media/p722-sidebar-header/mockup-headers.html in the vault.

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const firstName = s => (s || '').trim().split(/\s+/)[0] || ''

// One item of the live line: a tinted pill, a link when `to`.
function Pill({ tone, to, children }) {
  const cls = `ov-hpill ov-tone-${tone}`
  const inner = <><span className="ov-hpill-dot" aria-hidden="true" />{children}</>
  return to
    ? <Link to={to} className={cls}>{inner}<ChevronRight size={11} strokeWidth={2.6} aria-hidden="true" /></Link>
    : <span className={cls}>{inner}</span>
}
const Plain = ({ children }) => <span className="ov-hplain">{children}</span>

// Separates the items with 3px dots; drops empty ones.
function LiveLine({ items }) {
  const shown = items.filter(Boolean)
  if (!shown.length) return null
  return (
    <div className="ov-hline">
      {shown.map((item, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="ov-hsep" aria-hidden="true" />}
          {item}
        </Fragment>
      ))}
    </div>
  )
}

function OverviewLine({ profile }) {
  const { data: rows = [] } = useAgentBookings(profile.id)
  const now = new Date()
  const today = rows.filter(p => sameLocalDay(p.scheduled_call_at, now)).length
  const needs = rows.filter(p => tabOf(p) === 'needs').length
  return <LiveLine items={[
    <Plain>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</Plain>,
    today > 0 && <Pill tone="blue">{plural(today, 'call')} today</Pill>,
    needs > 0 && <Pill tone="amber" to="/agent/clients?stage=needs">{needs} {needs === 1 ? 'needs' : 'need'} attention</Pill>,
  ]} />
}

function BookLine({ profile }) {
  const { data: usage, isLoading } = useWeeklyUsage(profile.id)
  const { live } = useSubmitLive()
  if (isLoading) return null
  const cap = capState(usage)
  // Submit page on: the plain subtitle and the count. Off: today's booking line.
  if (live) {
    return <LiveLine items={[
      <Plain>Submit a deal for servicing or request a service</Plain>,
      cap?.cap != null && <Pill tone="teal">{cap.used} of {cap.cap} used</Pill>,
    ]} />
  }
  if (cap?.cap == null) return <LiveLine items={[<Plain>No weekly limit</Plain>]} />
  return <LiveLine items={[
    <Pill tone="teal">{cap.used} of {cap.cap} bookings used this week</Pill>,
    <Plain>Resets {formatReset(usage.week_end, profile.timezone)}</Plain>,
  ]} />
}

function PipelineLine({ profile }) {
  const { data: rows = [], isLoading } = useAgentBookings(profile.id)
  if (isLoading) return null
  const needs = rows.filter(p => tabOf(p) === 'needs').length
  const booked = rows.filter(p => tabOf(p) === 'booked').length
  const clients = rows.filter(p => tabOf(p) === 'cancelled').length
  return <LiveLine items={[
    <Plain>{rows.length - clients} in progress</Plain>,
    <Plain>{plural(clients, 'client')}</Plain>,
    needs > 0 && <Pill tone="amber" to="/agent/clients?stage=needs">{needs} {needs === 1 ? 'needs' : 'need'} attention</Pill>,
    booked > 0 && <Pill tone="blue">{booked} booked</Pill>,
  ]} />
}

function ActivityLine({ profile }) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const { data: policyEvents = [], isLoading } = usePolicyEvents(today, profile.id)
  const inbound = useInboundActivity(today)
  if (isLoading || inbound.isLoading) return null
  // The same events the Activity page counts: policy events plus the day's finished inbound steps.
  const events = [...policyEvents, ...inbound.items].sort((a, b) => new Date(b.at) - new Date(a.at))
  if (!events.length) return <LiveLine items={[<Plain>Nothing yet today</Plain>]} />
  const latest = new Date(events[0].at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return <LiveLine items={[
    <Pill tone="violet">{plural(events.length, 'event')} today</Pill>,
    <Plain>Latest {latest}</Plain>,
  ]} />
}

function MessagesLine() {
  const { data: threads, isLoading } = useStandingThreads()
  if (isLoading) return null
  const unread = (threads || []).filter(t => t.unread_count > 0)
    .sort((a, b) => new Date(b.last_at || 0) - new Date(a.last_at || 0))
  if (!unread.length) return <LiveLine items={[<Plain>All caught up</Plain>]} />
  const n = unread.reduce((sum, t) => sum + t.unread_count, 0)
  const who = t => (t.peer_id ? firstName(t.peer_name) || 'Fulfillment' : 'Admin')
  const to = `/messages?dm=${dmId(unread[0].agent_id, unread[0].peer_key)}`
  return <LiveLine items={[
    <Pill tone="blue" to={to}>{n} unread from {unread.length === 1 ? who(unread[0]) : `${unread.length} people`}</Pill>,
  ]} />
}

function BillingLine({ profile }) {
  const { data: usage, isLoading } = useWeeklyUsage(profile.id)
  if (isLoading) return null
  // A comped agent reads as active, renewing when its booking week ends (P725).
  const next = shownStatus(profile) === 'active' ? formatBillingDate(renewsAt(profile, usage), profile.timezone) : null
  return <LiveLine items={[
    <Pill tone="amber">{usage?.tier_name || 'No plan'}</Pill>,
    // Prompt 768 — a comped agent isn't charged.
    profile.billing_exempt ? <Plain>Not charged</Plain> : next && <Plain>Next charge {next}</Plain>,
  ]} />
}

function SettingsLine({ session, profile }) {
  const user = session?.user
  if (!user) return null
  const twoStep = (user.factors || []).some(f => f.factor_type === 'totp' && f.status === 'verified')
  return <LiveLine items={[
    <Plain>{personName(profile?.full_name)}</Plain>,
    <Pill tone="slate" to="/settings#security">Two-step {twoStep ? 'on' : 'off'}</Pill>,
  ]} />
}

const AGENT_LINES = {
  '/agent': OverviewLine,
  '/agent/submit': BookLine,
  '/agent/clients': PipelineLine,
  '/agent/activity': ActivityLine,
  '/messages': MessagesLine,
  '/agent/billing': BillingLine,
  '/settings': SettingsLine,
}

// One inbound: "Leads / <their name>", from the list the page already loads (same query key).
// Dev only: with ?sample=1 the name comes from the sample lead the page shows (src/lib/inboundsSample.js).
function InboundTitle() {
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const { data } = useInbounds()
  const id = pathname.split('/').pop()
  const sampleOn = import.meta.env.DEV && params.get('sample') === '1'
  const [sampleRow, setSampleName] = useState(null)
  useEffect(() => {
    if (!sampleOn) return undefined
    let live = true
    import('../../lib/inboundsSample').then(m => { if (live) setSampleName(m.sampleLead(m.buildSample(), id).lead) })
    return () => { live = false }
  }, [sampleOn, id])
  const l = sampleOn ? sampleRow : (data || []).find(x => x.lead_id === id)
  return <h1 className="ov-hname">{l ? leadName(l) : 'Lead'}</h1>
}

// What the header says over a gated page (usePortal's view), for a self-signup.
const GATE_TITLES = {
  servicing: { line: 'Servicing needed to submit sales' },
}

function PageTitle({ pathname }) {
  const { profile, session } = useAuth()
  const { view } = usePortal()
  const gate = GATE_TITLES[view]
  const detail = profile?.role === 'agent' && isInboundDetail(pathname)
  // One client's page sits under Clients: same title, tone and header line as the list.
  const key = pathname.startsWith('/agent/clients/') ? '/agent/clients' : pathname
  const entry = gate?.label ? gate : detail ? { group: 'Leads', label: 'Lead', icon: Inbox } : navEntry(profile?.role, key)
  const [title, sub] = TITLES[key] || ['', '']
  const name = entry?.label || title
  const Icon = entry?.icon || Home
  const tone = gate?.label ? 'blue' : PAGE_TONE[key] || 'blue'
  const Line = profile?.role === 'agent' && !gate ? AGENT_LINES[key] : null
  if (!name) return null
  if (gate) {
    return (
      <div className={`ov-htitle ov-tone-${tone}`}>
        <span className="ov-htile" aria-hidden="true"><Icon size={20} strokeWidth={2} /></span>
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="ov-hcrumb">
            {entry?.group && <><span className="ov-hgroup">{entry.group}</span><span className="ov-hgroup" aria-hidden="true">/</span></>}
            <h1 className="ov-hname">{name}</h1>
          </div>
          <div className="ov-hline"><Plain>{view === 'servicing' && key === '/agent/clients' ? 'Servicing needed' : gate.line}</Plain></div>
        </div>
      </div>
    )
  }
  return (
    <div className={`ov-htitle ov-tone-${tone}`}>
      <span className="ov-htile" aria-hidden="true"><Icon size={20} strokeWidth={2} /></span>
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="ov-hcrumb">
          {entry?.group && <><span className="ov-hgroup">{entry.group}</span><span className="ov-hgroup" aria-hidden="true">/</span></>}
          {detail ? <InboundTitle /> : <h1 className="ov-hname">{name}</h1>}
        </div>
        {Line ? <Line profile={profile} session={session} /> : sub && <div className="ov-hline"><Plain>{sub}</Plain></div>}
      </div>
    </div>
  )
}

export function DashboardLayout({ children }) {
  const { pathname } = useLocation()
  const isFullWidth = pathname.includes('/quoter')
  // Prompt 701: Messages fills the content area edge to edge (as Restorix's
  // does) instead of sitting in the padded, max-width page container.
  const isFullBleed = pathname === '/messages'
  // Prompt 726: My Pipeline (and, Prompt 749, Fulfillment's Pipeline) fills the height under the header on a tall
  // desktop screen (the .ov-fit rules in index.css) so only its list scrolls. Admin Users (P762) too.
  // A gated self-signup's page isn't the real one, so it scrolls like any other.
  const { view } = usePortal()
  const gated = !['open', 'paused'].includes(view)
  const isFit = !gated && (pathname === '/agent/clients' || pathname === '/fulfillment/pipeline' || pathname === '/admin/pipeline' || pathname === '/admin/users')
  // Prompt 763: the Admin Overview fits one screen from 700px tall (.ov-fitao in index.css); shorter, it scrolls.
  const isFitAo = pathname === '/admin'
  // The agent Overview fits one screen too, with its own rules (.ov-fitag in index.css; not .ov-fitao, whose
  // selectors are the Admin page's). From 1280px wide and 700px tall; shorter or narrower it scrolls as before.
  const isFitAg = !gated && pathname === '/agent'

  const [navOpen, setNavOpen] = useState(false)
  useEffect(() => { setNavOpen(false) }, [pathname])

  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1')
  useEffect(() => { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0') }, [collapsed])

  const { profile } = useAuth()
  const [title] = TITLES[pathname] || ['']

  // Prompt 772 — an agent on a phone gets the app-style shell instead.
  // Prompt 773 — a Fulfillment rep too. Prompt 774 — and Admin.
  const phone = useIsPhone()
  // P1153: the old layout is never drawn for an agent or a VA. Their shells own every page (ShellSwap); if this is
  // ever reached for one, they go to their shell's home instead of the old green-sidebar portal.
  if (profile?.role === 'agent') return <Navigate to="/agent" replace />
  if (profile?.role === 'fulfillment') return <Navigate to="/fulfillment" replace />
  if (phone && (profile?.role === 'agent' || profile?.role === 'fulfillment' || profile?.role === 'admin')) {
    return <ActiveCallProvider><PhoneShell>{children}</PhoneShell></ActiveCallProvider>
  }

  return (
    <ActiveCallProvider>
      <div className={isFit ? 'ov-fit' : isFitAo ? 'ov-fitao' : isFitAg ? 'ov-fitag' : undefined} style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-base)' }}>
        <Sidebar
          open={navOpen}
          onClose={() => setNavOpen(false)}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed(c => !c)}
        />

        {/* Sidebar is fixed, so the content column offsets by its width — but
            only at md+, where the sidebar isn't an off-canvas drawer. Width
            travels as a CSS var so the media query can own the margin. */}
        <div
          className="app-main flex-1 flex flex-col min-w-0 pt-[60px] md:pt-0"
          style={{ '--sb-w': `${collapsed ? SIDEBAR_W_COLLAPSED : SIDEBAR_W}px`, position: 'relative' }}
        >
          <div className={`app-backdrop${['/agent', '/agent/submit', '/agent/clients', '/agent/activity', '/agent/leads', '/agent/billing', '/agent/calendar', '/settings', '/fulfillment', '/fulfillment/desk', '/fulfillment/leads', '/fulfillment/pipeline', '/fulfillment/pay', '/fulfillment/getting-paid'].includes(pathname) || pathname.startsWith('/agent/inbounds') || pathname.startsWith('/agent/clients/') || pathname.startsWith('/admin') ? ' app-backdrop--v2' : ''}`} aria-hidden="true" />
          {/* Prompt 722 — one header for every size: a 60px fixed top bar on
              phones (menu, title, search, bell), the 72px sticky page header
              from md up. One instance, so the search hotkeys and the bell
              exist once. */}
          <header className="ov-header fixed left-0 right-0 top-0 md:sticky">
            <button type="button" className="ov-hbtn ov-phone-only" onClick={() => setNavOpen(true)} aria-label="Open menu">
              <Menu size={18} strokeWidth={1.9} />
            </button>
            <span className="ov-hphone-title md:hidden">{navEntry(profile?.role, pathname)?.label || title || 'Ohvara'}</span>
            <div className="hidden md:flex" style={{ flex: 1, minWidth: 0 }}>
              <PageTitle pathname={pathname} />
            </div>
            {(profile?.role === 'agent' || profile?.role === 'admin' || profile?.role === 'fulfillment') && <GlobalSearch />}
            <HeaderBell />
          </header>

          <main
            className={`scrollbar-thin ${isFullWidth ? 'h-screen overflow-hidden flex flex-col' : isFullBleed ? '' : 'px-4 md:px-6'}${isFit ? ' ov-fit-main' : isFitAo ? ' ov-fitao-main' : isFitAg ? ' ov-fitag-main' : ''}`}
            style={isFullWidth ? { position: 'relative', zIndex: 1 } : isFullBleed ? { flex: 1, width: '100%', position: 'relative', zIndex: 1 } : { flex: 1, paddingTop: 32, paddingBottom: 64, maxWidth: isFit && (!pathname.startsWith('/admin') || pathname === '/admin/pipeline') ? 1680 : 1280, width: '100%', margin: '0 auto', position: 'relative', zIndex: 1 }}
          >
            <div
              key={pathname}
              className={isFullWidth ? 'flex-1 overflow-hidden flex flex-col' : ''}
              style={isFullWidth ? undefined : { animation: 'fadeUp 160ms ease-out' }}
            >
              {/* Prompt 746 — a crashing page shows a message here; the sidebar and
                  header stay, and a new route clears it. */}
              <ConfirmEmailBanner />
              <ErrorBoundary resetKey={pathname}><BillingGate>{children}</BillingGate></ErrorBoundary>
            </div>
          </main>
        </div>
      </div>
      {/* Live-transfer alert for every agent (portal parity answer 2): silent unless Active. Mounted once
          here on desktop; on a phone PhoneShell mounts it (this branch doesn't render there). */}
      {profile?.role === 'agent' && <TransferAlert />}
    </ActiveCallProvider>
  )
}
