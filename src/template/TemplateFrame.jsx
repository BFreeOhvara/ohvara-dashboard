import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom'
import { WarmAgent } from './WarmAgent'
import { useCallSheets } from './useCallSheet1241'
import { useDeals } from './useDeals1282'
import {
  Home, PhoneIncoming, PhoneOutgoing, CalendarDays, Users, History, CreditCard, Settings, Search, Bell, Plus, Sun, Moon, MessageSquare,
  PhoneCall, Radio, ChevronRight, LogOut, ShieldCheck, FileUp, TriangleAlert, Wallet, CalendarCheck, Clock3,
  Smartphone, CircleHelp, CircleDollarSign, StickyNote, Keyboard, Bug, PlayCircle, UserPlus, Upload, ShieldPlus, Flame, Timer,
} from 'lucide-react'
import { AnswersBefore, HelpAnswers } from './HelpAnswers1255'
import { useHelpOn } from './useHelp1255'
import { useIntro } from '../components/agent/intro/IntroPlayer'
import './help1002.css'
import { useTheme } from '../hooks/useTheme'
import { useIsTestAccount } from '../hooks/useIsTestAccount'
import {
  useSampleClients, useSampleLeads, useSampleThreads, useSampleBilling, useSampleAppointments, useSampleSettings, useSampleActions, useSampleBlocks, useSampleNeeds, useDataStatus, useDataSource,
} from './data'
import { DeskBell } from '../components/notifications/DeskBell'
import { useBell, useNotifPrefs } from '../hooks/useBell'
import { useBellAsks } from './useBellAsks1233'
import { useMyStep } from './useMyStep1245'
import { usePayOn } from './usePay1243'
import { useTrackerAsks } from './useTrackerAsks1233'
import { useTurns } from './useTurns1300'
import { useNavKeys, useProducts } from './useProducts'
import { liveCalls, agentStatusOf } from './agentView'
import { useClientStatusOf } from './checkSettings'
import { Drawer, Empty, Field, PillTabs, Seg, useAccount, useNote, initials } from './kit'
import { useTeamTab } from './useTeamPage'
import { AthenaButton, AthenaHost } from './Athena1224' // P1224
import Athena1235, { Owl35 } from './Athena1235'
import { InviteAgentDrawer } from './InviteAgent1166'
import { useCampaign } from './useCampaign1166'
import { hoursOf } from './campaignWeek1166.js'
import { roleLabel, canInvite } from './roleLabel1166'
import { useReactivation } from './data'
import { openHot, useShowsDialer, useShowsOutreach } from './leadsTabs1147'
import { UsersRound, BadgeDollarSign } from 'lucide-react'
import { ReportBug } from './ReportBug'
import { avatarHue } from './avatarHue'
import { useDataBody } from './useDataBody'
import { wig, still, CountUp, RollTitle, usePageSwap, usd, useExit, useKeep } from './motion'
import { armEntrance } from '../adminshell/entrance'
import { visibilityGate } from '../adminshell/entrance'
import { paths, tabOf, titleOfLayout, layoutOf, isTemplateAddress } from './paths'
import AgentFind from './AgentFind'
import { Select } from './Select'
import { CallTime } from './CallTime'
import { EMPTY_CALL_TIME, callTimeReady, callTimeText } from './callTimeModel'
import { BOOK_DAYS, isoOf } from './carriers'
import { agentDays } from './bookReal1274.js'
import { NoHours } from './NoHours'
import { liveHoursText } from '../lib/leadSplit'
import { CarrierSelect } from './CarrierSelect'
import { agentBooksCall } from './ful/data'
import { SlotPick } from './SlotPick'
import { useClientZone } from './useClientZone'
import { AGENT_TZ } from './data'
import { SpendFailedBanner } from './SpendFailed'
import { PayHost } from './PayWindow' // P1160: the in-portal payment window
import { AgencyDueBanner } from './Agency1131'
import { DialerUsageBanner } from './Dialer'
import { useLiveSwitch } from './liveSwitch'
import { LiveSwitchMenu } from './LiveToggle'
import { ReactivateDrawer } from './Reactivate'
import { AddClients } from './AddClients891'
import { agentSlots, clocksBetween, dayWords, noHours, timeLines } from '../lib/callSlots'
import { LiveClock } from './Clock'
import { OhvaraMark } from '../components/ui/OhvaraMark'
import { isSearchKey } from '../lib/searchKey'
import { needsResult } from './agentView'
import { loadAppConfig } from '../lib/appConfig'
import { isNativeApp } from '../lib/native'
import { isMobileDevice, isIOS, isInAppBrowser } from '../lib/platform'
import { createItems } from '../lib/products.js'
import { STORES, STORES_SOON, PHONE_TITLE, OTHER_PHONE, IN_APP_HELP, appQr } from '../lib/appStores'
import { dailyTotal, rangeWords, tierOf } from './spendPlan'
import './glass.css'
import './p911.css'
import { useMessagesToggle } from './msgToggle'
import './flow.css'
import './palette.css'
import './fit867.css'
import './p893.css'
import './shell914.css'
import './p969.css'
import MoreBelow from './MoreBelow'
import '@fontsource/urbanist/500.css'
import '@fontsource/urbanist/600.css'
import '@fontsource/urbanist/700.css'
import { usePresence } from '../hooks/usePresence'
import ViewToggle from './ViewToggle'

// The shell: glass pill tabs for the pages up top, a floating rail of actions on the left, the big rolling title
// with three headline numbers, and the page. On a phone the rail is a bottom bar. Sample info only.
const TABS = [
  { to: paths.home, key: 'overview', label: 'Overview', icon: Home },
  { to: paths.leads, key: 'leads', label: 'Leads', icon: PhoneIncoming },
  { to: paths.clients, key: 'clients', label: 'Clients', icon: Users },
  // P1159: Team Leaders of our team and agency owners only (useTeamTab). P1165: between Clients and Calendar.
  { to: paths.team, key: 'team', label: 'Team', icon: UsersRound },
  { to: paths.calendar, key: 'calendar', label: 'Calendar', icon: CalendarDays },
  { to: paths.pay, key: 'pay', label: 'Pay', icon: CircleDollarSign }, // P1243: only where their team has it
  { to: paths.activity, key: 'activity', label: 'Activity', icon: History },
  { to: paths.billing, key: 'billing', label: 'Billing', icon: CreditCard },
]

