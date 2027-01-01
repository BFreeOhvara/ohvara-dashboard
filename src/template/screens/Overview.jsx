import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Clock, CalendarDays } from 'lucide-react'
import { rangeWords } from '../spendPlan'
import { useDeliveredPace } from '../useDeliveredPace'
import { countByStatus } from '../agentView'
import { useDataSource, useSampleOverview, useSampleClients, useSampleLeads, useSampleAppointments, useSampleNeeds, useSampleSettings, useWeek, AGENT_TZ, onAgentClock } from '../data'
import { dateOf } from '../../lib/callSlots'
import { clockNow } from '../leadLifecycle'
import { agentCallLook, evClass, minsOf } from '../cal958'
import { oldCallTo } from '../../lib/oldCall1281.js'
import { CallDrawer } from './Calendar'
import '../cal947.css'
import '../cal958.css'
import { Avatar } from '../kit'
import { AllClear } from '../AllClear'
import { CountUp } from '../motion'
import { AddLeadsCard } from '../Products955'
import { FreshLeadsCard } from '../FreshLeads1119'
import { GoLiveNote } from '../GoLive1135'
import { TeamNews, PastNews } from '../Announce1242'
import { WayOrStep } from '../Way1300'
import { SavingLine } from '../Saving1240'
import { useProducts } from '../useProducts'
import { NeedCard, NeedRows } from '../NeedsNow'
import { Drawer } from '../kit'
import '../p1173.css'
import '../p1180.css'
import { useNeedAction } from '../needAction'
import { laneOf, LANES } from '../stages'
import { clientStatusOf, clientStatus } from '../../lib/clientCheck.js'
import { useCheckSettings, todayFor } from '../checkSettings'
import { paths } from '../paths'
import '../p893.css'
import Chart from '../Chart'
import { Select } from '../Select'
import { CampaignBody, ModeSwitch, StartCard } from '../Campaign1166'
import { useCampaign } from '../useCampaign1166'
import { DealCard } from '../SubmitDeal1282'
import { BoardCard } from '../Board1282'
import { useDeals } from '../useDeals1282'

// P841: a little more page. Next up is the second colour-filled tile (the Booked blue); under the pair, a This week
// strip of the working week's calls (leads blue, clients yellow, as on Calendar); under Needs you, a Lead mix tile
// (one bar split by lane, Solvik's stage mix).
// P840: Solvik's Overview shape. Left two thirds: one dominant tile (this week's bookings against the budget
// range, with the weekly chart), under it Your book (the one colour-filled tile) and Next up. Right third: a
// full-height Needs you column of stage-coloured cards, 2-up, scrolling inside itself. The page head carries
// clients, booked this week and the weekly budget. Sample data only. P923: the hero is Delivered this week.
const apptTo = a => (a.old ? oldCallTo(a.old) : a.kind === 'client' ? paths.client(a.ref) : paths.lead(a.ref))
// P899: the agent's client statuses (lib/clientCheck.js); Closed clients are left out of the book.
const BOOK = [['working', 'Working'], ['needs_attention', 'Needs attention'], ['protected', 'Protected']]

function Tile({ className = '', i, title, sub, to, label, children, ...rest }) {
  return (
    <section className={`fx-tile ${className}`} style={{ '--i': i }} aria-label={title} {...rest}>
      <header className="fx-tile-h">
        <span className="tp-grow"><h2>{title}</h2>{sub && <p>{sub}</p>}</span>
        {to && <Link to={to} className="fx-open" aria-label={label || `Open ${title}`}><ArrowUpRight size={16} /></Link>}
      </header>
      {children}
    </section>
  )
}

