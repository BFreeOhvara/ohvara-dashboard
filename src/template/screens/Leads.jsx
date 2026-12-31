import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { PhoneIncoming, CalendarDays, GripVertical, Search, Wallet, Plus, Clock, MapPin, ClipboardCheck, MessageSquareWarning, PhoneForwarded, CalendarPlus, CalendarX2, Lock } from 'lucide-react'
import { useDataSource, useSampleLeads, useSampleLead, useSampleBilling, useSampleActions, useSampleSettings, useSampleAppointments, useReactivation } from '../data'
import { CantMakeIt } from './Calendar'
import { Avatar, Chip, Drawer, Empty, PillTabs, useNote } from '../kit'
import { SheetButton, SheetTools } from '../CallSheet1241'
import { stageChip, OutcomeDrawer, OutcomePrompt, NoShowUndo } from '../LeadOutcome'
import { ResultRibbon } from '../ResultRibbon'
import { AddPhone, DealButton } from '../SubmitDeal1282'
import { RecordDrawer, Block } from '../Record'
import { SpendSliders } from '../PlanBuilder'
import { LANES, laneOf } from '../stages'
import { agentCallTask, confirmedByText, atLabel, clockNow } from '../leadLifecycle'
import { agentStatusOf, knownFacts, leadMessages, notInterestedLine, closedReason, needsResult, resultsFor, isLiveCall, liveCalls, liveAt, awaitingResult, resultsLocked, lockedWhy } from '../agentView'
import { useResultDrag } from '../ResultDrag'
import { canDrag, DRAG_REFUSED } from '../leadDrag'
import { dailyTotal, openSlotsPerWeek, spendOk, planOf, bandOf } from '../spendPlan'
import { usd } from '../motion'
import { FeedbackDrawer } from '../Talk'
import { CallOrCopy as CallOr } from '../CallOrCopy'
import { targetOf } from '../../lib/deedstoneCall'
import { paths } from '../paths'
import '../leads873.css'
import '../p878.css'
import { FilterPills } from '../FilterPills'
import { ReactivateDrawer } from '../Reactivate'
import { HotPage } from '../Hot1181'
import { leadsTabsFor } from '../liveTransfers1220'
import { useLeadsTab, badge, liveCampaigns, transfers, hotCount } from '../leadsTabs1147'
import Outreach from '../Outreach1212'
import '../leads1147.css'
import { AddLeadsCard, AddServicingCard } from '../Products955'
import { FreshLeadsCard } from '../FreshLeads1119'
import { useProducts } from '../useProducts'
import { SUPPORT_NAME } from '../support911'
import { SaleLine } from '../Sale1169'
import { Pair } from '../Pair1181' // P1181: equal side-by-side buttons

// P898: Leads as a board of the agent's five statuses (agentView.js), left to right: Booked, No show, Follow up, Not
// interested, Sold. P924: no Closed: a lead that never reached the agent (couldn't reach, opted out, wrong number)
// is never on the agent's side. P910: a live transfer isn't a column: it's pinned above the board (LiveCall.jsx) until the agent picks how it
// went, and there are no All / Appointments / Live calls tabs, only the status filters. Leads the team is still calling
// aren't on the board. A lead that needs the agent says so on its card ("Mark
// result"). Never call attempts, the text sequence or where a lead came from. A card opens the lead in a drawer at its
// own URL (paths.lead); the board stays put behind it. On a desktop each lane scrolls inside itself.
const shortWhen = (l, serve = true) => {
  const st = agentStatusOf(l)
  if (st === 'closed') return 'Closed'
  if (l.stage === 'ringing') return 'Now'
  if (isLiveCall(l)) return 'Live call'
  if (st === 'no_show') return 'Rebook link sent'
  if (st === 'not_interested') return notInterestedLine(l)
  if (l.stage === 'sold') return l.submitted ? 'Submitted' : serve ? 'Add details' : 'Sold'
  if (l.stage === 'follow_up' && l.follow) return `Call ${l.follow.split(',')[0]}`
  return l.appt ? l.appt.replace(/, Nov \d+,/, '') : 'No time'
}
const whenOf = l => (l.stage === 'ringing' ? 'Ringing now' : l.stage === 'showed' && !l.apptAt ? 'Live call' : l.stage === 'follow_up' && l.follow ? `Call back ${l.follow}` : l.appt || `Came in ${l.assigned_at}`)
const tagOf = (l, serve = true) => {
  if (l.stage === 'ringing') return ['warn', 'Ringing']
  if (needsResult(l, clockNow())) return ['violet', 'Mark result']
  if (agentCallTask(l)) return ['warn', 'Call them back']
  if (serve && l.stage === 'sold' && !l.submitted) return ['warn', 'Finish details']
  // P952: booked or transferred from one of the agent's old-lead lists.
  if (l.reactivated) return ['green', 'Your own lead']
  if (confirmedByText(l)) return ['blue', 'Confirmed']
  return null
}