// P1023: the bell is notifications only (Brayden's list for agents); to-dos stay on Home.
// P1233: a Team Leader's bell also holds the Tracker's questions, answered right there.
function BellDrawer({ open, onClose }) {
  const asks = useBellAsks(onClose)
  return <DeskBell role="agent" asks={asks} open={open} onClose={onClose} emptyLine="New bookings, missed transfers and payment news show here." />
}

// Book a call. P847: three kinds. An appointment or check-in goes on the agent's own calendar (as before). A
// cancellation call or a service call is fulfillment's: while the agent has the client on the phone they can book an
// exact time (it lands on the on-shift VA's Schedule), give the best time to reach them, or leave it to the team.
// P854: every time is picked on the client's clock (SlotPick). An appointment can't overlap another one on the
// agent's calendar (lib/callSlots agentSlots: the agent's length + buffer, 30 minutes when there's no setting).
const DAYS = [['Mon', 2], ['Tue', 3], ['Wed', 4], ['Thu', 5], ['Fri', 6]]
const APPT_CLOCKS = clocksBetween(8 * 60, 20 * 60) // the client's 8 AM to 8 PM; the agent's hours filter it
const AGENT_HOURS = { open: 9 * 60, close: 18 * 60, days: [1, 2, 3, 4, 5] } // "Working hours 9:00 AM to 6:00 PM"
const CALL_KINDS = [{ key: 'appt', label: 'Appointment' }, { key: 'cancellation', label: 'Cancellation call' }, { key: 'service', label: 'Service call' }]
const SERVICE_WHAT = ['Change address', 'Update phone', 'Change beneficiary', 'Change billing date', 'Payment change', 'Policy question', 'Other']
export function BookCall({ open, onClose, to = '' }) { // to (P1298): the person whose page it's opened from
  const { data: clients } = useSampleClients()
  const { data: leads } = useSampleLeads()
  const { data: events } = useSampleAppointments()
  const { data: settings } = useSampleSettings()
  const { bookCall, bookFulfillmentCall } = useSampleActions()
  const real = useDataSource() === 'real'
  const { serve } = useProducts()
  const status = useDataStatus()
  const note = useNote()
  // P1107: only people a call makes sense for: clients, and leads on Follow up (a booked lead already has its time, a
  // no-show is Ohvara's to rebook, a lead our team is calling isn't the agent's yet, Sold / Not interested are final).
  const people = useMemo(() => [
    ...clients.map(c => ({ ref: c.id, kind: 'client', who: `${c.client_first_name} ${c.client_last_name}`, label: 'Check-in call', state: c.state, city: c.city, carrier: c.carrier_name })),
    ...leads.filter(l => agentStatusOf(l) === 'follow').map(l => ({ ref: l.id, kind: 'lead', who: `${l.first_name} ${l.last_name}`, label: 'Appointment', state: l.state, city: l.city })),
  ], [clients, leads])
  // Service and cancellation calls are Fulfillment's servicing work: only with a plan that includes servicing.
  const kinds = serve ? CALL_KINDS : CALL_KINDS.filter(k => k.key === 'appt')
  const [kind, setKind] = useState('appt')
  const [ref, setRef] = useState(to)
  const [date, setDate] = useState(3)
  const [time, setTime] = useState('')
  const [oldCarrier, setOldCarrier] = useState('Globe Life')
  const [what, setWhat] = useState(SERVICE_WHAT[0])
  const [ct, setCt] = useState(EMPTY_CALL_TIME)
  const forFul = kind !== 'appt'
  const list = forFul ? people.filter(p => p.kind === 'client' || p.ref === ref) : people
  // A name typed in (not on the list) has no city or state yet: the booker picks the zone.
  // P1247: a new agent has no clients and no Follow up leads, so `who` can be nobody: read it with who?. here.
  const who = list.find(p => p.ref === ref) || (forFul && ref ? { ref, kind: 'client', who: ref, state: '', city: '' } : list[0])
  const { dates: offDays } = useSampleBlocks()
  const myTz = settings.timeZone || AGENT_TZ
  const zone = useClientZone(who?.state, who?.city)
  const place = who?.city ? `${who.city}, ${who.state}` : who?.state || ''
  // P1274: a real account books on its own coming days and hours (bookReal1274.js); a sample keeps its sample week.
  const [nowMs, setNow] = useState(() => Date.now())
  useEffect(() => { if (!open || !real) return undefined; const tick = () => setNow(Date.now()), a = setTimeout(tick, 0), t = setInterval(tick, 30000); return () => { clearTimeout(a); clearInterval(t) } }, [open, real])
  const week = settings.week || null
  const own = useMemo(() => (real && open ? agentDays({ nowMs, clocks: APPT_CLOCKS, tz: zone.tz, agentTz: myTz, week, blocked: offDays || [],
    appts: events.filter(e => !(e.ref === who?.ref && /follow/i.test(e.label || ''))) }) : null), [real, open, nowMs, zone.tz, myTz, week, offDays, events, who?.ref])
  const days = own ? own.days : DAYS
  const day = own ? (own.days.some(d => d[1] === date) ? date : own.first) : date
  const slots = own ? own.slotsOf(day) : agentSlots({ date: isoOf(date), clocks: APPT_CLOCKS, clientTz: zone.tz, appts: events, hours: { tz: myTz, ...AGENT_HOURS } })
  const unset = real && !status.loading && !status.error && noHours(week)
  const pick = slots.find(s => s.clock === time && s.open)
  const keep = useKeep(open)
  if (!keep) return null
  const ready = !!who && (forFul ? callTimeReady(ct) && (kind !== 'cancellation' || oldCarrier.trim()) : !!pick)
  const save = async () => {
    if (!forFul) {
      const when = real ? dayWords(pick.iso, zone.tz) : DAYS.find(d => d[1] === date)[0]
      const clientText = timeLines(pick.iso, zone.tz, null, place).client
      // P1118: on real data the server books it (agent_book_lead / agent_book_client_call) and checks your hours; a
      // refusal shows its reason and the drawer stays open.
      const ok = await bookCall({ ...who, iso: pick.iso, tz: zone.tz, clientText })
      if (real && !ok) return
      note(`${who.label} with ${who.who} booked for ${when} at ${time}, ${real ? 'their' : 'the client\'s'} time`)
    } else if (real) {
      // P1118: real = a service request to our team (agent_submit_service_request) with the time asked for.
      const ok = await bookFulfillmentCall({ ref: who.ref, who: who.who, kind, what, oldCarrier, mode: ct.mode, time: ct.time, window: ct.window, asked: ct.mode === 'none' ? null : callTimeText(ct) })
      if (!ok) return
      const label = kind === 'cancellation' ? 'Cancellation call' : 'Service call'
      note(`${label} with ${who.who} sent to our team. ${ct.mode === 'exact' ? `Asked for ${callTimeText(ct)}` : ct.mode === 'window' ? `Best time: ${ct.window.toLowerCase()}` : 'They set the time'}`)
    } else {
      const va = agentBooksCall({ who: who.who, state: who.state, city: who.city, oldCarrier, kind, mode: ct.mode, day: ct.day, time: ct.time, iso: ct.iso, tz: ct.tz, vaId: ct.vaId, window: ct.window })
      const day = BOOK_DAYS.find(d => d[1] === ct.day)?.[0]
      bookFulfillmentCall({ who: who.who, kind, mode: ct.mode, day, date: ct.day, time: ct.time, window: ct.window, va: va?.name })
      const label = kind === 'cancellation' ? 'Cancellation call' : 'Service call'
      note(ct.mode === 'exact' ? `${label} with ${who.who} booked for ${callTimeText(ct)}. ${va.name} has it` : ct.mode === 'window' ? `${label} with ${who.who} sent. Best time: ${ct.window.toLowerCase()}` : `${label} with ${who.who} sent. The team sets the time`)
    }
    setCt(EMPTY_CALL_TIME)
    setTime('')
    onClose()
  }
  const sub = forFul ? 'Fulfillment makes this call. Times are the client’s time.' : 'It goes on your calendar. Times are the client’s time.'
  return (
    <Drawer open={open} center onClose={onClose} title="Book a call" sub={sub}
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!ready} onClick={save}><CalendarCheck size={16} />{forFul && ct.mode !== 'exact' ? 'Send to fulfillment' : 'Book it'}</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      <div className="tp-field"><span>What call</span>
        <Seg label="What call" role="radiogroup" className="fx-callkinds" value={kind} onChange={k => { setKind(k); setRef('') }} options={kinds} />
      </div>
      {!forFul && !who && !status.loading && !status.error && <Empty title="Nobody to book yet" sub="Your clients and the leads you're following up with show here." />}
      {(forFul || who) && <Field label="Who"><Select label="Who" value={who?.ref} onChange={setRef} search={forFul || undefined} allowCustom={forFul}
        placeholder={list.length ? undefined : 'Type their name'} options={list.map(p => ({ value: p.ref, label: p.who, sub: p.kind === 'lead' ? 'Lead' : 'Client' }))} /></Field>}
      {!forFul && who && (
        <SlotPick days={days} day={day} onDay={setDate} slots={slots} value={time} onPick={setTime} zone={zone} place={place} viewerTz={myTz}
          none={days.length ? 'No open times that day' : 'No open times in the next four weeks'} note={unset ? <NoHours onGo={onClose} /> : null}
          hint={real ? `${unset ? '' : `Inside your hours: ${liveHoursText(week)}. `}Greyed-out times are within 30 minutes of another call.` : 'Inside your hours, 9:00 AM to 6:00 PM. Greyed-out times are within 30 minutes of another appointment.'} />
      )}
      {kind === 'cancellation' && <Field label="Carrier they're leaving" hint="Its open hours set the times. Pick one or type it."><CarrierSelect label="Carrier they're leaving" value={oldCarrier} onChange={setOldCarrier} by="agent" /></Field>}
      {kind === 'service' && <Field label="What it's about"><Select label="What it's about" value={what} onChange={setWhat} options={SERVICE_WHAT} /></Field>}
      {forFul && <CallTime kind={kind} value={ct} onChange={setCt} state={who?.state || ''} city={who?.city || ''} oldCarrier={oldCarrier} viewerTz={myTz} />}
    </Drawer>
  )
}