// P1029: the Delivered chart shows FINISHED weeks only (never the week still running): one solid smooth line over the
// expected range band, ending at the last finished week. The corner filter picks how many (4, 8 or 12; 8 by default).
// The phone keeps its own Home; this is the desktop Overview only. Fewer finished weeks than asked: what there is.
// P1180: the to-dos card shows at most this many (2×2); more open the full list.
const TODOS_SHOWN = 4
const DL_SERIES = [{ key: 'v', label: 'Delivered', color: 'var(--ox-1)' }]
const WEEK_CHOICES = [4, 8, 12]
const weeksLabel = n => `Last ${n} weeks`
// P1175: under 2 finished weeks the chart is this week by day (never "starts after your first full week"): the days so
// far, 0 for the days ahead (the line drops and runs flat to Sunday). No weekly band: the range is a week's.
function DayChart({ days }) {
  const data = days.map(([d, v, ahead]) => ({ name: d, full: d, v: ahead ? 0 : v }))
  return (
    <Chart kind="area" data={data} series={DL_SERIES} legend={false} height={168} className="fx-dchart is-stretch"
      label={`Delivered per day this week: ${data.map(r => `${r.name} ${r.v}`).join(', ')}.`} />
  )
}
function BookedChart({ weeks, lo, hi }) {
  const data = weeks.map(([w, v]) => ({ name: w, full: `Week of ${w}`, v }))
  return (
    <Chart kind="area" data={data} series={DL_SERIES} legend={false} height={168} className="fx-dchart is-stretch" band={{ lo, hi }}
      label={`Delivered per week: ${weeks.map(([w, v]) => `${w} ${v}`).join(', ')}. Expected at your spend ${lo} to ${hi} a week.`} />
  )
}

// The protected share of the book as a ring.
function Ring({ value, of }) {
  const r = 52
  const len = 2 * Math.PI * r
  const pct = of ? value / of : 0
  return (
    <div className="fx-ring" role="img" aria-label={`${value} of ${of} clients protected`}>
      <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r={r} className="fx-ring-track" /><circle cx="60" cy="60" r={r} className="fx-ring-arc" transform="rotate(-90 60 60)" style={{ strokeDasharray: len, '--len': len, '--to': len * (1 - pct) }} /></svg>
      <span className="fx-ring-mid"><b className="tp-num">{Math.round(pct * 100)}%</b><small>protected</small></span>
    </div>
  )
}

// The working week, Mon to Fri, one column per day with its calls; today is marked. P893: all five days always show,
// a day with nothing booked keeps its (empty) box.
// P992: works like the Calendar. The week is the current one (Mon to Fri holding today, on the agent's clock, the same
// useWeek the Calendar reads); today carries the Calendar's "Today" pill. Every call keeps its place; its look is the
// Calendar's own (cal958 agentCallLook + evClass): blue lead, teal client, and once a lead's call has ended, the lead's
// result colour dimmed, or the "Mark result" dot while it's still to mark. It follows the lead's status live and
// re-checks the clock every minute. A call opens the Calendar's pop-up (CallDrawer).
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function useWeekCalls() {
  const week = useWeek()
  const { data: raw } = useSampleAppointments()
  const { data: settings } = useSampleSettings()
  const tz = settings.timeZone || AGENT_TZ
  return useMemo(() => {
    const events = raw.map(e => (e.iso ? { ...e, ...onAgentClock(e.iso, tz), on: dateOf(e.iso, tz) } : { ...e, on: week.isoOf(e.date) }))
    return week.days.map(([day, n]) => {
      const iso = week.isoOf(n)
      const list = events.filter(e => e.on === iso).sort((x, y) => (minsOf(x.time) ?? 0) - (minsOf(y.time) ?? 0))
      return { day, date: n, mon: MON[Number(iso.slice(5, 7)) - 1], iso, today: n === week.today, list }
    })
  }, [raw, tz, week])
}

function WeekStrip({ days, onPick }) {
  const { data: leads } = useSampleLeads()
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 60000); return () => clearInterval(t) }, [])
  const now = clockNow()
  return (
    <ol className="fx-wk" aria-label="Calls this week">
      {days.map(d => (
        <li key={d.iso} className={`${d.today ? 'is-today' : ''}${d.list.length ? '' : ' is-empty'}`.trim() || undefined}>
          <span className="fx-wk-d"><b>{d.day}</b><small>{d.mon} {d.date}</small>{d.today && <small className="fx-wk-today">Today</small>}<i className="tp-num">{d.list.length}</i></span>
          {d.list.map(e => {
            const look = agentCallLook(e, e.kind === 'lead' ? leads.find(l => l.id === e.ref) : null, now)
            return (
              <button key={e.id} type="button" className={`fx-wk-ev ${evClass(look)}`} onClick={() => onPick(e)}
                aria-label={`${e.time}, ${e.who}, ${e.label}${look.done ? ', done' : look.mark ? ', mark the result' : ''}`}>
                <small>{e.time}</small><b>{e.who.split(' ')[0]}</b>
                {look.mark && <i className="ev958-mark" title="Mark result" aria-hidden="true" />}
              </button>
            )
          })}
          {!d.list.length && <span className="fx-wk-none">Nothing booked</span>}
        </li>
      ))}
    </ol>
  )
}

