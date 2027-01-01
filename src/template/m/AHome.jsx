import { oldCallTo } from '../../lib/oldCall1281.js'
import { SavingLine } from '../Saving1240'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, Search, ChevronRight, ShieldCheck, Wallet, FileUp, Radio } from 'lucide-react'
import { Switch, useNote } from '../kit'
import { Sheet } from './Sheet'
import { useLiveSwitch } from '../liveSwitch'
import { LiveSwitchPanel } from '../LiveToggle'
import { useSampleOverview, useSampleNeeds, useSampleLeads, useSampleClients, useSampleBilling, useDataSource, useSampleSettings } from '../data'
import { PhoneClock } from './zone'
import { whenBoth, theirTime } from './zoneTime'
import { useClientStatusOf, useCheckSettings, todayFor } from '../checkSettings'
import { checkLists } from '../../lib/clientCheck.js'
import { resultsFor } from '../agentView'
import { dailyTotal } from '../spendPlan'
import { useDeliveredPace } from '../useDeliveredPace'
import { useCampaign } from '../useCampaign1166'
import { StartCard } from '../Campaign1166'
import { usd } from '../motion'
import { paths } from '../paths'
import { targetOf } from '../../lib/deedstoneCall'
import { AddLeadsCard } from '../Products955'
import { GoLiveNote } from '../GoLive1135'
import { TeamNews, PastNews } from '../Announce1242'
import { WayOrStep } from '../Way1300'
import { DealCard } from '../SubmitDeal1282'
import { BoardCard } from '../Board1282'
import { useDeals } from '../useDeals1282'
import { useProducts, useNavKeys } from '../useProducts'
import { useApp, useMark, CallButton, Ini, rise } from './AppKit'
import { ResultRibbon } from '../ResultRibbon'
import { AllClear } from '../AllClear'
import { useAnswer } from '../clientSaves'
import { greeting, minutesOf, untilWords, stageOf, TONE } from './appModel'
import { clockNow } from '../leadLifecycle'
import { LeadMixTile, WeekStripTile, BookTile } from './HomeTiles1002'

// P967 — Home: what an agent sees first. The bell (left), the ohvara wordmark, search (right); the date and hello;
// Up next (who, when, how long until, one white Call); Later today; Needs you (the top two, one-tap answers);
// This week in three numbers.
export function useNow(o) {
  return minutesOf(`${o.clock.time} ${o.clock.ampm}`)
}

const leadName = l => `${l.first_name} ${l.last_name}`

// P1126: "Taking live transfers" one tap from Home: the switch flips it at once; the words open the quick options
// (off for 30 minutes, an hour, or until turned back on). Same store as the desktop rail (liveSwitch.js).
function LiveRow() {
  const sw = useLiveSwitch()
  const note = useNote()
  const [open, setOpen] = useState(false)
  const flip = async v => note((await sw.set(v)) || (v ? 'Live transfers on. They ring your phone' : 'Live transfers off. We book callers instead'))
  return (
    <>
      <div className={`ma-lt${sw.on ? ' is-on' : ''}`} data-live={sw.on ? 'on' : 'off'}>
        <button type="button" className="ma-lt-t ma-press" onClick={() => setOpen(true)}>
          <Radio size={16} aria-hidden="true" /><span><b>Taking live transfers</b><small>{sw.on ? 'On' : 'Off'}</small></span>
        </button>
        <Switch on={sw.on} label="Taking live transfers" onChange={flip} />
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Live transfers"><LiveSwitchPanel onDone={() => setOpen(false)} /></Sheet>
    </>
  )
}