// Everyone an agent can call or write about: clients and open leads.

// Add a note to a client: it shows on the client's page (real: agent_add_client_note adds a dated line to the policy's notes).
export function AddNote({ open, onClose }) {
  const { data: clients } = useSampleClients()
  const { clientAction } = useSampleActions()
  const note = useNote()
  const [ref, setRef] = useState('')
  const [text, setText] = useState('')
  const keep = useKeep(open)
  if (!keep) return null
  const c = clients.find(x => x.id === ref) || clients[0]
  const save = () => { clientAction(c.id, `Note: ${text.trim()}`); note(`Note added to ${c.client_first_name} ${c.client_last_name}`); setText(''); onClose() }
  return (
    <Drawer open={open} center onClose={onClose} title="Add a note to a client" sub="Only you and the team see it."
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!c || !text.trim()} onClick={save}><StickyNote size={16} />Save note</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      {/* P1247: no clients yet = nobody to write about (Save crashed on it). */}
      {!c ? <Empty title="No clients yet" sub="Once you have a client, you can add notes about them here." /> : <>
        <Field label="Client"><Select label="Client" value={c.id} onChange={setRef} options={clients.map(x => ({ value: x.id, label: `${x.client_first_name} ${x.client_last_name}` }))} /></Field>
        <Field label="Note"><textarea className="tp-input fx-ta" rows={4} placeholder="What should the team know?" value={text} onChange={e => setText(e.target.value)} /></Field>
      </>}
    </Drawer>
  )
}

