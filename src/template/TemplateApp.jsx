import { BAR, LOOK, seed } from './shape/look' // P1293: ?look=new|old. First, before a page asks the address who the sample person is
import { Fragment, Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './template.css'
import { NoteProvider, AccountProvider } from './kit'
import { IntroProvider } from '../components/agent/intro/IntroPlayer'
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
import { ToDialer } from './ToDialer'
import TeamPage from './Team1159'
import PayPage from './Pay1243'
import More from './screens/More'
import Signup from './screens/Signup'
import Welcome from './screens/Welcome'
import RecruitPreview from './RecruitPreview1246'
import { PreviewWho } from './RecruitLead1246'
import Deedstone from './client/Deedstone'
import { VaShellFrame } from './m/va/VaFrame'
import { fulRoutes } from './ful/routes'
import { ME } from './ful/data'
import { DeedstoneCallProvider } from './DeedstoneCall'
import { CallSheets } from './CallSheet1241'
import { DealHost } from './SubmitDeal1282'
import { OldHost } from './OldHost1281'
import LookBack from './LookBack1285'
import Carry from './shape/Carry'
import Strip from './shape/Strip'
import { withTheirs } from './shape/theirs'
import { payOn } from './paySample1243.js'
import { sceneName } from './athenaScenes1235.js'
// P908: the phone screens load last so the desktop CSS order stays as it was.
import MOverview from './m/MOverview'
import MLeads from './m/MLeads'
import MClients from './m/MClients'
import MCalendar from './m/MCalendar'
import MMore from './m/MMore'

// The sample VA signed in to the Fulfillment preview (nothing leaves the browser).
const VA = { live: false, name: ME.name, signOut: null, DeleteDialog: null }

// The clickable agent-side template (and, P845, the Fulfillment side under /template/fulfillment): sample info only, its own router, nothing leaves the browser.
// P1023: the bell hooks read through react-query; the preview has no backend, so this client never fetches.
const previewQueries = new QueryClient()

// P1293: the new shape of the whole portal, at /template?look=new only. Plain /template is today's, with nothing added.
const Shape = lazy(() => import('./shape/ShapeApp'))
seed(payOn, sceneName)
if (LOOK) withTheirs()

const Kept = LOOK ? Carry : Fragment // keeps ?look= on every link

export default function TemplateApp() {
  useEffect(() => {
    const tag = document.createElement('meta')
    tag.name = 'robots'
    tag.content = 'noindex'
    document.head.appendChild(tag)
    return () => tag.remove()
  }, [])

  return (
    <QueryClientProvider client={previewQueries}>
    <BrowserRouter basename="/template">
      <Kept>
      <NoteProvider>
        {LOOK ? BAR && <Strip /> : <LookBack />}
        {LOOK === 'new' ? <Suspense fallback={null}><Shape /></Suspense> : <DeedstoneCallProvider>
        <Routes>
          <Route path="signup" element={<Signup />} />
          <Route path="welcome" element={<Welcome />} />
          {/* P1246: the recruit portal, on made-up days */}
          <Route path="recruit/:who/:tab?/:at?" element={<RecruitPreview />} />
          <Route path="d/:page" element={<Deedstone />} />
          {/* P908: below 768 px the phone build (src/template/m) at the same addresses; desktop unchanged */}
          {/* P1178: the Dialer is a tab in Leads */}
          <Route path="dialer" element={<ToDialer leads="/leads" />} />
          {/* P1110: Watch the intro works in the preview too (never opens by itself here, nothing saved) */}
          <Route element={<PreviewWho><IntroProvider><ShellFrame /></IntroProvider></PreviewWho>}>
            <Route index element={<Pick d={Overview} m={MOverview} />} />
            <Route path="leads" element={<Pick d={Leads} m={MLeads} />} />
            <Route path="leads/:id" element={<Pick d={Leads} m={MLeads} />} />
            <Route path="calendar" element={<Pick d={Calendar} m={MCalendar} />} />
            <Route path="clients" element={<Pick d={Clients} m={MClients} />} />
            <Route path="clients/:id" element={<Pick d={Clients} m={MClients} />} />
            <Route path="submit" element={<Submit />} />
            <Route path="request-service" element={<Navigate to="/clients" replace />} />
            <Route path="messages" element={<Messages />} />
            <Route path="activity" element={<Activity />} />
            <Route path="billing" element={<Billing />} />
            {/* P1131: sample team billing for an agency owner (?agency=active|past_due|canceling|pending|ended). */}
            <Route path="team" element={<TeamPage />} />
            {/* P1243: ?pay=on | new | lead | real picks whose month it is */}
            <Route path="pay" element={<PayPage />} />
            <Route path="settings" element={<Settings />} />
            <Route path="more" element={<Pick d={More} m={MMore} />} />
          </Route>
          {/* P845: the Fulfillment (VA) side's preview at /template/fulfillment */}
          <Route element={<AccountProvider value={VA}><VaShellFrame /></AccountProvider>}>{fulRoutes({ preview: true })}</Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <CallSheets />
        <DealHost />
        <OldHost />
        </DeedstoneCallProvider>}
      </NoteProvider>
      </Kept>
    </BrowserRouter>
    </QueryClientProvider>
  )
}
