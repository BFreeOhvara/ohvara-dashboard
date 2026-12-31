import { oldCallTo } from '../../lib/oldCall1281.js'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, PhoneCall } from 'lucide-react'
import { NextStep } from '../Own1245'
import { SavingLine } from '../Saving1240'
import { PastNews, TeamNews } from '../Announce1242'
import { GoLiveNote } from '../GoLive1135'
import { AddLeadsCard } from '../Products955'
import { FreshLeadsCard } from '../FreshLeads1119'
import { AllClear } from '../AllClear'
import Chart from '../Chart'
import { CampaignBody, StartCard } from '../Campaign1166'
import { useCampaign } from '../useCampaign1166'
import { useDeliveredPace } from '../useDeliveredPace'
import { useProducts } from '../useProducts'
import { rangeWords } from '../spendPlan'
import { Select } from '../Select'
import { Seg, useAccount } from '../kit'
import { useDialerSide } from '../data'
import { useTeamPage, useTeamTab } from '../useTeamPage'
import { useTeamPlace } from '../useDeals1282'
import { DealButton } from '../SubmitDeal1282'
import { agoText } from '../hotList1181'
import { ap } from '../../lib/team1120'
import { hours, usageOf } from '../../lib/dialer.js'
import { timeLabel } from '../leadLifecycle'
import { usePhone } from '../m/phone'
import { Dot } from './bits'
import { BoardCard } from './Board'
import { day, dollars, short } from './book.js'
import { callOf } from './callOf'
import { askToCall } from './callNow'
import Check from './Check'
import { leadGroups } from './leadCount'
import { KINDS, monthsOf } from './months.js'
import MyCalls from './MyCalls'
import { Asking, CallBtn, Group, Ringing, Row } from './people'
import { Btn, Card, Page, Stat } from './ui'
import { useCarriers, useInAgency } from './useAgency'
import { useBook } from './useBook'
import { boardOf, monday, useMySales, useTeamNow, withMine } from './useTeamNow'
import { useToday } from './useToday'
import { useWork } from './useWork'
import { CALL } from './where'
import Worked from './Worked'

// P1296 — Overview: the day's numbers on top, each filled with what it means, then how the leads are going beside the people to call right now, then
// who else needs them. It has everything 1293's had. On a phone the people to call come first.
const MOST = 4
const chev = <ChevronRight size={18} aria-hidden="true" className="nw-chev" />
export default function Overview() {
  const phone = usePhone(), today = useToday(), book = useBook(), w = useWork(today), team = useTeamTab(), { fresh, mode } = useCampaign(), start = mode === 'none' && today.leads.length === 0, date = new Date(`${book.today}T12:00:00Z`)
  const say = o => date.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' }), stats = <Stats key="stats" book={book} today={today} />, now = <Now key="now" today={today} book={book} w={w} bare={start} />
  return (
    <Page title={say({ weekday: 'long' })} n={say({ month: 'long', day: 'numeric' })} tabbed={false} className="nw-over" main={<DealButton className="tp-primary fx-accent nw-b" />}>
      <NextStep phone={phone} /><SavingLine phone={phone} /><TeamNews phone={phone} />
      {start && <StartCard phone={phone} />}
      {phone ? <>{now}{stats}<Leads today={today} /></> : <>{stats}<div className="nw-grid is-main"><Leads today={today} />{now}</div></>}
      <div className="nw-grid is-3">
        {team.show ? <TeamCards /> : <MemberBoard />}
        <Clients book={book} />
        {!team.show && <Later rows={today.later} />}
      </div>
      <div className="nw-grid is-3 is-last">
        {team.show && <Later rows={today.later} />}
        <Facts leader={team.show} />
        <GoLiveNote />{fresh ? <FreshLeadsCard /> : <AddLeadsCard compact />}
        <PastNews phone={phone} />
      </div>
      {w.ui}
    </Page>
  )
}