// Get the phone app (P1177). A computer: an iPhone / Android switch, each with its own QR code; nothing opens a store
// website on the computer. P857: exported so the VA rail uses the same sheet.
// P1221: a phone's web browser gets "Get the Ohvara app": one big button for that phone's own store (iPhone: App Store,
// Android: the join-and-install page), no QR, a small "Not your phone?" switch, and inside a social app's own
// browser a way out (open in Safari / Chrome, or copy the link). ArrivalGetApp opens it by itself on every phone visit.
export function GetApp({ open, onClose }) {
  const [cfg, setCfg] = useState(null)
  const [os, setOs] = useState(STORES[0].key)
  const [qr, setQr] = useState({ link: null, url: null })
  const [swap, setSwap] = useState(false)
  const [copied, setCopied] = useState(false)
  const phone = !isNativeApp() && isMobileDevice()
  const ios = isIOS()
  const pick = phone ? (ios !== swap ? 'ios' : 'android') : os
  const link = cfg?.[pick]
  useEffect(() => {
    if (!open) return undefined
    let on = true
    loadAppConfig().then(c => { if (on) setCfg(c) })
    return () => { on = false }
  }, [open])
  useEffect(() => {
    if (!open || phone || !link) return undefined
    let on = true
    appQr(link).then(url => { if (on) setQr({ link, url }) }).catch(() => {})
    return () => { on = false }
  }, [open, phone, link])
  const keep = useKeep(open)
  if (!keep) return null
  const live = !cfg || !!(cfg.ios || cfg.android)
  const mine = STORES.find(x => x.key === pick)
  const code = link && qr.link === link ? qr.url : null
  const copy = () => { try { navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {}) } catch { /* no clipboard */ } }
  const close = () => { setSwap(false); setCopied(false); onClose() }
  const big = <><Smartphone size={18} aria-hidden="true" />Get it on {mine.key === 'ios' ? 'the ' : ''}{mine.label}</>
  return (
    <Drawer open={open} center onClose={close} title={phone ? PHONE_TITLE : 'Get the phone app'} sub={live ? 'Your portal on your phone, with alerts.' : STORES_SOON}>
      <div className="fx-app">
        {phone ? (<>
          {/* A real link, not window.open: the App Store hands off from the same tab, and in-app browsers allow it. */}
          {link
            ? <a className="tp-primary fx-accent fx-app-big" href={link} {...(mine.key === 'ios' ? {} : { target: '_blank', rel: 'noopener' })} data-testid="getapp-store">{big}</a>
            : <button type="button" className="tp-primary fx-accent fx-app-big" disabled>{big}</button>}
          {isInAppBrowser() && link && (
            <p className="tp-sub fx-app-iab">{IN_APP_HELP[ios ? 'ios' : 'android']} <button type="button" className="fx-app-link" onClick={copy}>{copied ? 'Link copied' : 'Copy the link'}</button></p>
          )}
          {cfg?.[pick === 'ios' ? 'android' : 'ios'] && <button type="button" className="fx-app-link fx-app-other" onClick={() => { setSwap(v => !v); setCopied(false) }}>{OTHER_PHONE[pick]}</button>}
        </>) : (<>
          <span className="fx-app-qr">{code ? <img src={code} alt={`QR code for ${link}`} width={176} height={176} /> : null}</span>
          <p className="tp-sub" aria-live="polite">{cfg && !link ? 'Coming soon' : mine.scan}</p>
          <Seg label="Your phone" value={os} onChange={setOs} options={STORES.map(x => ({ key: x.key, label: x.sub }))} />
        </>)}
      </div>
    </Drawer>
  )
}

// Help and support: where to ask, and the one shortcut worth knowing. P1107: agents reach Ohvara only through Messages ->
// Ohvara support (no "talk to someone" call request, no support email).
// P1255: the answers are an agent's, so only the agent side passes `answers` (the VA and admin sides open this too). ask = the one
// search picked.
export function Help({ open, onClose, onBug, answers = false, ask = null }) {
  const keep = useKeep(open)
  const intro = useIntro() // P1110: agent side only (the VA side has no intro video)
  if (!keep) return null
  return (
    <Drawer open={open} center onClose={onClose} title="Help and support" sub="Message Ohvara support about anything: a client, a lead or your account.">
      <ul className="tp-list">
        <li><Link to={paths.messages()} className="fx-mrow" onClick={onClose}><MessageSquare size={17} aria-hidden="true" /><span className="tp-grow"><b>Message Ohvara support</b><small>In Messages. We answer in minutes</small></span><ChevronRight size={15} aria-hidden="true" /></Link></li>
        {/* P876: Report a bug, the same pop-up in all three portals (ReportBug) */}
        <li><button type="button" className="fx-mrow" onClick={() => { onClose(); onBug() }}><Bug size={17} aria-hidden="true" /><span className="tp-grow"><b>Report a bug</b><small>Something broken or not working right</small></span><ChevronRight size={15} aria-hidden="true" /></button></li>
        {intro?.available && <li><button type="button" className="fx-mrow" onClick={() => { onClose(); intro.open() }}><PlayCircle size={17} aria-hidden="true" /><span className="tp-grow"><b>Watch the intro</b><small>How Ohvara works, in about a minute</small></span><ChevronRight size={15} aria-hidden="true" /></button></li>}
        <li className="fx-mrow"><Keyboard size={17} aria-hidden="true" /><span className="tp-grow"><b>Search anything</b><small>Press Ctrl K (Cmd K on a Mac)</small></span></li>
      </ul>
      {answers ? <HelpAnswers key={ask || ''} ask={ask} /> : <AnswersBefore />}
    </Drawer>
  )
}

// The + menu: quick ways to add people, beside the rail on a desktop. P1126 (Brayden): nothing the rail already has (no
// Book a call, it sits right under +): Add a lead (one by hand), Import leads (a list), Add a client (a policy they
// already have, with Servicing). Notes live on the client's page; a sale goes through Sold. lib/products.js createItems.
function CreateMenu({ open, onClose, at, pick, items }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  // P914: plays its way out like the avatar menu (fx-menu-out)
  const [shown, leaving] = useExit(open, 200)
  if (!shown) return null
  const row = (Icon, label, sub) => <><Icon size={17} aria-hidden="true" /><span className="tp-grow"><b>{label}</b><small>{sub}</small></span></>
  return (
    <div className={`tp fx-layer fx-menu-layer${leaving ? ' is-leaving' : ''}`} role="presentation">
      <button type="button" className="fx-scrim is-clear tp-bare" aria-label="Close menu" tabIndex={-1} onClick={onClose} />
      <section className="fx-menu fx-cmenu" role="menu" aria-label="Add" style={at || undefined}>
        <p className="fx-cmenu-h">Add</p>
        {/* P1282: a sale, from anywhere */}
        {items.includes('deal') && <button type="button" role="menuitem" className="fx-mrow" data-row="deal" onClick={() => pick('deal')}>{row(BadgeDollarSign, 'Submit a deal', 'A sale you closed')}</button>}
        {items.includes('lead') && <button type="button" role="menuitem" className="fx-mrow" onClick={() => pick('addlead')}>{row(UserPlus, 'Add a lead', 'One person, by hand. We text them for you')}</button>}
        {items.includes('import') && <button type="button" role="menuitem" className="fx-mrow" onClick={() => pick('import')}>{row(Upload, 'Import leads', 'A list from a file or a sheet')}</button>}
        {/* P1166: Team Leaders and agency owners only: the Team page's invite form, from here */}
        {items.includes('invite') && <button type="button" role="menuitem" className="fx-mrow" data-row="invite" onClick={() => pick('invite')}>{row(UsersRound, 'Invite an agent', 'Email or text an invite to join your team')}</button>}
        {items.includes('client') && <><i className="fx-mline" />
          <button type="button" role="menuitem" className="fx-mrow" onClick={() => pick('client')}>{row(ShieldPlus, 'Add a client', 'A policy you already have, for servicing')}</button></>}
      </section>
    </div>
  )
}