// One to-do card with its one-tap answers. Leads to mark: Sold / Not sold / No show (a live call: Call back).
// Still on the books: All N still on / Pick. A sale to finish: Add details. Billing: its one button.
export function NeedCard({ item, leads, lists }) {
  const app = useApp()
  const mark = useMark()
  const { answer, busy } = useAnswer()
  if (item.key) {
    return (
      <div className="ma-need is-coral">
        <div className="ma-need-top"><span className="ma-need-ic" aria-hidden="true"><Wallet size={19} /></span><span className="ma-grow"><b>{item.title}</b><small>{item.what}</small></span></div>
        <div className="ma-need-btns"><Link to={paths.billing()} className="ma-nb is-main ma-press">{item.name}</Link></div>
      </div>
    )
  }
  if (item.kind === 'check') {
    const list = lists.find(x => x.draft === item.ref)
    const cs = list?.clients || []
    const n = cs.length
    return (
      <div className="ma-need is-sage">
        <div className="ma-need-top"><span className="ma-need-ic" aria-hidden="true"><ShieldCheck size={20} /></span><span className="ma-grow"><b>Still on the books?</b><small>{n ? `${n} ${n === 1 ? 'policy' : 'policies'} · ${item.what.split('.')[0]}` : item.what}</small></span></div>
        <div className="ma-need-btns">
          {n > 0 && <button type="button" className="ma-nb is-main is-wide ma-press" disabled={busy} onClick={() => answer([{ draft: item.ref, clients: cs }])}>{n === 1 ? 'Still on' : `All ${n} still on`}</button>}
          <button type="button" className="ma-nb ma-press" onClick={() => app.open(`${paths.clients()}`, { cf: 'need' })}>Pick</button>
        </div>
      </div>
    )
  }
  if (item.kind === 'submit') {
    return (
      <div className="ma-need is-sage">
        <div className="ma-need-top"><span className="ma-need-ic" aria-hidden="true"><FileUp size={19} /></span><span className="ma-grow"><b>{item.name}</b><small>Sold. Add the policy details and our team takes it</small></span></div>
        <div className="ma-need-btns"><Link to={paths.submit(item.ref)} className="ma-nb is-main ma-press">{item.action || 'Add details'}</Link></div>
      </div>
    )
  }
  const l = leads.find(x => x.id === item.ref)
  if (!l) return null
  const live = item.trigger === 'live'
  const can = resultsFor(l)
  const third = can.includes('no_show') ? 'no_show' : can.includes('follow_up') ? 'follow_up' : null
  // P1213: the result ribbon, in the same order as everywhere else (Sold, No show / Follow up, Not interested)
  const keys = ['sold', third, 'not_interested'].filter(k => k && can.includes(k))
  const when = l.stage === 'ringing' ? 'ringing now' : item.when === 'Today' ? (live ? 'today' : (l.appt || '').split(', ').pop()) : item.when
  return (
    <div className="ma-need is-apricot">
      <div className="ma-need-top">
        <Link to={paths.lead(l.id)} className="ma-cover" aria-label={`Open ${leadName(l)}`} />
        <Ini name={leadName(l)} size={40} />
        <span className="ma-grow"><b>{leadName(l)}</b><small>{live ? 'Live call' : 'Booked call'}{when ? ` · ${when}` : ''} · how did it go?</small></span>
      </div>
      <div className="ma-need-btns">
        {keys.length > 0 && <ResultRibbon items={keys} label={`How did it go with ${l.first_name}?`} onPick={k => mark(l, k)} />}
        {!keys.length && <button type="button" className="ma-nb is-main ma-press" onClick={() => app.markLead(l)}>Mark</button>}
      </div>
    </div>
  )
}

export function useNeedItems() {
  const { data: needs } = useSampleNeeds()
  const { data: leads } = useSampleLeads()
  const { data: clients } = useSampleClients()
  const source = useDataSource()
  const settings = useCheckSettings()
  const lists = useMemo(() => checkLists(clients, todayFor(source), settings), [clients, source, settings])
  const navKeys = useNavKeys()
  // P974: servicing-only agents (Clients in the bar) see client to-dos only (and billing), never lead ones.
  const all = [...(needs.notices || []), ...needs.now]
  const items = navKeys.has('leads') ? all : all.filter(it => it.key || (it.kind !== 'lead' && it.kind !== 'submit'))
  return { items, leads, clients, lists }
}