// P1123: the lead type shows on cards once the board holds more than one type (on a mortgage-protection-only board it
// would say the same thing on every card); the lead drawer always shows it.
function LeadCard({ l, i, onResult, onGrab, showType = false }) {
  const live = l.kind === 'live_call'
  const tone = laneOf(l).tone
  const { serve } = useProducts()
  const tag = tagOf(l, serve)
  // P1107: results open at the appointment start time (agentView.js awaitingResult), not before.
  const result = awaitingResult(l, clockNow())
  // P978: only a lead waiting for its result can be picked up, and only onto a column its Mark result menu offers.
  const drag = canDrag(l)
  return (
    <article className={`fx-card fx-lcard is-${tone}${drag ? ' ldg-can' : ''}`} style={{ '--i': i }} data-stage={l.stage} data-drag={drag ? 'yes' : undefined}
      onPointerDown={drag ? e => onGrab(e, l) : undefined} onDragStart={drag ? e => e.preventDefault() : undefined}>
      {drag && <span className="ldg-grip" aria-hidden="true"><GripVertical size={14} /></span>}
      <Link to={paths.lead(l.id)} className="fx-cover" aria-label={`Open ${l.first_name} ${l.last_name}`} />
      <div className="fx-lcard-top"><span className="fx-kind">{live ? <PhoneIncoming size={13} aria-hidden="true" /> : <CalendarDays size={13} aria-hidden="true" />}{live ? 'Live call' : 'Appointment'}</span>{tag && <span className="fx-tag">{tag[1]}</span>}</div>
      <h3>{l.first_name} {l.last_name}</h3>
      <p>{[[l.city, l.state].filter(Boolean).join(', '), l.age_band].filter(Boolean).join(' · ')}</p>
      {showType && l.product && <small className="fx-lprod">{l.product}</small>}
      <div className="fx-lcard-bot">
        <span className="fx-big">{shortWhen(l, serve)}</span>
        {result
          ? <button type="button" className="tp-primary sm fx-accent fx-over" onClick={() => onResult(l)}><ClipboardCheck size={14} />Mark result</button>
          : <Avatar name={`${l.first_name} ${l.last_name}`} tone={tone} />}
      </div>
    </article>
  )
}

// P898: the number with copy (CallOrCopy.jsx, shared with the client drawer). P1190 (Brayden, Dec 16): Call is back on
// a desktop too (P929 took it off): it rings the agent's verified cell, then connects the lead (DeedstoneCall.jsx).
const CallOrCopy = ({ lead, closed }) => <><CallOr phone={lead.phone} target={targetOf('lead', lead)} closed={closed} />{!lead.phone && <AddPhone lead={lead.id} />}</>