// Each number opens what's behind it. The check is what we expect, and says so.
function Stats({ book, today }) {
  const { week, before } = useMySales(), { data: d } = useDialerSide().useDialer(), me = useAccount(), next = book.days.find(x => x.on >= book.today), from = monday(book.today), at = l => l.apptAt?.slice(0, 10) || '', to = new Date(Date.parse(`${from}T12:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10)
  const booked = today.leads.filter(l => at(l) >= from && at(l) <= to), n = booked.filter(l => at(l) === book.today).length, more = week.ap - before.ap, wait = book.waiting.length
  const plan = !!d?.subscription && d.subscription.status !== 'ended', u = usageOf(d?.usage), left = Math.max(0, (d?.usage?.included || 0) - (d?.usage?.minutes || 0)), ends = d?.subscription?.period_end
  return (
    <div className="nw-stats" role="group" aria-label="Your numbers">
      <Stat color="green" title="Next pay day" to="/pay?view=pay" className={next ? 'has-check' : ''} fig={next ? dollars(next.n) : 'Nothing yet'} small={next ? `${day(next.on)}, expected` : 'A deal with a first payment date shows here'} data-week="pay">{next && <Check to={me.name} amount={dollars(next.n)} on={next.on} />}</Stat>
      <Stat color="green" title="Sold this week" to="/clients" fig={ap(week.ap)} small={week.sales ? `${week.sales} ${week.sales === 1 ? 'deal' : 'deals'}, ${more === 0 ? 'same as last week' : `${ap(Math.abs(more))} ${more > 0 ? 'more' : 'less'} than last`}` : `${ap(before.ap)} last week`} data-week="sold" />
      <Stat color="blue" title="Booked this week" to="/calendar" fig={booked.length} small={n ? `${n} today` : 'None today'} data-week="booked" />
      <Stat color="yellow" title="Not in force yet" to="/clients?show=waiting" fig={wait} small={wait === 1 ? 'client waiting' : 'clients waiting'} data-week="waiting" />
      {plan && <Stat color={u.level === 'over' ? 'red' : u.level === 'warn' ? 'yellow' : 'gray'} title="Dialer hours left" to={CALL} fig={hours(left)} small={`of ${hours(d.usage?.included || 0)}${ends ? `, resets ${new Date(String(ends).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}` : ''}`} data-week="hours" />}
    </div>
  )
}

// Who to call now, and how the last ones went.
function Now({ today, book, w, bare }) {
  const { call, result, later, rx } = today, empty = !call.length && !result.length
  if (empty && bare && !later.length && !book.needs.length) return null
  const all = (l, to, word) => l.length > MOST && <Link to={to} className="nw-more">See all {l.length} {word}</Link>
  return (
    <Card className="nw-now-c" aria-label="Right now">
      {empty && <div className="nw-clear"><AllClear title="Nobody’s waiting on you" line="People to call and calls to mark show here." /><Btn blue icon={PhoneCall} to={CALL} onClick={askToCall}>Call your leads</Btn></div>}
      {call.length > 0 && <><Group title="Call now" n={call.length} data-group="call">
        {call.slice(0, MOST).map(r => (r.kind === 'hot'
          ? <Row key={r.key} name={r.name} tone="hot" line={r.line} when={agoText(r.at)} onOpen={() => w.read(r.hot)} open={`Read ${r.name}’s text`} data-kind="hot"><CallBtn {...callOf(r, rx)} name={r.name} icon /></Row>
          : <Row key={r.key} to={`/leads/${r.id}`} name={r.name} tone={r.kind} when={r.kind === 'due' ? timeLabel(r.at) : null} line={[r.kind === 'due' ? (r.lead.followAt === r.at ? 'Follow-up call' : 'Booked') : r.line, r.kind !== 'asked' && r.place].filter(Boolean).join(', ')} data-kind={r.kind}>{r.kind === 'ringing' ? <Ringing /> : <CallBtn {...callOf(r, rx)} name={r.name} icon />}</Row>))}
      </Group>{all(call, '/leads', 'to call')}</>}
      {result.length > 0 && <><Group title="How did it go?" n={result.length} data-group="result">{result.slice(0, MOST).map(r => <Asking key={r.key} r={r} w={w} blue />)}</Group>{all(result, '/leads', 'to mark')}</>}
    </Card>
  )
}

function Later({ rows }) {
  return (
    <Card title="Later today" aside={<Link to="/calendar" className="nw-more">Calendar</Link>} data-group="later">
      {rows.length ? <ul className="nw-rows">{rows.slice(0, MOST).map(r => <Row key={r.key} to={r.old ? oldCallTo(r.old) : r.client ? `/clients/${r.id}` : `/leads/${r.id}`} name={r.name} tone={r.client ? 'blue' : r.lead?.followAt === r.at ? 'follow' : 'booked'} line={[r.line, r.place].filter(Boolean).join(', ')} when={timeLabel(r.at)} />)}</ul> : <p className="nw-quiet">Nothing else today.</p>}
    </Card>
  )
}

function Clients({ book }) {
  const { needs, checks } = book, n = needs.length + (checks.length ? 1 : 0), first = checks.slice(0, 2).map(c => c.who).join(', ')
  return (
    <Card title="Clients who need you" aside={<span className="nw-mini">{n}</span>} data-group="clients">
      {!n && <p className="nw-quiet">Every policy is where it should be.</p>}
      <ul className="nw-rows">
        {needs.slice(0, MOST - 1).map(r => <Row key={r.id} to={r.to} name={r.name} tone="needs" line={r.why} when={r.next.late && r.next.on ? short(r.next.on) : null}>{chev}</Row>)}
        {checks.length > 0 && <li className="nw-row is-ask"><Link to="/clients?show=needs" className="nw-cover" aria-label="Say if these payments went through" /><span className="tp-av nl-yellow" aria-hidden="true">{checks.length}</span><span className="nw-row-t"><b>Did {checks.length === 1 ? 'this payment' : 'these payments'} go through?</b><small>{first}{checks.length > 2 ? ` and ${checks.length - 2} more` : ''}</small></span><span className="nw-row-e">{chev}</span></li>}
      </ul>
      {needs.length > MOST - 1 && <Link to="/clients?show=needs" className="nw-more">See all {needs.length} clients</Link>}
    </Card>
  )
}

// An agent on a team: the top three and their own place.
function MemberBoard() {
  const { board } = useTeamPlace(), mine = useMySales()
  const rows = useMemo(() => (board ? boardOf(withMine(board.rows, mine), board.period) : []), [board, mine])
  return board ? <BoardCard rows={rows} period={board.period} to={`/team?period=${board.period}`} /> : null
}

// A Team Leader: the leaderboard, and who's off track. Every line opens that person.
function TeamCards() { const page = useTeamPage(); return page.data ? <TeamNow page={page} /> : null }
function TeamNow({ page }) {
  const t = useTeamNow(page, 'week')
  return <>
    <BoardCard rows={boardOf(t.everyone, 'week')} period="week" to="/team?tab=board&period=week" />
    <Card title="Off track" aside={<span className="nw-mini">{t.off.length} of {t.people.length}</span>} data-team-card>
      {t.off.length > 0 ? <ul className="nw-rows">{t.off.slice(0, 3).map(p => <Row key={p.id} to={`/team?person=${encodeURIComponent(p.id)}`} name={p.name} tone="off" line={p.reason} data-off={p.id}>{chev}</Row>)}</ul> : <p className="nw-quiet">Nobody’s off track.</p>}
      <Link to={t.off.length > 3 ? '/team?show=off' : '/team'} className="nw-more nw-foot">See everybody</Link>
    </Card>
  </>
}

// Small things to know, each one a line that opens it.
function Facts({ leader }) {
  const inside = useInAgency(), carriers = useCarriers()
  if (!inside && !leader) return null
  return (
    <Card title="Good to know">
      <ul className="nw-rows nw-facts">{inside && <MyCalls />}{inside && <Fact to="/carriers" label="Your carriers" k="carriers">{carriers.line}</Fact>}{leader && <LeaderFacts />}</ul>
    </Card>
  )
}
const Fact = ({ to, label, k, children, ...rest }) => <li className="nw-row"><Link to={to} className="nw-cover" aria-label={label} data-week={k} {...rest} /><span className="nw-row-t">{label}</span><b>{children}</b></li>
function LeaderFacts() { const page = useTeamPage(); return page.data ? <TheirFacts page={page} /> : null }
function TheirFacts({ page }) {
  const t = useTeamNow(page, 'week'), on = t.onCall
  return <>
    {on.length > 0 && <Fact to={`/team?person=${encodeURIComponent(on[0].agent_id)}`} label="On a call now">{on.length === 1 ? on[0].name : on.length}</Fact>}
    {t.house && <Fact to="/team?tab=recruit" label="New people who applied" data-recruits="">{t.rec.badge || 'None'}</Fact>}
  </>
}

// How the leads are going, one card: worked by month, what came in for what they spend, and calls and texts.
const WEEKS = [4, 8, 12], words = n => `Last ${n} weeks`, LINE = [{ key: 'v', label: 'Came in', color: 'var(--nl-blue)' }]
function Leads({ today }) {
  const { mode, weeks, days, now } = useCampaign(), { wk, dl, chart, last } = useDeliveredPace(), { has } = useProducts(), [pick, setPick] = useState('worked'), [span, setSpan] = useState(8), by = leadGroups(today), m = monthsOf(by)
  const past = (chart.past || []).slice(-span), byDay = (chart.past || []).length < 2, data = byDay ? (chart.days || []).map(([d, v, ahead]) => ({ name: d, full: d, v: ahead ? 0 : v })) : past.map(([d, v]) => ({ name: d, full: `Week of ${d}`, v }))
  const ways = [{ key: 'worked', label: 'Worked' }, has('leads') && { key: 'fresh', label: 'Came in' }, (mode === 'dialer' || mode === 'both') && { key: 'dialer', label: 'Calls and texts' }].filter(Boolean), view = ways.some(x => x.key === pick) ? pick : 'worked'
  if (!today.leads.length && ways.length === 1) return null
  return (
    <Card className="nw-leadcard" aria-label="How your leads are going">
      <header className="nw-lead-h">
        <div><h2>{{ worked: 'Leads worked', fresh: 'Leads that came in', dialer: 'Calls and texts' }[view]}</h2>
          {view === 'worked' && <><span className="nw-fig">{m.total}</span><p className="nw-mini"><span className={m.more >= 0 ? 'nw-up' : 'nw-down'}>{Math.abs(m.more)} {m.more >= 0 ? 'more' : 'fewer'}</span> vs the 8 months before</p></>}
          {view === 'fresh' && <><span className="nw-fig" aria-label={`${dl.total} came in this week`}>{dl.total}</span><p className="nw-mini">this week: {dl.booked} booked, {dl.live} live</p></>}</div>
        {ways.length > 1 && <Seg role="radiogroup" label="Show" className="nw-seg" value={view} onChange={setPick} options={ways} />}
      </header>
      {view === 'worked' && <><ul className="nw-leg" aria-label="Where your leads stand">{KINDS.map(([k, l, c]) => <li key={k}><Link to={`/leads?tab=${k}`} data-mix={k}><Dot color={c} />{l} <b className="tp-num">{by[k]}</b></Link></li>)}<li><Link to="/leads?tab=not_interested" data-mix="not_interested"><Dot color="orange" />Not interested <b className="tp-num">{by.not_interested}</b></Link></li></ul><Worked m={m} /></>}
      {view === 'fresh' && <div className="nw-chart">
        {!byDay && <Select label="Weeks shown" className="nw-sel" search={false} value={words(span)} onChange={v => setSpan(Number(v.match(/\d+/)[0]))} options={WEEKS.map(words)} />}
        <Chart kind="area" data={data} series={LINE} legend={false} height={230} className="nw-area" band={byDay ? null : { lo: wk.low, hi: wk.high }} label={`Leads that came in, by ${byDay ? 'day' : 'week'}: ${data.map(r => `${r.name} ${r.v}`).join(', ')}.`} />
        <p className="nw-hint">About {rangeWords(wk)} a week at your spend.{last ? ` Last week: ${last.replace(' · ', ', ')}.` : ''} <Link to="/leads?spend=1">Change your spend</Link></p>
      </div>}
      {view === 'dialer' && <CampaignBody weeks={weeks} days={days} now={now} />}
    </Card>
  )
}