export default function AHome() {
  const app = useApp()
  const { data: o } = useSampleOverview()
  const { data: leads } = useSampleLeads()
  const { data: clients } = useSampleClients()
  const { data: bill } = useSampleBilling()
  const statusOf = useClientStatusOf()
  const { has, serve } = useProducts()
  const navKeys = useNavKeys()
  const { items, lists } = useNeedItems()
  const money = usd()
  const now = useNow(o)
  // P974: servicing-only agents (Clients in the bar): Needs you and Up next are about clients only.
  const clientsOnly = !navKeys.has('leads')
  const { data: zoneSet } = useSampleSettings() // P989: the live clock in the agent's zone
  const appts = clientsOnly ? o.todayAppts.filter(a => a.kind === 'client') : o.todayAppts
  const next = clientsOnly
    ? (o.nextAppt?.kind === 'client' ? o.nextAppt : appts.filter(a => minutesOf(a.time) > now).sort((a, b) => minutesOf(a.time) - minutesOf(b.time))[0] || null)
    : o.nextAppt
  const personOf = a => (a.kind === 'client' ? clients.find(c => c.id === a.ref) : leads.find(l => l.id === a.ref))
  const toOf = a => (a.old ? oldCallTo(a.old) : a.kind === 'client' ? paths.client(a.ref) : paths.lead(a.ref))
  const toneOf = a => { const p = personOf(a); return a.kind === 'client' ? 'sage' : (p && TONE[stageOf(p, clockNow())]) || 'sky' }
  const later = appts.filter(a => (!next || a.id !== next.id) && minutesOf(a.time) > now).sort((a, b) => minutesOf(a.time) - minutesOf(b.time))
  const needClients = clients.filter(c => statusOf(c) === 'needs_attention').length
  // P991: delivered this week and its pace against how much of the week has passed.
  const { dl, pace } = useDeliveredPace()
  const cmp = useCampaign()
  const deals = useDeals()
  const prot = clients.filter(c => statusOf(c) === 'protected').length
  const hour = Math.floor(now / 60)
  const first = next ? next.who.split(' ')[0] : ''
  const nextPerson = next ? personOf(next) : null

  return (
    <div className="ma-home">
      <header className="ma-home-h ma-rise">
        <button type="button" className="ma-ib ma-press" aria-label={`Notifications${app.unseen ? `, ${app.unseen} new` : ''}`} onClick={() => app.openSub('notif')}>
          <Bell size={25} strokeWidth={1.9} aria-hidden="true" />{app.unseen > 0 && <span className="ma-badge is-bell">{app.unseen}</span>}
        </button>
        <Link to={paths.home()} className="ma-wordmark" aria-label="Ohvara home">ohvara</Link>
        <button type="button" className="ma-ib ma-press" aria-label="Search" onClick={() => app.openSub('search')}><Search size={25} strokeWidth={1.9} aria-hidden="true" /></button>
      </header>

      <div className="ma-hello ma-rise" style={rise(0)}>
        <PhoneClock tz={zoneSet?.timeZone} />
        {has('leads') && <LiveRow />}{/* P1220: live transfers only with Fresh leads */}
        <h1>{greeting(hour)}, {o.name}</h1>
      </div>

      <WayOrStep phone />{/* P1245: one question or one next step. P1300: or the way to the first sale */}
      <SavingLine phone />{/* P1240 */}
      <DealCard phone />{/* P1282: Submit a deal, and what's waiting for approval */}
      <TeamNews phone />{/* P1242: the team's announcement until it's read or ends */}
      <BoardCard phone />{/* P1282: the top 3 and their place */}

      {next
        ? (
          <article className="ma-next ma-rise" style={rise(1)}>
            <i className="ma-glow" aria-hidden="true" />
            <div className="ma-next-top">
              <span className="ma-grow ma-next-who">
                <span className="ma-next-k"><i aria-hidden="true" />Up next · {untilWords(minutesOf(next.time) - now)}</span>
                <b>{next.who}</b>
                <span className="ma-next-when">{whenBoth(next, zoneSet?.timeZone)} · {next.label}</span>
              </span>
              <Ini name={next.who} size={54} className="ma-next-av" />
            </div>
            <div className="ma-next-btns">
              <CallButton className="ma-btn is-white is-grow" phone={next.kind === 'client' ? nextPerson?.client_phone : nextPerson?.rawPhone || nextPerson?.phone}
                to={nextPerson ? targetOf(next.kind === 'client' ? 'client' : 'lead', nextPerson) : null} label={`Call ${first}`} />
              <Link to={toOf(next)} state={{ tab: 'home' }} className="ma-round is-glass is-big ma-press" aria-label={`Open ${next.who}`}><ChevronRight size={20} aria-hidden="true" /></Link>
            </div>
          </article>
        )
        : (
          <article className="ma-next is-calm ma-rise" style={rise(1)}>
            <i className="ma-glow" aria-hidden="true" />
            <span className="ma-next-k"><i aria-hidden="true" />Up next</span>
            <b className="ma-next-none">{clientsOnly ? 'No client calls today' : 'Nothing else booked today'}</b>
            <span className="ma-next-when">{clientsOnly ? 'Our team works your clients. Anything that needs you shows below.' : 'Our team books calls inside your hours as leads come in.'}</span>
            {clientsOnly
              ? <button type="button" className="ma-btn is-white ma-press" onClick={() => app.goTab('clients')}>Open your clients</button>
              : <button type="button" className="ma-btn is-white ma-press" onClick={() => app.goTab('calendar')}>Open the calendar</button>}
          </article>
        )}

      {later.length > 0 && (
        <div className="ma-glass ma-later ma-rise" style={rise(2)}>
          <p className="ma-cap">Later today</p>
          {later.slice(0, 2).map(a => (
            <Link key={a.id} to={toOf(a)} state={{ tab: 'home' }} className="ma-trow">
              <span className="ma-time">{a.time}</span>
              <i className={`ma-dot is-${toneOf(a)}`} aria-hidden="true" />
              <span className="ma-grow"><b>{a.who}</b><small>{a.label}{theirTime(a, zoneSet?.timeZone) ? ` · ${theirTime(a, zoneSet?.timeZone)} theirs` : ''}</small></span>
              <ChevronRight size={18} className="ma-chev" aria-hidden="true" />
            </Link>
          ))}
          <button type="button" className="ma-all" onClick={() => app.openSub('today')}>{appts.length === 1 ? '1 call today' : `All ${appts.length} calls today`}<ChevronRight size={16} aria-hidden="true" /></button>
        </div>
      )}
      {!later.length && appts.length > 0 && <button type="button" className="ma-pillbtn ma-rise ma-press" style={rise(2)} onClick={() => app.openSub('today')}>{appts.length === 1 ? '1 call today' : `All ${appts.length} calls today`}<ChevronRight size={18} aria-hidden="true" /></button>}

      <section className="ma-needs ma-rise" style={rise(3)} aria-label="Needs you">
        <div className="ma-h2"><h2>Needs you</h2><span>{items.length ? `${items.length} waiting` : 'Nothing waiting'}</span></div>
        {/* P1180 (was P1175's scroll): at most four, no inner scroll; See all (N) past four opens the full list */}
        {items.length
          ? items.slice(0, 4).map(it => <NeedCard key={it.id || it.key} item={it} leads={leads} lists={lists} />)
          : <AllClear phone line="Leads to call back, results to mark and anything else waiting on you." />}
        {items.length > 4 && <button type="button" className="ma-pillbtn is-tone is-apricot ma-press" onClick={() => app.openSub('needs')}>See all ({items.length})<ChevronRight size={18} aria-hidden="true" /></button>}
      </section>

      {/* P1135: the go-live line until the first live day */}
      <GoLiveNote className="is-phone ma-rise" />
      <AddLeadsCard className="ma-suggest" />

      {/* P1166: the week strip follows what the agent pays for (campaignWeek1166.js); nothing on = Get started */}
      {/* P1173: while the Dialer / billing answers load, a plain placeholder, never the Get started card */}
      {cmp.mode === 'loading'
        ? <div className="ma-week ma-rise" data-mode="loading" aria-busy="true" aria-label="Loading" />
        : cmp.mode === 'none'
        ? deals.on && (leads.length > 0 || deals.all.length > 0) ? null : <StartCard phone className="ma-rise" />
        : (
          <div className="ma-week ma-rise" style={rise(4)} data-mode={cmp.mode}>
            {cmp.fresh
              ? <div aria-label={`${dl.total} delivered this week, ${pace.word.toLowerCase()}`}><b className={pace.key === 'ahead' || pace.key === 'above' || pace.key === 'in' ? 'is-good' : pace.key === 'behind' ? 'is-warn' : undefined}>{dl.total}</b><small>delivered</small><small className={`ma-pace is-${pace.tone}`}>{pace.word}</small></div>
              : <button type="button" onClick={() => app.open(`${paths.leads()}?tab=hot`)}><b>{cmp.now.hot}</b><small>hot leads</small><small className="ma-pace">this week</small></button>}
            {cmp.mode === 'both'
              ? <button type="button" onClick={() => app.open(`${paths.leads()}?tab=hot`)}><b>{cmp.now.hot}</b><small>hot leads</small><small className="ma-pace">this week</small></button>
              : cmp.dialer
                ? <div><b>{cmp.now.booked}</b><small>booked from campaigns</small></div>
                : serve
                  ? <div><b>{prot}/{clients.length}</b><small>protected</small></div>
                  : <div><b>{dl.booked}</b><small>booked calls</small></div>}
            {cmp.dialer
              ? <button type="button" onClick={() => app.open(paths.dialer())}><b>{cmp.now.left}</b><small>Dialer hours left</small></button>
              : has('leads')
                ? <button type="button" onClick={() => app.open(paths.billing())}><b className="tp-money">{money(dailyTotal(bill.spend))}</b><small>a day on leads</small></button>
                : clientsOnly
                  ? <button type="button" onClick={() => app.goTab('clients')}><b>{needClients}</b><small>need attention</small></button>
                  : <div><b>{leads.filter(l => l.stage === 'sold').length}</b><small>sold</small></div>}
          </div>
        )}

      {/* P1002: the desktop Overview tiles the phone lacked */}
      {navKeys.has('leads') && <LeadMixTile />}
      <WeekStripTile />
      {serve && <BookTile />}
      <PastNews phone />
    </div>
  )
}