// The avatar menu: account pages, the Active switch, theme, sign out.
function AccountMenu({ open, onClose, theme, setTheme, onApp, onHelp }) {
  const account = useAccount()
  const note = useNote()
  const role = roleLabel(useTeamTab()), helpOn = useHelpOn()
  useEffect(() => {
    if (!open) return undefined
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  // P843: the menu plays its way out (fx-menu-out) instead of vanishing
  const [shown, leaving] = useExit(open, 200)
  if (!shown) return null
  // P1166 (Brayden, Dec 12): the same order in every role, top to bottom: name + role · Dark mode · Billing · Activity ·
  // Get the phone app · Help · Settings · Sign out (Help right above Settings, Settings right above Sign out). The old
  // plan line under the name ("Nothing yet ›" for a new agent) is gone: it only opened Billing, which is right below.
  const links = [[paths.billing, 'Billing', CreditCard], [paths.activity, 'Activity', History]]
  const previews = isTemplateAddress() ? [[paths.signup, 'Sign-up preview', ShieldCheck], [paths.welcome, 'Welcome preview', Home]] : []
  const go = ([to, label, Icon]) => <Link key={label} to={to()} className="fx-mrow" data-row={label} onClick={onClose}><Icon size={17} aria-hidden="true" /><b className="tp-grow">{label}</b><ChevronRight size={15} aria-hidden="true" /></Link>
  return (
    <div className={`tp fx-layer fx-menu-layer${leaving ? ' is-leaving' : ''}`} role="presentation">
      <button type="button" className="fx-scrim is-clear tp-bare" aria-label="Close menu" tabIndex={-1} onClick={onClose} />
      <section className="fx-menu" role="dialog" aria-label="Your account">
        <header className="fx-menu-h"><span className={`fx-av av-${avatarHue(account.name, account.id)}`}>{initials(account.name).toUpperCase()}</span><span className="tp-grow"><b>{account.name}</b><small data-role>{role}</small></span></header>
        <button type="button" className="fx-mrow" data-row="theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}<b className="tp-grow">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</b></button>
        <ViewToggle />
        <i className="fx-mline" />
        {links.map(go)}
        {!isNativeApp() && <button type="button" className="fx-mrow" data-row="app" onClick={() => { onClose(); onApp() }}><Smartphone size={17} aria-hidden="true" /><b className="tp-grow">Get the phone app</b><ChevronRight size={15} aria-hidden="true" /></button>}
        {previews.map(go)}
        {/* P1255: opens Help, not Messages (Help's first row is Message Ohvara support) */}
        {!helpOn ? go([paths.messages, 'Help', CircleHelp]) : <button type="button" className="fx-mrow" data-row="Help" onClick={() => { onClose(); onHelp() }}><CircleHelp size={17} aria-hidden="true" /><b className="tp-grow">Help</b><ChevronRight size={15} aria-hidden="true" /></button>}
        {go([paths.settings, 'Settings', Settings])}
        <i className="fx-mline" />
        <button type="button" className="fx-mrow is-danger" data-row="signout" onClick={() => (account.live ? account.signOut() : note('Sign out works once you sign in for real'))}><LogOut size={17} aria-hidden="true" /><b className="tp-grow">Sign out</b></button>
      </section>
    </div>
  )
}

// Three headline numbers beside the title: what an agent checks first on that page.
function useHeadStats(page) {
  const { rows: alertRows } = useNotifPrefs('agent')
  const { data: leads } = useSampleLeads()
  const { data: clients } = useSampleClients()
  const { data: billing } = useSampleBilling()
  const { data: threads } = useSampleThreads()
  const { data: events } = useSampleAppointments()
  const { data: settings } = useSampleSettings()
  const daily = dailyTotal(billing.spend)
  // P1148: Billing's head stats follow what the agent pays for (no lead spend or Fresh leads price without Fresh leads).
  const { has: hasProduct, serve } = useProducts()
  const freshOn = hasProduct('leads')
  // P1179: no book or client numbers in the page heads without Servicing.
  const bookStats = serve ? clients : []
  const wk = billing.expected.appts.booked
  const booked = S0 => S0(CalendarCheck, billing.booked, 'booked this week', { chip: [`about ${rangeWords(wk)}`, 'blue'] })
  // P898: on Leads, the booked calls (and live calls) whose time has passed and still need the agent's result.
  const waiting = leads.filter(l => needsResult(l)).length
  // P899: the agent's client statuses (Working / Needs attention / Protected).
  const statusOf = useClientStatusOf()
  const by = st => clients.filter(c => statusOf(c) === st).length
  const money = usd()
  const S = (icon, n, label, extra = {}) => ({ icon, n, label, ...extra })
  // P1166: Overview's chips follow what the agent pays for (never $0 lead spend without Fresh leads): Fresh leads as
  // before; Dialer + Text = hot leads waiting, booked this week, Dialer hours left; both = the most useful three.
  const cmp = useCampaign()
  const rx = useReactivation()
  const { leads: hotRows = [] } = rx.useHotLeads ? rx.useHotLeads() : { leads: [] }
  const hot = openHot(hotRows).length
  const hotS = S(Flame, hot, hot === 1 ? 'hot lead waiting' : 'hot leads waiting', { chip: hot ? ['Call them', 'warn'] : null })
  const hoursS = S(Timer, Number(cmp.now.left) || 0, 'Dialer hours left', { chip: [`of ${cmp.now.included}`, 'blue'], fmt: v => hoursOf(v * 60), plain: true })
  const overview = {
    fresh: [serve && S(Users, clients.length, 'clients in your book', { chip: [`${by('protected')} protected`, 'up'] }), booked(S), S(Wallet, daily, 'lead spend a day', { fmt: money })].filter(Boolean),
    dialer: [hotS, S(CalendarCheck, cmp.now.booked, 'booked this week'), hoursS],
    both: [hotS, booked(S), hoursS],
    none: bookStats.length ? [S(Users, clients.length, 'clients in your book')] : [],
    loading: [], // P1173
  }[cmp.mode]
  return {
    overview,
    leads: [S(TriangleAlert, waiting, waiting === 1 ? 'call waiting for a result' : 'calls waiting for a result', { chip: waiting ? ['Mark result', 'warn'] : null }), S(CalendarCheck, leads.filter(l => l.stage === 'booked').length, 'booked'), freshOn ? S(Wallet, daily, 'lead spend a day', { fmt: money }) : hotS],
    clients: !serve ? [] : [S(Users, clients.length - by('closed'), 'clients'), S(TriangleAlert, by('needs_attention'), 'to check', { chip: by('needs_attention') ? ['See who', 'warn'] : null }), S(ShieldCheck, by('protected'), 'protected', { chip: ['On time', 'up'] })],
    calendar: [S(CalendarDays, events.length, 'this week'), S(Clock3, events.filter(e => e.date === 2).length, 'today'), S(PhoneCall, events.filter(e => /call/i.test(e.label)).length, 'client calls')],
    activity: [], // P1231: the filter box has the day's count
    billing: freshOn ? [S(Wallet, daily, 'lead spend a day', { fmt: money }), S(ShieldCheck, tierOf(daily).monthly || 0, `${tierOf(daily).label} a month`, { fmt: money }), booked(S)] : bookStats.length ? [S(Users, clients.length, 'clients in your book')] : [],
    // P843: no weekly submit count or 'no weekly limit' (old plan language): what is in servicing now
    submit: !serve ? [] : [S(ShieldCheck, clients.length - by('closed'), 'clients in servicing'), S(FileUp, by('working'), 'working', { chip: by('working') ? ['Team on it', 'blue'] : null }), S(Users, by('protected'), 'protected', { chip: ['On time', 'up'] })],
    settings: [S(Bell, alertRows.filter(n => !n.muted).length, 'alerts switched on'), S(CalendarDays, settings.hours.days.length, 'working days'), serve && S(Users, clients.length, 'clients in your book')].filter(Boolean),
    messages: [S(MessageSquare, threads.reduce((n, t) => n + t.unread, 0), 'unread'), S(Users, threads.length, 'threads')],
  }[page] || []
}

const panelOf = search => { const q = new URLSearchParams(search); return q.get('bell') ? 'bell' : q.get('app') ? 'app' : q.get('s') === 'help' ? 'help' : null }

export default function TemplateFrame() {
  const { pathname } = useLocation()
  const outlet = useOutlet()
  const [theme, setTheme] = useTheme()
  const [panel, setPanel] = useState(null)
  const [helpAsk, setHelpAsk] = useState(null) // P1255: the answer search picked
  const account = useAccount()
  const active = tabOf(pathname)
  const loc = useLocation()
  const onDialer = useShowsDialer(loc)
  const onOutreach = useShowsOutreach(loc) // P1212: Outreach shows its own usage banner
  const page = usePageSwap(layoutOf(pathname), outlet)
  // The head and the page class follow the page on screen, so they change once the old page has left.
  const layout = page.key
  const title = titleOfLayout(layout)
  const { data: threads } = useSampleThreads()
  const { data: settings } = useSampleSettings()
  // P955: tabs for what they bought (lib/products.js navFor); Overview, Calendar, Activity and Billing always.
  const navKeys = useNavKeys()
  const teamTab = useTeamTab() // P1159: the Team tab
  const payOn = usePayOn()
  // P1107: the + offers only what this agent's plan includes; none, no +.
  const { serve, has } = useProducts()
  // P1166: Team Leaders and agency owners also get Invite an agent.
  const deals = useDeals()
  const creates = [...(deals.on ? ['deal'] : []), ...createItems({ serve }), ...(canInvite(teamTab) ? ['invite'] : [])]
  const stats = useHeadStats(layout)
  // P911/P914: the top-right Messages icon shows selected while Messages is open; a second click goes back to Overview
  // with the same page swap as a nav tab.
  const msg = useMessagesToggle(layoutOf(pathname) === 'messages', paths.home())
  const status = useDataStatus()
  const dataBody = useDataBody(status, page.el)
  const source = useDataSource()
  usePresence(source === 'real') // P1165: Available on the Team Leader's Team page
  const isTest = useIsTestAccount() // P929: no sample line on test accounts
  const unread = threads.reduce((n, t) => n + t.unread, 0)
  const msgLink = (
    <NavLink to={paths.messages()} className={`fx-ib tp-wig${msg.closing ? ' is-closing' : ''}`} aria-label={layoutOf(pathname) === 'messages' ? 'Close Messages' : 'Messages'} {...wig} onClick={e => { wig.onClick?.(e); msg.onClick(e) }}><MessageSquare size={18} />{unread > 0 && <span className="fx-badge">{unread}</span>}</NavLink>
  )
  const { data: needList } = useSampleNeeds()
  const { data: allLeads } = useSampleLeads()
  // P910: the Leads count = leads waiting on the agent (calls to mark, live calls pinned), in its grey circle.
  const needs = new Set([...needList.now.filter(n => n.kind === 'lead').map(n => n.ref), ...liveCalls(allLeads).map(l => l.id)]).size
  const asks = useTrackerAsks()
  const bell = useBell('agent', asks.on).unread + asks.needs.length + useMyStep().count + useTurns().mine.length
  // P1233: the daily alert opens the bell (?bell=1). P1285: ?s=help opens Help and ?app=1 Get the phone app, the same addresses as on a phone.
  const goTo = useNavigate()
  const linked = panelOf(loc.search), byLink = linked ? loc.key : null
  const [rung, setRung] = useState(null)
  if (byLink && rung !== byLink) { setRung(byLink); setPanel(linked) }
  useEffect(() => {
    if (!panelOf(loc.search)) return
    const q = new URLSearchParams(loc.search)
    q.delete('bell'); q.delete('app'); q.delete('s'); goTo(`${loc.pathname}?${q}`, { replace: true, state: loc.state })
  }, [loc, goTo])
  const close = useCallback(() => { setPanel(null); setHelpAsk(null) }, [])
  const open = which => e => { wig.onClick(e); setPanel(which) }
  // P893: the avatar toggles its menu (a second click closes it, with the menu's close animation)
  const toggleMenu = e => { wig.onClick(e); setPanel(p => (p === 'menu' ? null : 'menu')) }
  const menuOn = panel === 'menu'
  const flipTheme = e => { wig.onClick(e); setTheme(theme === 'dark' ? 'light' : 'dark') }
  // P1126: live transfers are an on/off switch (liveSwitch.js), not hours. The rail button opens it; it shows its state.
  const duty = useLiveSwitch().on
  const [liveAt, setLiveAt] = useState(null)
  const openLive = e => {
    wig.onClick(e)
    const r = e.currentTarget.getBoundingClientRect()
    setLiveAt(window.innerWidth >= 1000 ? { left: `${Math.round(r.right + 14)}px`, top: `${Math.round(Math.max(12, Math.min(r.top - 8, window.innerHeight - 360)))}px` } : null)
    setPanel(p => (p === 'live' ? null : 'live'))
  }
  // The + menu opens beside the rail button on a desktop (a bottom sheet on a phone).
  const [menuAt, setMenuAt] = useState(null)
  const openCreate = e => {
    wig.onClick(e)
    const r = e.currentTarget.getBoundingClientRect()
    setMenuAt(window.innerWidth >= 1000 ? { left: `${Math.round(r.right + 14)}px`, top: `${Math.round(Math.max(12, Math.min(r.top - 8, window.innerHeight - 340)))}px` } : null)
    setPanel('create')
  }

  // Entrance motion only once the page is really painting: the first animation frame adds .is-anim (a background
  // tab never runs one, so its content sits at its final look), and hiding the tab drops it again.
  const appRef = useRef(null)
  useLayoutEffect(() => {
    const el = appRef.current
    if (!el) return undefined
    let stop = () => {}
    // P859: it then gets SETTLE_MS to really run; if it has not (a throttled or frozen browser), the page shows at rest
    // (.is-settled, flow.css). Reduced motion shows at once. The body never waits on an animation.
    const raf = requestAnimationFrame(() => { el.classList.add('is-anim'); stop = armEntrance(el, { still: still(), rootClass: 'fx-settled' }) })
    const onVis = visibilityGate(el) // P917: back from another tab, the motion comes back
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelAnimationFrame(raf); stop(); document.removeEventListener('visibilitychange', onVis) }
  }, [layout])
  useEffect(() => () => document.documentElement.classList.remove('fx-settled'), [])

  // P1171: what search's action rows run here (the same drawers the rail and the + open). Search calls one once it has
  // closed itself. Anything not listed goes to its address (findIndex.js).
  const sheets = useCallSheets()
  const findActs = {
    import: () => setPanel('import'),
    addlead: () => setPanel('addlead'),
    ...(serve ? { client: () => setPanel('client') } : null),
    ...(canInvite(teamTab) ? { invite: () => setPanel('invite') } : null),
    book: () => setPanel('book'),
    ...(sheets.on ? { sheet: () => sheets.store.open({ came: 'new' }), quick: () => sheets.store.quickly(), sheets: () => sheets.store.list() } : null),
    ...(deals.on ? { deal: () => deals.store.open(), deals: () => deals.store.showList(true) } : null),
    live: () => { setLiveAt(null); setPanel('live') },
    theme: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    app: () => setPanel('app'),
    help: e => { setHelpAsk(e?.ask || null); setPanel('help') },
    bug: () => setPanel('bug'),
    bell: () => setPanel('bell'),
    ...(account.signOut ? { signout: () => account.signOut() } : null),
  }

  // Ctrl/⌘K opens search from anywhere.
  useEffect(() => {
    const onKey = e => { if (isSearchKey(e)) { e.preventDefault(); setPanel(p => (p === 'search' ? null : 'search')) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className={`tp tp-app fx is-${layout}`} ref={appRef}>
      <div className="tp-sky" aria-hidden="true"><i /><i /><i /></div>
      <WarmAgent ready={source === 'real' && !status.loading && !status.error} />

      <header className={`tp-phone-top fx-ptop${menuOn ? ' is-menu' : ''}`}>
        <Link to={paths.home()} className="fx-brand" aria-label="Ohvara home"><OhvaraMark height={28} back="var(--ov-mark-back)" front="var(--ov-mark-front)" className="fx-mark" /></Link>
        <span className="tp-grow" />
        <AthenaButton wig={wig} /><Owl35 className="fx-ib tp-wig at-btn" size={21} wig={wig} />
        {msgLink}
        <button type="button" className="fx-ib tp-wig is-bell" aria-label="Notifications" {...wig} onClick={open('bell')}><Bell size={18} />{bell > 0 && <span className="fx-badge">{bell}</span>}</button>
        <button type="button" className={`fx-me tp-wig av-${avatarHue(account.name)}`} aria-label="Menu" aria-haspopup="dialog" aria-expanded={menuOn} {...wig} onClick={toggleMenu}>{initials(account.name).toUpperCase()}</button>
      </header>

      {/* P841: the desktop logo sits in the page, not in the sticky header, so it scrolls away with the page */}
      <Link to={paths.home()} className="fx-brand fx-brand-page" aria-label="Ohvara home"><OhvaraMark height={30} back="var(--ov-mark-back)" front="var(--ov-mark-front)" className="fx-mark" /><b>ohvara</b></Link>
      <header className={`tp-top fx-top${menuOn ? ' is-menu' : ''}`}>
        <span className="fx-top-gap" aria-hidden="true" />
        <PillTabs as="nav" label="Pages" className={`tp-tabs fx-tabs${payOn ? ' has-pay' : ''}`} itemClass="tp-tab fx-tab" value={active} persistKey="tpl-tabs"
          items={TABS.filter(t => navKeys.has(t.key) || (t.key === 'team' && teamTab.visible) || (t.key === 'pay' && payOn)).map(t => ({ key: t.key, to: t.to(), label: t.label, extra: t.key === 'leads' && needs > 0 ? <span className="fx-tb is-circle" aria-label={`${needs} waiting on you`}>{needs}</span> : null }))} />
        <div className="fx-tr">
          <AthenaButton wig={wig} /><Owl35 className="fx-ib tp-wig at-btn" size={21} wig={wig} />
          {msgLink}
          <button type="button" className="fx-ib tp-wig is-bell" aria-label="Notifications" {...wig} onClick={open('bell')}><Bell size={18} />{bell > 0 && <span className="fx-badge">{bell}</span>}</button>
          <button type="button" className={`tp-me fx-me tp-wig av-${avatarHue(account.name)}`} aria-label={`Your account, ${account.name}`} aria-haspopup="dialog" aria-expanded={menuOn} {...wig} onClick={toggleMenu}>{initials(account.name).toUpperCase()}</button>
        </div>
      </header>

      <aside className="tp-rail fx-rail" aria-label="Actions">
        <button type="button" className="tp-ri fx-ri tp-wig" aria-label="Search (Ctrl K)" data-tip="Search  Ctrl K" {...wig} onClick={open('search')}><Search size={20} /></button>
        <i className="fx-hair" />
        {creates.length > 0 && <button type="button" className="fx-ri fx-rplus tp-wig" aria-label="Create" aria-haspopup="menu" aria-expanded={panel === 'create'} data-tip="Create" {...wig} onClick={openCreate}><Plus size={20} /></button>}
        <button type="button" className="tp-ri fx-ri tp-wig" aria-label="Book a call" data-tip="Book a call" {...wig} onClick={open('book')}><PhoneCall size={18} /></button>
        <i className="fx-hair" />
        <NavLink to={paths.messages()} className="fx-ri tp-wig" aria-label="Messages" data-tip="Messages" {...wig}><MessageSquare size={18} />{unread > 0 && <span className="fx-badge">{unread}</span>}</NavLink>
        <NavLink to={paths.calendar()} className="fx-ri tp-wig" aria-label="Calendar" data-tip="Calendar" {...wig}><CalendarDays size={18} /></NavLink>
        {/* P1130: the Dialer. P1178/P1212: opens Leads › Outreach on Calls; lit only while Calls shows (NavLink would light on every tab) */}
        <Link to={paths.dialer()} className={`fx-ri tp-wig${onDialer ? ' active' : ''}`} aria-current={onDialer ? 'page' : undefined} aria-label="Dialer" data-tip="Dialer" {...wig}><PhoneOutgoing size={18} /></Link>
        <i className="fx-hair" />
        {/* P1107/P1220: live transfers only exist with Fresh leads (liveTransfers1220.js) */}
        {has('leads') && <><button type="button" className={`fx-ri fx-duty tp-wig${duty ? ' on' : ''}`} aria-haspopup="dialog" aria-expanded={panel === 'live'} aria-label={duty ? 'Taking live transfers: on' : 'Taking live transfers: off'} data-tip={duty ? 'Live transfers: on' : 'Live transfers: off'} {...wig} onClick={openLive}><Radio size={18} /><i aria-hidden="true" /></button>
        <i className="fx-hair" /></>}
        <button type="button" className="fx-ri tp-wig" aria-label="Get the phone app" aria-expanded={panel === 'app'} data-tip="Get the phone app" {...wig} onClick={open('app')}><Smartphone size={18} /></button>
        <button type="button" className="fx-ri tp-wig" aria-label="Help and support" aria-expanded={panel === 'help'} data-tip="Help and support" {...wig} onClick={open('help')}><CircleHelp size={18} /></button>
        <i className="fx-hair" />
        <NavLink to={paths.settings()} className="fx-ri tp-wig" aria-label="Settings" data-tip="Settings" {...wig}><Settings size={18} /></NavLink>
        <button type="button" className="fx-ri tp-wig" aria-label="Switch theme" data-tip={theme === 'dark' ? 'Light mode' : 'Dark mode'} {...wig} onClick={flipTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
      </aside>


      <div className="tp-col fx-col">
        {/* P1119: a declined lead-spend charge shows on every page until it's paid */}
        <SpendFailedBanner />
        <PayHost />
        <AgencyDueBanner />
        {/* P1130: Dialer hours at 80% / 100%, on every page */}
        {!onOutreach && <DialerUsageBanner />}
        <div className={`tp-head fx-head${page.leaving ? ' is-leaving' : ''}${layout === 'messages' ? ' is-quiet' : ''}`} key={`h-${page.key}`}>
          <RollTitle lines={title} />
          {stats.length > 0 && layout !== 'messages' && (
            <ul className="fx-kpis" aria-label={`${title} at a glance`}>
              {stats.map(s => (
                <li key={s.label}>
                  <span className="fx-kpi-ic"><s.icon size={17} aria-hidden="true" /></span>
                  <span className="fx-kpi-t">
                    <b className={s.fmt && !s.plain ? 'tp-money' : 'tp-num'}><CountUp value={s.n} format={s.fmt} />{s.tail && <em>{s.tail}</em>}</b>
                    <span>{s.label}{s.chip && <i className={`fx-delta is-${s.chip[1]}`}>{s.chip[0]}</i>}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {/* P847 + P860 + P864: the live clock, one line on the title row, Overview only, in the zone from Settings */}
          {layout === 'overview' && <LiveClock tz={settings.timeZone} />}
        </div>

        <main className={`tp-main fx-main${page.leaving ? ' is-leaving' : ''}`} key={page.key}>
          {dataBody}
          {!isTest && source === 'sample' && <p className="tp-foot">Sample info. Changes reset when you reload.</p>}
        </main>
      </div>

      <nav className="tp-bar fx-bar" aria-label="Actions">
        <button type="button" className="fx-btab" aria-label="Search" onClick={open('search')}><Search size={21} aria-hidden="true" />Search</button>
        <button type="button" className="fx-btab" onClick={open('book')}><PhoneCall size={20} aria-hidden="true" />Book</button>
        {creates.length > 0 && <button type="button" className="fx-btab is-plus" aria-label="Create" aria-haspopup="menu" aria-expanded={panel === 'create'} onClick={openCreate}><span className="fx-bplus"><Plus size={24} aria-hidden="true" /></span>Create</button>}
        <Link to={paths.messages()} className="fx-btab"><MessageSquare size={20} aria-hidden="true" />Messages</Link>
        <Link to={paths.settings()} className="fx-btab"><Settings size={20} aria-hidden="true" />Settings</Link>
      </nav>

      {/* P1171: search finds pages, tabs, actions (they open their drawer), cards on a page, a Team Leader's numbers, people */}
      {panel === 'search' && <AgentFind onClose={close} theme={theme} acts={findActs} />}
      <BellDrawer open={panel === 'bell'} onClose={close} />
      <BookCall open={panel === 'book'} onClose={close} />
      {creates.length > 0 && <CreateMenu open={panel === 'create'} onClose={close} at={menuAt} pick={k => { if (k === 'deal') { close(); deals.store.open() } else setPanel(k) }} items={creates} />}
      <LiveSwitchMenu open={panel === 'live'} onClose={close} at={liveAt} />
      <ReactivateDrawer open={panel === 'import' || panel === 'addlead'} one={panel === 'addlead'} onClose={close} />
      {canInvite(teamTab) && <InviteAgentDrawer open={panel === 'invite'} onClose={close} />}
      {serve && <AddClients open={panel === 'client'} onClose={close} />}
      <GetApp open={panel === 'app'} onClose={close} />
      <Help open={panel === 'help'} onClose={close} onBug={() => setPanel('bug')} answers ask={helpAsk} />
      <ReportBug open={panel === 'bug'} onClose={close} role="Agent" />
      <AccountMenu open={panel === 'menu'} onClose={close} theme={theme} setTheme={setTheme} onApp={() => setPanel('app')} onHelp={() => setPanel('help')} />
      <AthenaHost /><Athena1235 acts={findActs} />
      <MoreBelow page={layout} />
    </div>
  )
}
