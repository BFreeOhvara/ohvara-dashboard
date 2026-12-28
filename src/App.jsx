import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from './hooks/useAuth'
import { scopedHash } from './lib/accountScope.js'
import { SecretsProvider } from './contexts/SecretsContext'
import { PortalPhoneProvider } from './contexts/PortalPhoneContext'
import { ProtectedRoute } from './components/layout/ProtectedRoute'
import { DashboardLayout } from './components/layout/DashboardLayout'
import { ShellSwap } from './components/layout/ShellSwap'
import { ErrorBoundary } from './components/shared/ErrorBoundary'
import { Loader } from './components/shared/Loader'
import { NativeBridge } from './components/native/NativeBridge'
// Side-effect import — attaches the beforeinstallprompt listener at app
// boot (Prompt 286) so it's never missed while the user is still on Login.
import './lib/installPrompt'

import Login from './pages/Login'
import Join from './pages/Join'
import Signup from './pages/Signup'
import ProtectLanding from './pages/public/ProtectLanding'
import ConfirmEmail from './pages/ConfirmEmail'
import ResetPassword from './pages/ResetPassword'
import RescheduleLink from './pages/RescheduleLink'
import BookLink from './pages/BookLink'
import SignLink from './pages/SignLink'
import Settings from './pages/Settings'
import Messages from './pages/Messages'

// The clickable template (sample info only). Lazy, and chosen below before any provider mounts.
const TemplateApp = lazy(() => import('./template/TemplateApp'))
// P1234 — a recruit's own page. Lazy: nobody else loads it.
const PathLink = lazy(() => import('./pages/PathLink'))
const RecruitPortal = lazy(() => import('./pages/RecruitPortal'))
import { GettingPaidRedirect } from './pages/fulfillment/MyPay'

const qc = new QueryClient({
  // refetchOnWindowFocus off: tabbing back must be silent — fresh data
  // arrives via explicit invalidations, not a focus-triggered refetch wave.
  // gcTime (P1236): a page's last answer stays an hour, so coming back shows it at once and refreshes it in place.
  // P1173: every query's cache entry sits under the signed-in user's id (lib/accountScope.js), so one account's data
  // can never render under another; useAuth clears the whole cache when the user changes or signs out.
  defaultOptions: { queries: { staleTime: 30000, gcTime: 60 * 60000, retry: 1, refetchOnWindowFocus: false, queryKeyHashFn: scopedHash } },
})

// The old Inbounds list URL lands on Leads, keeping ?tab=live.
function InboundsToLeads() {
  const { search } = useLocation()
  return <Navigate to={`/agent/leads${search}`} replace />
}

// Book a call is now Submit: /agent/book and /agent/book?change=<id> land on
// /agent/submit with the whole query string.
function BookToSubmit() {
  const { search } = useLocation()
  return <Navigate to={`/agent/submit${search}`} replace />
}

// P1153 — every address of the old agent and Fulfillment portals. The role's shell (ShellSwap) owns every page it
// draws, so this only answers what the shell doesn't own: signed out → sign in, another role → its home (ProtectedRoute),
// the role itself → its shell's home. It never draws an old page. No profile (it couldn't be read) → sign in, as at /.
const ROLE_HOME = { agent: '/agent', fulfillment: '/fulfillment', admin: '/admin', recruit: '/recruit' }
function OldPortalGone({ role }) {
  return <ProtectedRoute allowedRoles={[role]}><ToRoleHome role={role} /></ProtectedRoute>
}
function ToRoleHome({ role }) {
  const { profile } = useAuth()
  const { pathname } = useLocation()
  const home = ROLE_HOME[role]
  if (profile?.role !== role || pathname === home) return <Navigate to="/login" replace />
  return <Navigate to={home} replace />
}

// Old /mp ad links forward to /protect with the query string (utm tags) kept.
function MpToProtect() {
  const { search } = useLocation()
  return <Navigate to={{ pathname: '/protect', search }} replace />
}