// Every open lead in one bar, split by the agent's five statuses (P898: Booked, No show, Follow up, Not interested, Sold),
// with a count per status. Leads our team is still calling aren't a status; the tile's sub line counts them.
// P923: the board is what was delivered to the agent; leads the team is still trying aren't delivered yet.
const mixSub = by => {
  const open = LANES.reduce((t, l) => t + by[l.key], 0)
  return `${open} delivered lead${open === 1 ? '' : 's'} on your board${by.team ? ` · ${by.team} our team is still trying` : ''}`
}
function LeadMix({ leads }) {
  const by = countByStatus(leads)
  const rows = LANES.map(l => ({ ...l, n: by[l.key] }))
  const total = rows.reduce((t, r) => t + r.n, 0) || 1
  return (
    <>
      <div className="fx-mix" role="img" aria-label={rows.map(r => `${r.label} ${r.n}`).join(', ')}>
        {rows.filter(r => r.n).map(r => <i key={r.key} className={`is-${r.tone}`} style={{ flexGrow: r.n / total }} />)}
      </div>
      <ul className="fx-mix-key">
        {rows.map(r => <li key={r.key} className={`is-${r.tone}`}><span className="fx-keyi"><i aria-hidden="true" /><span>{r.label}</span><b className="tp-num">{r.n}</b></span></li>)}
      </ul>
    </>
  )
}

