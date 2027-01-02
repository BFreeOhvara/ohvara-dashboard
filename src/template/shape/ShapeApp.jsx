import { Routes, Route, Navigate } from 'react-router-dom'
import { DataProvider } from '../data'
import { IntroProvider } from '../../components/agent/intro/IntroPlayer'
import { DeedstoneCallProvider } from '../DeedstoneCall'
import { CallSheets } from '../CallSheet1241'
import { DealHost } from '../SubmitDeal1282'
import { OldHost } from '../OldHost1281'
import { PreviewWho } from '../RecruitLead1246'
import Signup from '../screens/Signup'
import Welcome from '../screens/Welcome'
import RecruitHome from './RecruitHome'
import Deedstone from '../client/Deedstone'
import { IMPL } from './impl'
import { moveToSampleDay, setClock } from './clock'
import { NEWS46, RECRUITS46, WAY46 } from '../recruitSample1246.js'
import { sampleTracker } from '../trackerSample1223.js'
import { samePay } from './samePay'
import { keeps } from './keeps'
import { answers } from './answers'
import { noServicing } from './noServicing'
import { SERVICING } from './switches'
import { seed } from './look'
import { moved } from '../useHelp1255'
import { inNewPlaces } from './helpPlaces'
import { sampleDeals } from '../dealsSample1282'
import { SAMPLE_CLIENTS } from '../data'
import { CALL, CARRIERS } from './where'
import Frame from './Frame'
import Overview from './Overview'
import Leads from './Leads'
import Outreach from './Outreach'
import Clients from './Clients'
import Client from './Client'
import Calendar from './Calendar'
import Pay from './Pay'
import Team from './Team'
import Messages from './Messages'
import Activity from './Activity'
import CallLog from './CallLog'
import { Billing, Settings, Submit } from './Reused'
import '@fontsource/urbanist/400.css'
import './small.css'
import './shape.css'
import './leads.css'
import './outreach.css'
import './over.css'
import './clients.css'
import './reused.css'
import './team.css'
import './agency.css'
import './pay.css'
import './cal.css'
import './logs.css'
import './recruit.css'
import './skin.css'

moved.to = inNewPlaces // Help says where things are in this look

// The sample team is made on the real day, so it moves with the clock. What Eterna has about them is made when it's first asked for, after that.
moveToSampleDay([sampleTracker(), RECRUITS46, WAY46, NEWS46]) // in one go: they share pieces, and each moves once
WAY46.sells.leader = 'Marcus Taylor'   // the agent of this look is on Marcus's team
if (SERVICING) document.documentElement.dataset.servicing = 'on'   // reused.css and team.css hide its plan and its words without this
else noServicing()
setClock()
if (/[?&]products=none\b/.test(window.location.search)) SAMPLE_CLIENTS.length = 0   // somebody new: nothing sold yet, on Pay and for Athena too
seed(sampleDeals)
const HOUSE = /[?&](teammember|agency)=house\b/.test(window.location.search)   // our own team: the only one with the agency's things
samePay(HOUSE)
keeps(HOUSE)
answers(HOUSE)

// P1293 — the new shape of the whole portal, on the sample only (/template?look=new). Same addresses as today; the ones that joined another
// page go there. Nothing here is in the real portal: it's to click through first, then it gets built page by page.
export default function ShapeApp() {
  return (
    <DataProvider impl={IMPL}>
      <DeedstoneCallProvider>
        <Routes>
          <Route path="signup" element={<Signup />} />
          <Route path="welcome" element={<Welcome />} />
          <Route path="recruit/:who/:tab?/:at?" element={<RecruitHome />} />
          <Route path="d/:page" element={<Deedstone />} />
          <Route path="dialer" element={<Navigate to={CALL} replace />} />
          <Route element={<PreviewWho><IntroProvider><Frame /></IntroProvider></PreviewWho>}>
            <Route index element={<Overview />} />
            <Route path="leads/:id?" element={<Leads />} />
            <Route path="outreach" element={<Outreach />} />
            <Route path="clients" element={<Clients />} />
            <Route path="clients/:id" element={<Client />} />
            <Route path="calendar" element={<Calendar />} />
            <Route path="pay" element={<Pay />} />
            <Route path="team" element={<Team />} />
            <Route path="carriers" element={<Navigate to={CARRIERS} replace />} />
            <Route path="messages" element={<Messages />} />
            <Route path="activity" element={<Activity />} />
            <Route path="calls" element={<CallLog />} />
            <Route path="billing" element={<Billing />} />
            <Route path="settings" element={<Settings />} />
            <Route path="submit" element={<Submit />} />
            <Route path="request-service" element={<Navigate to="/clients" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <CallSheets />
        <DealHost />
        <OldHost />
      </DeedstoneCallProvider>
    </DataProvider>
  )
}
