import { useMemo } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import './template.css'
import { NoteProvider, AccountProvider } from './kit'
import { ShellFrame, Pick } from './m/usePhone'
import Overview from './screens/Overview'
import Leads from './screens/Leads'
import Calendar from './screens/Calendar'
import Clients from './screens/Clients'
import Submit from './screens/Submit'
import Messages from './screens/Messages'
import Activity from './screens/Activity'
import Billing from './screens/Billing'
import Settings from './screens/Settings'
import More from './screens/More'
import TeamPage from './Team1159'
import PayPage from './Pay1243'
import { ToDialer } from './ToDialer'
import { SHELL_ROUTES } from './paths'
import { DataProvider } from './data'
import { REAL, realClock, useTz } from '../hooks/agentRealData'
import { setClock } from './leadLifecycle'
import { useDataMode } from '../hooks/useDataMode'
// P908: the phone screens load after the desktop ones so the desktop CSS order stays as it was.
import MOverview from './m/MOverview'
import MLeads from './m/MLeads'
import MClients from './m/MClients'
import MCalendar from './m/MCalendar'
import MMore from './m/MMore'
import { DeedstoneCallProvider } from './DeedstoneCall'
import { isNativeApp } from '../lib/native'
import { NativeBillingNote } from '../components/native/NativeBillingNote'
import { TransferAlert } from '../components/agent/TransferAlert'
import { CallSheets } from './CallSheet1241'
import { DealHost } from './SubmitDeal1282'
import { OldHost } from './OldHost1281'
import { IntroProvider } from '../components/agent/intro/IntroPlayer'
import { ArrivalGetApp } from '../components/shared/ArrivalGetApp'
import { ServicingGate } from './Products955'
import { OnlyLooks } from '../components/agent/OnlyLooks'

// P956: no payments inside the phone app (P775 rule). Billing there is one line: it's managed on the website.
function NativeBilling() {
  return <div className="tp-page fx-page"><NativeBillingNote /></div>
}

// The template's screens at the real agent URLs (SHELL_ROUTES), inside the app's own router. ShellSwap decides
// who gets here. P1017: real data for every real account; sample only for test accounts (and an admin who picks it); then
// every screen reads the agent's own rows (hooks/agentRealData.js). The tree is keyed on the mode, so a switch remounts it.
const SCREENS = {
  overview: Overview, leads: Leads, lead: Leads, calendar: Calendar, clients: Clients, client: Clients, submit: Submit,
  activity: Activity, billing: Billing, more: More, settings: Settings, messages: Messages, team: TeamPage, pay: PayPage,
}
// P908: below 768 px these pages are the phone build (src/template/m); the rest keep their screen inside the phone frame.
const PHONE = { overview: MOverview, leads: MLeads, lead: MLeads, calendar: MCalendar, clients: MClients, client: MClients, more: MMore }

// Submit a sale and Clients need Servicing (P1179: Products955 ServicingGate, the same rule Billing shows).
const NEEDS_SERVICING = new Set(['submit', 'clients', 'client'])

export default function AgentShell({ account }) {
  const { mode, canPreview, setView } = useDataMode()
  const tz = useTz()
  const real = mode === 'real'
  // The lifecycle rules read the agent's real clock in real mode, the sample clock otherwise (set before children render).
  useMemo(() => setClock(real ? realClock(tz) : null), [real, tz])
  const live = useMemo(() => ({ ...account, view: { mode, canPreview, setView } }), [account, mode, canPreview, setView])
  return (
    <AccountProvider value={live}>
      {/* P1288: only for an account that only looks */}
      <OnlyLooks real={real} />
      <DataProvider key={mode} impl={real ? REAL : null}>
        <NoteProvider>
          {/* P916: every Call in the agent portal goes through Kinward (one call sheet for the whole portal). */}
          {/* P1011 (Brayden, Dec 19): no full-screen "verify your cell" wall after sign-up. New agents land in the portal;
              the cell is asked for where it's needed: the Dialer's verify card (Start dialing / Call my phone) and Settings. */}
          <DeedstoneCallProvider>
          <Routes>
            {/* P1178: outside the frame, so the phone frame (which draws no route elements) redirects too */}
            <Route path={SHELL_ROUTES.dialer} element={<ToDialer leads={SHELL_ROUTES.leads} />} />
            {/* P1110: the onboarding video (opens by itself once per person; Help → Watch the intro) */}
            <Route element={<IntroProvider live={!!account?.live} userId={account?.live ? account.id : null}><ShellFrame /></IntroProvider>}>
              {Object.entries(SHELL_ROUTES).map(([key, path]) => {
                if (key === 'dialer') return null
                const Screen = key === 'billing' && isNativeApp() ? NativeBilling : SCREENS[key]
                // P924: Request a service is gone; its old address lands on Clients.
                if (key === 'requestService') return <Route key={key} path={path} element={<Navigate to={SHELL_ROUTES.clients} replace />} />
                // Screens read the id as :id (the /template routes); the real client URL calls it :clientId.
                const page = <Pick d={Screen} m={Screen === NativeBilling ? NativeBilling : PHONE[key]} />
                return <Route key={key} path={path.replace(':clientId', ':id')} element={NEEDS_SERVICING.has(key) ? <ServicingGate page={key === 'submit' ? 'submit' : 'clients'}>{page}</ServicingGate> : page} />
              })}
            </Route>
            <Route path="*" element={<Navigate to={SHELL_ROUTES.overview} replace />} />
          </Routes>
          {/* P1140: Get the phone app opens by itself once, right after a new account lands on a phone's web browser */}
          <ArrivalGetApp account={account} />
          {/* P1023: the live-transfer Yes / No (realtime, the push's link, or the lock-screen answer), desktop and phone. */}
          <TransferAlert />
          {/* P1241: the call sheet, open beside any page while they're on the phone */}
          <CallSheets />
          {/* P1282: Submit a deal, the one form every button opens */}
          <DealHost />
          <OldHost />
          </DeedstoneCallProvider>
        </NoteProvider>
      </DataProvider>
    </AccountProvider>
  )
}