function RoleRedirect() {
  const { profile, loading } = useAuth()
  const { key } = useLocation()
  // Prompt 323 investigation — this is the installed PWA's start_url ('/'),
  // so every cold launch hits this loading branch first. It used to render
  // nothing at all here (unlike ProtectedRoute's matching branch, which
  // shows a spinner) — a genuine blank screen for however long auth takes
  // to resolve, on the one route guaranteed to run on every app open.
  // P1020: the loading screen (shows only past 300 ms).
  if (loading) return <Loader />
  // P1278: Create account sends people here twice (when they're signed in, and when signing in is done). The second one could arrive while the first was
  // already on its way to the portal, and the page stayed here, blank. A new visit has a new key, so it sets off again.
  return <Navigate key={key} to={ROLE_HOME[profile?.role] || '/login'} replace />
}

export default function App() {
  // /template has no backend: it returns above the providers, so the page makes no Supabase requests.
  const path = window.location.pathname
  if (path === '/template' || path.startsWith('/template/')) {
    return <ErrorBoundary><Suspense fallback={<Loader />}><TemplateApp /></Suspense></ErrorBoundary>
  }
  return (
    // Prompt 746 — outermost boundary: even a crash in the layout or a
    // provider shows a message instead of a blank page.
    <ErrorBoundary>
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <SecretsProvider>
        <BrowserRouter>
          {/* Prompt 751 — the pop-up phone sits above the routes so a call stays up across pages. */}
          <PortalPhoneProvider>
          {/* Prompt 775 — phone app only: push, offline screen. */}
          <NativeBridge />
          {/* Prompt 828 — agents at the shell URLs get the template's screens; everyone else these routes. */}
          <ShellSwap>
          <Routes>
            <Route path="/login" element={<Login />} />
            {/* Prompt 781 — /join?t=<token>; texts use the short /j/<token>. */}
            <Route path="/join" element={<Join />} />
            <Route path="/join/:token" element={<Join />} />
            <Route path="/j/:token" element={<Join />} />
            {/* Public sign-up. Shows "isn't open yet" (no form) unless self-signup's status says open, and never in the phone app. */}
            <Route path="/signup" element={<Signup />} />
            {/* /protect is the one public mortgage-protection page (landing + qualifier; no
                login; posts to submit-mp-lead). /mp forwards to it, utm tags kept. */}
            <Route path="/mp" element={<MpToProtect />} />
            <Route path="/protect" element={<ProtectLanding />} />
            <Route path="/confirm-email" element={<ConfirmEmail />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            {/* Prompt 696 — client-facing reschedule link from the missed-call text; no login */}
            <Route path="/r/:token" element={<RescheduleLink />} />
            <Route path="/b/:token" element={<BookLink />} />
            {/* P886 — private e-sign / upload link (doc-sign function); /sign/sample plays it on sample data. */}
            <Route path="/sign/:token" element={<SignLink />} />
            {/* P1246 — a recruit's link from an email (what's after the # opens it once), their portal, and a leader looking at it. */}
            <Route path="/path" element={<Suspense fallback={<Loader />}><PathLink /></Suspense>} />
            <Route path="/recruit/:tab?/:at?" element={<Suspense fallback={<Loader />}><RecruitPortal /></Suspense>} />
            <Route path="/recruits/:id/:tab?/:at?" element={<ProtectedRoute allowedRoles={['agent', 'admin']}><Suspense fallback={<Loader />}><RecruitPortal leader /></Suspense></ProtectedRoute>} />
            <Route path="/" element={<RoleRedirect />} />

            {/* Settings — shared across every role (Prompt 226) */}
            <Route path="/settings" element={
              <ProtectedRoute allowedRoles={['agent', 'admin', 'fulfillment']}>
                <DashboardLayout><Settings /></DashboardLayout>
              </ProtectedRoute>
            } />

            {/* Prompt 679 — agent <-> Fulfillment messages, per-client threads */}
            <Route path="/messages" element={
              <ProtectedRoute allowedRoles={['agent', 'admin', 'fulfillment']}>
                <DashboardLayout><Messages /></DashboardLayout>
              </ProtectedRoute>
            } />

            {/* Prompt 674 — Profile lives in Settings again (first tab);
                old /profile links land there. */}
            <Route path="/profile" element={<Navigate to="/settings#profile" replace />} />

            {/* Prompt 661 — app stripped to agent Submissions + the
                cancellation team's Fulfillment Queue. Pre-pivot setter
                (rep), old closer, and client routes are gone; old bookmarks
                fall through to the catch-all redirect. */}
            {/* Prompt 665 — agent portal: Overview, Submit, My Clients,
                Team. Old Submissions / My Policies URLs redirect to
                their replacements so bookmarks keep working. */}
            {/* Inbounds is now Leads: the old list URL lands on /agent/leads (query kept, so ?tab=live survives). One inbound and Calendar keep their routes. Old v2 Plan links land on Billing. */}
            {/* P1153: the old agent pages are gone. An agent at any /agent address gets the agent shell (ShellSwap); an
                address the shell doesn't own lands on Overview. Nobody can land on the old agent portal again. */}
            <Route path="/agent/*" element={<OldPortalGone role="agent" />} />
            <Route path="/agent/inbounds" element={<InboundsToLeads />} />
            {/* P1178: the usage emails and pushes link /dialer (migrations 307/320); the Dialer is a tab in Leads */}
            <Route path="/dialer" element={<Navigate to="/agent/leads?tab=outreach&show=calls" replace />} />
            <Route path="/agent/plan" element={<Navigate to="/agent/billing" replace />} />
            {/* Book a call became Submit: the whole query string is kept (?change=<id>). */}
            <Route path="/agent/book" element={<BookToSubmit />} />
            {/* One client: policies, servicing, every text and call, the team thread. :clientId is
                a lead id or a booking id (the same id My Pipeline's ?client= takes). */}
            {/* Prompt 690 — Activity: chronological log (policy_events +
                Fulfillment messages). */}
            {/* Leads: the v2 Inbounds page (Booked appointments, Live calls), always on. */}
            {/* Prompt 691 — Billing, promoted out of Settings. */}
            {/* Prompt 772 — More, the phone layout's fifth tab (a desktop visit goes home). */}
            {/* Prompt 693 — Team removed; old links land on Overview. */}
            {/* P1120: /agent/team is the Team Leader's page now (agent shell, SHELL_ROUTES.team). */}
            {/* Prompt 678 — Training and Performance removed; old links land on Overview. */}
            <Route path="/agent/training" element={<Navigate to="/" replace />} />
            <Route path="/agent/performance" element={<Navigate to="/" replace />} />
            <Route path="/agent/submissions" element={<Navigate to="/agent/submit" replace />} />
            <Route path="/agent/policies" element={<Navigate to="/agent/clients" replace />} />
            {/* P919 — the old admin pages are gone. Every /admin address is the admin shell (ShellSwap, src/adminshell),
                on the web and in the phone app; old admin, agent and Fulfillment addresses an admin opens land on
                their new page (adminshell/paths.js adminOldTarget). Nothing here renders for an admin. */}
            {/* Prompt 758 — Carrier hours moved into Settings (admin section). */}
            <Route path="/admin/carriers" element={<Navigate to="/settings#carriers" replace />} />

            {/* Prompt 681 — Fulfillment gets an Overview landing page and a
                team-wide Pipeline; the claim desk moved to /fulfillment/desk.
                Prompt 748 — /fulfillment/desk is "My calls", one day at a time. */}
            {/* VA desk: the queue, claim, 4-item checklist and outcome. No admin twin, so admin sees the same page. */}
            {/* Prompt 683 — the rep's Getting Paid view, promoted out of Settings.
                Prompt 753 — renamed "My pay" at /fulfillment/pay (Payout settings
                is ?settings=1); the old path redirects, keeping its query. */}
            {/* P1153: the old Fulfillment pages are gone too: a VA always gets the Fulfillment shell (ShellSwap). */}
            <Route path="/fulfillment/*" element={<OldPortalGone role="fulfillment" />} />
            <Route path="/fulfillment/getting-paid" element={<GettingPaidRedirect />} />
            {/* Prompt 773 — More, the rep's phone layout's fifth tab (desktop → /fulfillment). */}

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </ShellSwap>
          </PortalPhoneProvider>
        </BrowserRouter>
        </SecretsProvider>
      </AuthProvider>
    </QueryClientProvider>
    </ErrorBoundary>
  )
}