export default function Overview() {
  const { data: o } = useSampleOverview()
  const { data: all } = useSampleClients()
  const source = useDataSource()
  const checks = useCheckSettings()
  const checkDay = todayFor(source)
  const stOf = c => clientStatusOf(c, checkDay, checks)
  const clients = all.filter(c => stOf(c) !== 'closed')
  const { data: leads } = useSampleLeads()
  // P923: Delivered this week = booked appointments + live calls that reached the agent; the range and chart too.
  // P991: judged by pace while the week runs (Ahead of pace / On pace / Behind pace), by the full range once it closes.
  const { wk, dl, pace, last } = useDeliveredPace()
  const next = o.nextAppt
  // P843: the person's avatar takes their current stage colour (a client's stage, or a lead's lane).
  const toneOfAppt = a => (a.old ? 'teal' : a.kind === 'client' ? clientStatus(stOf(clients.find(c => c.id === a.ref))).tone : laneOf(leads.find(l => l.id === a.ref)).tone)
  const later = o.todayAppts.filter(a => a.id !== next?.id)
  const soon = o.upNext.filter(a => a.date > o.todayAppts[0]?.date).slice(0, 2)
  const nBy = k => clients.filter(c => stOf(c) === k).length
  const prot = nBy('protected')
  const chart = o.bookedChart
  const [span, setSpan] = useState(8)
  const finished = (chart.past || []).slice(-span)
  const byDay = (chart.past || []).length < 2
  // P910: Your to-dos (calls to mark, the monthly check), each with its action; live calls pinned above them.
  const { data: needs } = useSampleNeeds()
  const act = useNeedAction()
  const weekDays = useWeekCalls()
  const weekCalls = weekDays.reduce((n, d) => n + d.list.length, 0)
  const [call, setCall] = useState(null)
  // P1180: the card shows at most four to-dos (2×2), never a cut-off fifth; past four, See all (N) opens the full list.
  const [allNeeds, setAllNeeds] = useState(false)
  // P1126: the "Getting your leads live" card is gone from Overview (Settings › Your setup keeps the steps).
  // P955: the setup steps are the Leads setup: only with Leads. Without it, one small Add Leads card.
  const { has, serve } = useProducts()
  const cmp = useCampaign()
  const deals = useDeals(); const dealsLead = deals.on && cmp.mode === 'none' && (leads.length > 0 || deals.all.length > 0)
  const [pick, setView] = useState('fresh')
  const view = cmp.mode === 'dialer' ? 'dialer' : cmp.mode === 'both' ? pick : 'fresh'

  return (
    <>{/* P1245: one question or one next step, above the grid (every spot in it is named); gone when there's nothing to do. P1300: for somebody licensed who hasn't sold yet, the way to the first sale */}<WayOrStep />
    {/* P1282: Submit a deal and the leaderboard. In Get started's place once they have a lead or a deal, else on top */}
    {deals.on && !dealsLead && <div className="sd-top"><DealCard /><BoardCard /></div>}
    <div className="tp-page fx-page fx-ovl">
      {/* P1242: the team's announcement, one card on top until it's read or ends */}
      <SavingLine />{/* P1240 */}
      <TeamNews />
      <div className="fx-ovl-main">
        {/* P867 → P1173: the hero no longer fills the window; the top row is one fixed size (p1173.css) */}
        {/* P1166: the hero follows what the agent pays for: Fresh leads (Delivered this week), the Dialer + Text campaign
            (This week), both (one card, a switch), or nothing yet (Get started, never an empty zero chart) */}
        {/* P1173: every variant is one fixed size (p1173.css, Nate's Get started row); no fold-stretch, and while the
            Dialer / billing answers load a plain card the same size stands in, never another variant */}
        {cmp.mode === 'loading'
          ? <section className="fx-tile fx-ovl-hero is-loading" style={{ '--i': 0 }} aria-label="Loading" aria-busy="true" data-mode="loading" />
          : cmp.mode === 'none'
          ? dealsLead ? <div className="fx-ovl-hero sd-hero" data-mode="deals"><DealCard /><BoardCard /></div> : <StartCard i={0} className="fx-ovl-hero" />
          : (
            <Tile className="fx-ovl-hero" i={0} data-mode={cmp.mode} data-view={view}
              title={view === 'fresh' && cmp.mode === 'fresh' ? 'Delivered this week' : 'This week'}
              sub={view === 'fresh' ? `Your lead spend delivers about ${rangeWords(wk)} a week: booked calls and live calls` : 'Your Dialer + Text campaign'}
              to={view === 'fresh' ? paths.calendar() : `${paths.leads()}?tab=hot`} label={view === 'fresh' ? 'Open Calendar' : 'Open Hot leads & live transfers'}>
              {cmp.mode === 'both' && <ModeSwitch value={view} onChange={setView} />}
              {view === 'fresh'
                ? <>
            {/* P843: the number is the hero; the range already sits in the subtitle, so the side line only says what it is */}
            <div className="fx-chart-head fx-bk-head">
              <b className="tp-num fx-bk-num" aria-label={`${dl.total} delivered: ${dl.booked} booked, ${dl.live} live calls`}><CountUp value={dl.total} /></b>
              <span className="fx-bk-side"><b>Delivered</b><small className="fx-dl-split"><span className="tp-num">{dl.booked}</span> booked · <span className="tp-num">{dl.live}</span> live call{dl.live === 1 ? '' : 's'}</small>{last && <small className="fx-dl-last">{last}</small>}<i className={`fx-delta is-${pace.tone}`}>{pace.word}</i></span>
            </div>
            {byDay
              ? <>
            <div className="fx-key" data-by="days"><span><i className="is-line" />Delivered per day, this week</span></div>
            <DayChart days={chart.days || []} />
              </>
              : <>
            <div className="fx-key" data-by="weeks">
              <span><i className="is-line" />Delivered per week</span>
              <span><i className="is-dash" />Expected at your spend</span>
              <span className="fx-key-range"><Select label="Weeks shown" className="fx-wkf" value={weeksLabel(span)} onChange={v => setSpan(Number(v.match(/\d+/)[0]))} options={WEEK_CHOICES.map(weeksLabel)} /></span>
            </div>
            <BookedChart weeks={finished} lo={wk.low} hi={wk.high} />
              </>}
                </>
                : <CampaignBody weeks={cmp.weeks} days={cmp.days} now={cmp.now} />}
            </Tile>
          )}

        <div className={`fx-ovl-pair${serve ? '' : ' is-one'}`}>
          {serve && <Tile className="fx-ovl-book is-fill is-green" i={1} title="Your book" sub={`${clients.length} clients`} to={paths.clients()} label="Open Clients">
            <Ring value={prot} of={clients.length} />
            <ul className="fx-ringstats">
              {BOOK.map(([k, label]) => <li key={k}><span className="fx-stat"><small>{label}</small><b className="tp-num">{nBy(k)}</b></span></li>)}
            </ul>
          </Tile>}

          <Tile className="fx-ovl-next is-fill is-blue" i={2} title="Next up" sub={next ? `${next.label}, ${next.inText}` : 'Nothing else on today'} to={next ? apptTo(next) : paths.calendar()} label={next ? `Open ${next.who}` : 'Open Calendar'}>
            {next ? (
              <>
                <b className="fx-huge">{next.time.replace(/ (AM|PM)/, '')}<small>{next.time.slice(-2)}</small></b>
                <span className="fx-next-who"><Avatar name={next.who} tone={toneOfAppt(next)} /><span><b>{next.who}</b><small>{next.label} · today</small></span></span>
                <div className="tp-row tp-wrap fx-next-acts">
                  <Link to={paths.calendar()} className="tp-primary sm fx-accent"><CalendarDays size={14} />Calendar</Link>
                </div>
              </>
            ) : <p className="fx-calm">The team books new appointments inside your hours.</p>}
            <ul className="fx-later">
              {later.map(a => <li key={a.id}><span className="fx-chipi"><Clock size={13} aria-hidden="true" />{a.time}<b>{a.who}</b></span></li>)}
              {soon.map(a => <li key={a.id}><span className="fx-chipi"><CalendarDays size={13} aria-hidden="true" />{a.day} {a.time}<b>{a.who}</b></span></li>)}
            </ul>
          </Tile>
        </div>
      </div>

      <div className="fx-ovl-side">
        <AddLeadsCard />
        {/* P1119: what the agent's lead spend brought in, 7 or 30 days (real data only) */}
        {/* P1135: the go-live line (lib/liveDay.js) until the first live day */}
        {has('leads') && <GoLiveNote i={3} />}
        {has('leads') && <FreshLeadsCard i={3} />}
        {/* P917: no live-call cards here; a live call waiting for its result is a to-do (and pinned on Leads) */}
        {/* P1180 (was P1175's scroll): at most four to-dos, no inner scroll; See all (N) past four. The card keeps P1173's size. */}
        <section className={`fx-tile fx-ovl-needs ${needs.now.length ? 'is-deep' : 'is-clear'}`} style={{ '--i': 4 }} aria-label="Your to-dos">
          <div className="fx-ovl-needs-in">
            <header className="fx-tile-h">
              <span className="tp-grow"><h2>Your to-dos</h2><p>{needs.now.length ? `${needs.now.length} for you` : 'Nothing waiting'}</p></span>
              {has('leads') && <Link to={paths.leads()} className="fx-open" aria-label="Open Leads"><ArrowUpRight size={16} /></Link>}
            </header>
            {needs.now.length > 0
              ? <div className="fx-ncards" data-max="4">{needs.now.slice(0, TODOS_SHOWN).map((r, i) => <NeedCard key={r.id} item={r} i={i} onAct={act} />)}</div>
              : <AllClear line="Leads to call back, results to mark and anything else waiting on you." />}
            {needs.now.length > TODOS_SHOWN && <button type="button" className="tp-btn ov-ghost sm fx-ovl-seeall" onClick={() => setAllNeeds(true)}>See all ({needs.now.length})</button>}
          </div>
        </section>
        <Drawer open={allNeeds} onClose={() => setAllNeeds(false)} title="Your to-dos" sub={`${needs.now.length} for you`}>
          <NeedRows items={needs.now} onAct={item => { setAllNeeds(false); act(item) }} />
        </Drawer>

        <Tile className="fx-ovl-mix" i={5} title="Lead mix" sub={mixSub(countByStatus(leads))} to={paths.leads()} label="Open Leads">
          <LeadMix leads={leads} />
        </Tile>
      </div>

      <Tile className="fx-ovl-week" i={6} title="This week" sub={`${weekCalls} calls, Mon to Fri`} to={paths.calendar()} label="Open Calendar">
        <WeekStrip days={weekDays} onPick={setCall} />
      </Tile>
      <CallDrawer open={call} onClose={() => setCall(null)} />
      <PastNews />
    </div></>
  )
}