// P1029: a lead's messages look like a phone's text thread. Only the texts, as chat bubbles: ours on the right with our
// avatar (Ohvara: we never show a staff member's own name, so the avatar is the only mark and the name is never printed),
// the lead's on the left with their initials. Small timestamps; no labels, dots or call events. A run of our texts with no
// reply from the lead reads at a glance. The phone's own thread is separate (src/template/m).
function Thread({ lead, events }) {
  const name = `${lead.first_name} ${lead.last_name}`.trim()
  const tone = laneOf(lead).tone
  const now = clockNow()
  return (
    <ol className="lt-thread" aria-label={`Texts with ${lead.first_name}`}>
      {events.map((e, i) => {
        const theirs = e.kind === 'text_received'
        const endOfRun = !events[i + 1] || (events[i + 1].kind === 'text_received') !== theirs
        return (
          <li key={e.id || i} className={`lt-row ${theirs ? 'is-them' : 'is-us'}`} data-kind={e.kind}>
            {endOfRun ? <Avatar name={theirs ? name : SUPPORT_NAME} tone={theirs ? tone : undefined} /> : <span className="lt-gap" aria-hidden="true" />}
            <div className="lt-col">
              <p className="lt-bub"><span className="lt-sr">{theirs ? `${lead.first_name} wrote: ` : 'We sent: '}</span>{e.text}</p>
              <small className="lt-at">{atLabel(e.at, now)}</small>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

// P949: also the pop-up a booking opens on Calendar (`extra` = the calendar's own buttons, e.g. Can't make it).
export function LeadDrawer({ id, onClose, extra = null, onBook = null }) { // onBook (P1298): Book a call, for somebody they follow up with
  const { data: lead } = useSampleLead(id)
  const { serve } = useProducts()
  const { addLeadNote, rebookLead } = useSampleActions()
  const source = useDataSource()
  const note = useNote()
  const [params, setParams] = useSearchParams()
  const [draft, setDraft] = useState('')
  const [outcome, setOutcome] = useState(null)
  const [prompt, setPrompt] = useState(params.get('outcome') === '1')
  const [panel, setPanel] = useState(null)
  // P1002: "Can't make it" on the lead itself (the phone had it there; on desktop it was only on a Calendar call). The
  // Calendar passes its own `extra`, so this shows only when the drawer is opened from Leads.
  const { data: appts } = useSampleAppointments()
  const [cant, setCant] = useState(false)
  const appt = extra === null ? appts.find(a => a.kind !== 'client' && a.ref === id) : null
  // P1107: only while the appointment is still ahead (from its start time the results open instead).
  const canCant = !!appt && lead.stage === 'booked' && resultsLocked(lead, clockNow())
  useEffect(() => {
    if (params.get('outcome') || params.get('call')) setParams({}, { replace: true })
  }, [params, setParams])
  const name = `${lead.first_name} ${lead.last_name}`
  const lane = laneOf(lead)
  // P1107: one place for results: the bottom bar, only the ones this lead allows right now (agentView.js resultsFor).
  // No stage chevrons on top; the status shows as the small chip in the hero.
  const allowed = resultsFor(lead, clockNow())
  const why = lockedWhy(lead, clockNow())
  const chip = stageChip(lead.stage, lead, { noServicing: !serve })
  // P1126: only what we actually know about this lead (agentView.js knownFacts); nothing empty, nothing guessed.
  const asks = knownFacts(lead)
  const where = [[lead.city, lead.state].filter(Boolean).join(', '), lead.kind === 'live_call' ? 'Live call' : 'Appointment'].filter(Boolean).join(' · ')
  const status = agentStatusOf(lead)
  const events = leadMessages(lead)
  const closed = lane.key === 'closed'
  const task = agentCallTask(lead)
  return (
    <RecordDrawer label={name} kicker={`Lead · came in ${lead.created}`} tone={lane.tone} onClose={onClose}
      hero={<>
        <div className="fx-hero-top"><span className="fx-when"><Clock size={13} aria-hidden="true" />{whenOf(lead)}</span><Chip tone={chip[0]}>{chip[1]}</Chip></div>
        <h2>{name}</h2>
        <p><MapPin size={13} aria-hidden="true" />{where}</p>
        <div className="fx-hero-bot"><b className="fx-hero-big">{(lead.mortgage_balance_band || '').replace(' to ', '–')}</b><Avatar name={name} tone={lane.tone} /></div>
      </>}
      actions={<>
        <CallOrCopy lead={lead} closed={closed} />
        <SheetButton lead={lead} />
        {extra}
        {onBook && status === 'follow' && <button type="button" className="tp-btn ov-ghost" onClick={onBook} data-book><CalendarPlus size={14} />Book a call</button>}
        {canCant && <button type="button" className="tp-btn ov-ghost" onClick={() => setCant(true)}><CalendarX2 size={14} />Can{'’'}t make it</button>}
        {(why || allowed.length > 0) && <div className="lc-res">
          {why && <span className="lc-lock" data-locked="results"><Lock size={13} aria-hidden="true" />{why}</span>}
          {/* P1213: one connected ribbon, never two rows; the one being marked fills solid while its sheet is open */}
          {allowed.length > 0 && <ResultRibbon items={allowed} value={outcome} label={`Mark the result for ${lead.first_name}`} onPick={setOutcome} />}
        </div>}
      </>}>
      <NoShowUndo lead={lead} />
      {lead.stage === 'sold' && <SaleLine lead={lead} />}
      {task && <div className="lc-nudge is-static"><PhoneForwarded size={16} aria-hidden="true" /><span className="tp-grow"><b>{lead.first_name} asked you to call</b><small>{'“'}{lead.reply.text}{'”'} We told them someone calls shortly.</small></span><span className="lc-nudge-go">Call from your phone</span></div>}
      {awaitingResult(lead, clockNow()) && <button type="button" className="lc-nudge" onClick={() => setPrompt(true)}><ClipboardCheck size={16} aria-hidden="true" /><span className="tp-grow"><b>How did it go?</b><small>{isLiveCall(lead) ? 'You took the live call. Pick the result' : `The appointment at ${lead.appt} ${needsResult(lead, clockNow()) ? 'has passed' : 'has started'}`}</small></span><span className="lc-nudge-go">Mark result</span></button>}
      {serve && lead.stage === 'sold' && !lead.submitted && <Link to={paths.submit(lead.id)} className="fx-nudge">Finish the servicing details. The team takes it from there.</Link>}
      {closed && <p className="lc-closed"><b>{closedReason(lead)}.</b> {lead.stage === 'opted_out' ? 'All calls and texts stopped.' : 'No more calls or texts.'} A reply from them brings them back as a new lead.</p>}
      {status === 'team' && <p className="lc-closed">Our team is calling {lead.first_name}. Nothing for you to do yet: they land on Booked.</p>}
      {status === 'no_show' && !lead.undo && <div className="lc-closed"><p><b>No show{lead.appt ? ` at ${lead.appt}` : ''}.</b> We sent {lead.first_name} a one-tap link to rebook. If they haven’t picked a time, our AI caller calls them to book again. When they rebook, they go back to Booked on your calendar.</p>
        {source === 'sample' && <button type="button" className="tp-btn ov-ghost sm" onClick={() => { rebookLead(lead.id); note(`${lead.first_name} picked a new time. Back on Booked`) }}>Sample: they pick a new time</button>}</div>}
      {asks.length > 0 && <Block title="What we know">
        <dl className="fx-facts">{asks.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </Block>}
      {events.length > 0 && <Block title="Messages" sub="The texts sent to and from them">
        <Thread lead={lead} events={events} />
      </Block>}
      <Block title="Notes" sub="Only you and our team see these">
        {lead.note && <p className="fx-note">{lead.note}</p>}
        <textarea className="tp-input fx-ta" aria-label="Add a note" placeholder="Add a note" value={draft} onChange={e => setDraft(e.target.value)} />
        {draft.trim() && <button type="button" className="tp-btn ov-ghost fx-self" onClick={() => { addLeadNote(lead.id, draft.trim()); setDraft(''); note('Note saved') }}>Save note</button>}
      </Block>
      <button type="button" className="tp-link lc-fb" onClick={() => setPanel('feedback')}><MessageSquareWarning size={14} aria-hidden="true" />Feedback on how our team handled {lead.first_name}</button>
      <OutcomeDrawer lead={outcome ? lead : null} kind={outcome} onClose={() => setOutcome(null)} />
      {prompt && <OutcomePrompt lead={lead} onClose={() => setPrompt(false)} />}
      <FeedbackDrawer open={panel === 'feedback'} lead={lead} onClose={() => setPanel(null)} />
      {cant && appt && <CantMakeIt appt={appt} lead={lead} onClose={() => setCant(false)} />}
    </RecordDrawer>
  )
}

// P917 (P968: now every block above the status pills): the status columns never shrink for the live-call cards. On a desktop the Leads page holds still at the window's
// height and the lanes scroll inside; this hands the cards' height to the page (--lc-live-h on <html>, leads873.css) so
// the window grows by exactly that much and scrolls, like Clients. When the cards go away the board keeps its size.
function useLiveRoom() {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    const root = document.documentElement
    if (!el) return undefined
    const set = () => {
      const h = el.getBoundingClientRect().height
      const gap = h > 0 ? parseFloat(getComputedStyle(el.parentElement).rowGap) || 0 : 0 // the page's gap under the cards
      root.style.setProperty('--lc-live-h', `${h + gap}px`)
    }
    set()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(set) : null
    ro?.observe(el)
    return () => { ro?.disconnect(); root.style.removeProperty('--lc-live-h') }
  }, [])
  return ref
}

export default function Leads() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: leads } = useSampleLeads()
  const source = useDataSource()
  const { data: billing } = useSampleBilling()
  const [q, setQ] = useState('')
  const [spend, setSpend] = useState(false)
  const [params, setParams] = useSearchParams()
  // P955: ?react=1 (Billing → Start a reactivation list) opens Import leads. Without Leads, no daily spend here.
  const [react, setReact] = useState(() => params.get('react') === '1')
  const { has } = useProducts()
  const closeReact = () => { setReact(false); if (params.get('react')) { const p = new URLSearchParams(params); p.delete('react'); setParams(p, { replace: true }) } }
  // P1161/P1212: All leads · Outreach · Hot leads (leadsTabs1147.js). The badges count what each tab holds (Outreach =
  // running campaigns, as Message campaigns counted); Hot leads = open replies + live transfers waiting for a result.
  const rx = useReactivation()
  const { leads: hotRows = [] } = rx.useHotLeads ? rx.useHotLeads() : { leads: [] }
  const { lists = [] } = rx.useLists()
  const [tab, pickTab] = useLeadsTab(params, setParams)
  const counts = { all: badge(leads.length), outreach: badge(liveCampaigns(lists).length), hot: badge(hotCount(hotRows, liveCalls(leads))) }
  const money = usd()
  // P978: a drop opens the same result prompt the Mark result button opens, started on that result (Sold: the submit
  // step; Follow up: the day; No show: the rebook text with its Undo; Not interested: one tap). A refused drop says so.
  const note = useNote()
  const [asked, setAsked] = useState(null)
  const { ui: dragUi, grab } = useResultDrag({ onDrop: (l, r) => setAsked({ id: l.id, start: r }), onRefuse: () => note(DRAG_REFUSED) })
  const askedLead = asked && leads.find(x => x.id === asked.id)
  const undoing = leads.filter(l => l.undo && l.id !== id)
  const result = l => navigate(`${paths.lead(l.id)}?outcome=1`)
  const tabs = leadsTabsFor(has('leads')) // P1220: "Hot leads" without Fresh leads
  const label = tabs.find(([k]) => k === tab)[1]
  return (
    <div className="tp-page fx-page fx-leads" data-tab={tab}>
      <div className="fx-tools lc-tabbar">
        <PillTabs label="Leads" className="fx-ptabs lc-tabs" itemClass="fx-ptab" value={tab} onChange={pickTab}
          items={tabs.map(([key, name]) => ({ key, label: name, count: counts[key] }))} />
        <span className="tp-grow" />
        <SheetTools />
        <DealButton className="tp-primary fx-accent sm sd-lead" />
        {/* P952/P1100: bring a list of old leads; we text them (Reactivate.jsx) */}
        {/* P1155: Import leads on All leads too, now that the empty page has no banner */}
        <Pair>
        {(tab === 'outreach' || tab === 'all') && <button type="button" className="fx-pillbtn" onClick={() => setReact(true)} data-import-btn><Plus size={15} aria-hidden="true" />Import leads</button>}
        {tab === 'all' && has('leads') && <button type="button" className="fx-pillbtn" aria-label="Change your daily lead spend" onClick={() => setSpend(true)}><Wallet size={15} aria-hidden="true" /><b className="tp-money">{money(dailyTotal(billing.spend))}</b><small>a day</small></button>}
        </Pair>
      </div>

      <section className="lc-panel" role="tabpanel" aria-label={label}>
        {/* P1155 (Brayden, Dec 11): no promo banners or big empty cards; an empty tab is just its empty list */}
        {tab === 'all' && <AllLeads leads={leads} q={q} setQ={setQ} params={params} setParams={setParams} dragUi={dragUi} grab={grab} onResult={result} />}

        {/* P1212: Outreach = the Dialer (Calls) and the Text campaign (Texts) with an All · Calls · Texts filter
            (Outreach1212.jsx); the sidebar's Dialer button opens it on Calls */}
        {tab === 'outreach' && <div className="lc-dialer"><Outreach onImport={() => setReact(true)} onHot={() => pickTab('hot')} /></div>}

        {tab === 'hot' && <HotTab rx={rx} hotRows={hotRows} leads={leads} onResult={result} />}
      </section>

      {askedLead && <OutcomePrompt lead={askedLead} start={asked.start} onClose={() => setAsked(null)} />}
      {undoing.length > 0 && <div className="ldg-undo">{undoing.map(l => <NoShowUndo key={l.id} lead={l} />)}</div>}
      {id && (source === 'sample' || leads.some(l => l.id === id)) && <LeadDrawer id={id} onClose={() => navigate(paths.leads())} />}
      <SpendDrawer open={spend} onClose={() => setSpend(false)} />
      <ReactivateDrawer open={react} onClose={closeReact} />
    </div>
  )
}

// P1161 — Hot leads: replies from text campaigns and live transfers, in one place. P1181: rebuilt as a full page
// (Hot1181.jsx): stat row, the Live transfers banner, everyone hot as one list, then past transfers.
function HotTab({ rx, hotRows, leads, onResult }) {
  const pinned = liveCalls(leads)
  const past = transfers(leads).filter(l => !pinned.includes(l)).sort((a, b) => liveAt(b).localeCompare(liveAt(a)))
  const history = past.length > 0 && <section className="lc-histbox" aria-label="Live transfer history">
    <h2 className="lc-h lc-hist-h">Live transfer history</h2>
    <div className="lc-hist" role="list" aria-label={`Past live transfers, ${past.length}`}>{past.map((l, i) => <div role="listitem" key={l.id}><LeadCard l={l} i={i} onResult={onResult} onGrab={NO_GRAB} /></div>)}</div>
  </section>
  return <HotPage rx={rx} hotRows={hotRows} leads={leads} history={history} />
}
const NO_GRAB = () => {}

// P1147 — All leads: search, the lead type filter and the status board. The filters live only here.
function AllLeads({ leads, q, setQ, params, setParams, dragUi, grab, onResult }) {
  // P924: no Closed on Leads. A lead that never reached the agent is never on their side (useSampleLeads).
  // P1166 (Brayden, Dec 12): no status chip row; the columns already show the statuses, so every column always shows
  // (an old ?stage= link lands on the whole board).
  const lanes = LANES
  const setParam = (k, v) => { const p = new URLSearchParams(params); if (v === 'all') p.delete(k); else p.set(k, v); setParams(p, { replace: true }) }
  const n = q.trim().toLowerCase()
  // P1123: a Type filter once the agent has leads of more than one type (their own lists can be any type).
  const types = [...new Map(leads.filter(l => l.productKey).map(l => [l.productKey, l.product])).entries()]
  const typeKey = types.some(([k]) => k === params.get('type')) ? params.get('type') : 'all'
  const shown = leads.filter(l => (typeKey === 'all' || l.productKey === typeKey) && (!n || `${l.first_name} ${l.last_name} ${l.city} ${l.phone}`.toLowerCase().includes(n)))
  const liveRef = useLiveRoom()
  const inLane = (lane, l) => agentStatusOf(l) === lane.key
  let card = 0
  return (
    <>
      <div className="fx-tools lc-filters">
        <label className="fx-find"><Search size={16} aria-hidden="true" /><input aria-label="Find a lead" placeholder="Find by name, city or phone" value={q} onChange={e => setQ(e.target.value)} /></label>
        {types.length > 1 && <FilterPills label="Lead type" className="lc-types" value={typeKey} onChange={k => setParam('type', k)}
          items={[{ key: 'all', label: 'All types' }, ...types.map(([k, label]) => ({ key: k, label, tone: 'mute', count: leads.filter(x => x.productKey === k).length }))]} />}
      </div>

      {/* P968: the blocks above the board sit in one block whose height is handed to the page (useLiveRoom), so the
          status columns keep their full height and the window scrolls */}
      <div ref={liveRef} className="lc-above">
        <AddLeadsCard compact />
        {/* P1119: what the agent's lead spend brought in, 7 or 30 days (real data only) */}
        <FreshLeadsIf />
        <AddServicingCard leads={leads} />
      </div>

      <div className={`fx-board lc-board${lanes.length === 1 ? ' is-one' : ''}${dragUi ? ' is-dragging' : ''}`} style={{ '--lanes': lanes.length }} role="region" aria-label="Leads by stage">
        {lanes.map((lane, li) => {
          const rows = shown.filter(l => inLane(lane, l))
          return (
            <section key={lane.key} data-lane={lane.key} className={`fx-lane is-${lane.tone}${dragUi ? (dragUi.lanes.includes(lane.key) ? ' is-target' : ' is-nodrop') : ''}${dragUi?.over === lane.key ? ' is-over' : ''}`} style={{ '--i': li }} aria-label={`${lane.label}, ${rows.length}`}>
              <header className="fx-lane-h"><i aria-hidden="true" /><b>{lane.label}</b><span>{rows.length}</span></header>
              <div className="fx-lane-b">
                {rows.map(l => <LeadCard key={l.id} l={l} i={card++} onResult={onResult} onGrab={grab} showType={types.length > 1} />)}
                {rows.length === 0 && <Empty title="Nothing here" sub={n ? 'No lead matches that search.' : lane.empty} />}
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
}
function FreshLeadsIf() {
  const { has } = useProducts()
  return has('leads') ? <FreshLeadsCard /> : null
}

// The daily lead spend, from the Leads page: the same sliders as Billing. Sample only, nothing is charged.
function SpendDrawer({ open, onClose }) {
  const { data: billing } = useSampleBilling()
  const { data: settings } = useSampleSettings()
  const { setSpend } = useSampleActions()
  const note = useNote()
  const [spend, setDraft] = useState({ daily: dailyTotal(billing.spend) })
  return (
    <Drawer open={open} onClose={onClose} title="Daily lead spend" sub="A change starts tomorrow at 12:00 AM your time"
      footer={<button type="button" className="tp-primary fx-accent" disabled={!spendOk(billing.plan, spend)} onClick={() => { setSpend(spend); note('Lead spend saved. It starts tomorrow'); onClose() }}>Save lead spend</button>}>
      <SpendSliders spend={spend} onSpend={setDraft} plan={billing.plan} mode="both" id="leads-spend" openSlots={openSlotsPerWeek(settings.week)} band={{ tier: planOf(billing), ...bandOf(planOf(billing)) }} />
    </Drawer>
  )
}
