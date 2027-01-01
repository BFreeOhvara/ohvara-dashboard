import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CalendarClock, ChevronRight, CircleHelp, FileSignature, PhoneCall, TrendingUp, Trophy, UserPlus, UsersRound } from 'lucide-react'
import { oldCallTo } from '../../lib/oldCall1281.js'
import { DEFAULT_TIMEZONE } from '../../lib/timezones.js'
import { NextStep } from '../Own1245'
import EternaFix from '../Packet1301'
import { useWay } from '../useWay1300'
import { SavingLine } from '../Saving1240'
import { PastNews, TeamNews } from '../Announce1242'
import { GoLiveNote } from '../GoLive1135'
import { AddLeadsCard } from '../Products955'
import { AllClear } from '../AllClear'
import Chart from '../Chart'
import { CampaignBody, StartCard } from '../Campaign1166'
import { clockParts, useTick } from '../clockTime'
import { useCampaign } from '../useCampaign1166'
import { useDeliveredPace } from '../useDeliveredPace'
import { useLiveSwitch } from '../liveSwitch'
import { usePayOn } from '../usePay1243'
import { useProducts } from '../useProducts'
import { rangeWords } from '../spendPlan'
import { Select } from '../Select'
import { Drawer, Seg, useAccount } from '../kit'
import { useSampleSettings } from '../data'
import { useTeamPage, useTeamTab } from '../useTeamPage'
import { useDeals, useTeamPlace } from '../useDeals1282'
import { agoText, transfersToday } from '../hotList1181'
import { ap } from '../../lib/team1120'
import { timeLabel } from '../leadLifecycle'
import { usePhone } from '../m/phone'
import { CALLS } from './agency.js'
import { Dot } from './bits'
import { BoardRows } from './Board'
import Bars from './Bars'
import { day, dollars, short } from './book.js'
import { callOf } from './callOf'
import { askToCall } from './callNow'
import FirstSale from './FirstSale'
import { useStarting } from './useStarting'
import { leadGroups } from './leadCount'
import { KINDS, monthsOf } from './months.js'
import { Asking, CallBtn, Group, Ringing, Row } from './people'
import { placeWords } from './place'
import { soonOf } from './today'
import { Btn, Card, Count, Deep, Page, Stat } from './ui'
import { useCarriers, useInAgency } from './useAgency'
import { useBook } from './useBook'
import { boardOf, monday, useMySales, useTeamNow, withMine } from './useTeamNow'
import { useToday } from './useToday'
import { useWork } from './useWork'
import { CALL, CALLS_LOG, CARRIERS } from './where'
import Worked from './Worked'

// P1298 — Overview: three numbers (the next pay day is the blue one), then what needs them beside what they sold. P1299: Submit a deal is on what they sold,
// and that card says what's next. Everything else is one tap deeper: later today, who isn't in force yet, how the leads are going, the leaderboard or the team. Somebody who hasn't sold yet sees their way
// to the first sale instead (FirstSale.jsx). P1301: when Eterna wants something fixed from somebody who sells already, that's on top (?way=sells).
const MOST = 5
const chev = <ChevronRight size={18} aria-hidden="true" className="nw-chev" />
const greet = h => (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening')

export default function Overview() {
  const phone = usePhone(), me = useAccount(), today = useToday(), book = useBook(), w = useWork(today), team = useTeamTab(), { fresh, mode } = useCampaign(), { data: s } = useSampleSettings(), tz = s?.timeZone || DEFAULT_TIMEZONE
  const way = useWay(), starting = useStarting(book), start = !starting && mode === 'none' && today.leads.length === 0, first = me.name.split(' ')[0], date = new Date(`${book.today}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }), hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }))
  return (
    <Page title={starting ? `Welcome, ${first}` : `${greet(hour)}, ${first}`} sub={date} className="nw-over" tools={<Clock tz={tz} />}>
      {!starting && way.data?.fix && <div className="r46"><EternaFix w={way} phone={phone} /></div>}<NextStep phone={phone} /><SavingLine phone={phone} />
      {starting ? <FirstSale /> : <>
        {start && <StartCard phone={phone} />}
        <Numbers book={book} today={today} team={team} />
        <div className="nw-grid is-over"><Needs today={today} book={book} w={w} leader={team.show} /><Sold book={book} /></div>
        <More today={today} book={book} leader={team.show} />
      </>}
      <TeamNews phone={phone} />
      <GoLiveNote />{!fresh && !starting && <AddLeadsCard compact />}
      <PastNews phone={phone} />
      {w.ui}
    </Page>
  )
}

function Clock({ tz }) {
  const c = clockParts(useTick(1000), tz)
  return <time className="nw-clock" title={c.zone} aria-label={`${c.hm} ${c.ampm}`}><span aria-hidden="true">{c.hm}<i>:{c.s}</i> <small>{c.ampm}</small></span></time>
}

// Three numbers, each with one way on. The pay day is what we expect, and says so. Without a team it starts with the next call.
function Numbers({ book, today, team }) {
  const { week, before } = useMySales(), { board } = useTeamPlace(), mine = useMySales(), pay = usePayOn(), inside = useInAgency(), { has } = useProducts(), sw = useLiveSwitch(), { dl } = useDeliveredPace(), deal = useDeals(), alone = !team.visible
  const next = book.days.find(x => x.on >= book.today), from = monday(book.today), at = l => l.apptAt?.slice(0, 10) || '', to = new Date(Date.parse(`${from}T12:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10)
  const booked = today.leads.filter(l => at(l) >= from && at(l) <= to), soon = useNextCall(today), more = week.ap - before.ap, live = transfersToday(today.leads), names = next?.rows.map(r => r.name) || []
  const rows = useMemo(() => (board ? boardOf(withMine(board.rows, mine), board.period) : []), [board, mine]), place = placeWords(rows, board?.period)
  const deals = week.sales ? `${week.sales} ${week.sales === 1 ? 'deal' : 'deals'}. ` : '', than = more < 0 ? `${ap(-more)} more and you pass last week.` : more > 0 ? `${ap(more)} more than last week.` : week.sales ? 'Same as last week.' : 'Your first deal of the week goes here.' // what's next, never what's missing
  return (
    <div className="nw-three" role="group" aria-label="Your numbers" data-pieces="">
      {alone || !pay
        ? <Stat one title="Next call" fig={soon ? soonOf(soon.at).replace(/^Today, /, '') : 'Nobody booked'} small={soon ? soon.name : 'Booked calls show here'} go={soon ? 'See who it is' : 'Call your leads'} to={soon ? soon.to : CALL} onClick={soon ? undefined : askToCall} data-week="next" />
        : <Stat one title="Next pay day" fig={next ? <Count k="pay" value={next.n} format={dollars} /> : 'Nothing yet'} small={next ? `${day(next.on)}, for ${names[0]}${names.length > 1 ? ` and ${names.length - 1} more` : ''}. It’s what we expect` : 'A deal with a first payment date shows here'} go="See your pay" to="/pay?view=pay" data-week="pay" />}
      <Stat title="Sold this week" fig={<Count k="sold" value={week.ap} format={ap} />} small={`${deals}${place || than}`} {...(deal.on ? { go: 'Submit a deal', onGo: () => deal.store.open(), act: 'deal' } : { go: alone ? 'See your clients' : 'Leaderboard', to: alone ? '/clients' : team.show ? '/team?tab=board&period=week' : `/team?period=${board?.period || 'week'}` })} data-week="sold" />
      {inside ? <Stat title="Live calls today" fig={<><Count k="live" value={CALLS.taken} /> of {CALLS.cap}</>} small={`${CALLS.left} left. ${sw.on ? 'Live transfers are on' : 'Live transfers are off'}`} go="See who called" to={CALLS_LOG} data-week="calls" />
        : has('leads') && alone ? <Stat title="New leads this week" fig={<Count k="new" value={dl.total} />} small={`${dl.booked} booked, ${dl.live} live`} go="See your leads" to="/leads" data-week="new" />
        : has('leads') ? <Stat title="Live calls today" fig={<><Count k="live" value={live.answered} /> of {live.total}</>} small={sw.on ? 'answered. Live transfers are on' : 'answered. Live transfers are off'} go="See who called" to="/leads?live=1" data-week="calls" />
        : <Stat title="Booked this week" fig={<Count k="booked" value={booked.length} />} small={booked.filter(l => at(l) === book.today).length ? `${booked.filter(l => at(l) === book.today).length} today` : 'None today'} go="See your calendar" to="/calendar" data-week="booked" />}
    </div>
  )
}
// The next thing on their calendar, today or after.
function useNextCall({ later, leads }) {
  if (later[0]) return { ...later[0], to: later[0].client ? `/clients/${later[0].id}` : `/leads/${later[0].id}` }
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }), l = leads.filter(x => (x.apptAt || '') > `${day}T24`).sort((a, b) => a.apptAt.localeCompare(b.apptAt))[0]
  return l ? { at: l.apptAt, name: `${l.first_name} ${l.last_name}`, to: `/leads/${l.id}` } : null
}

// One list, in the order they'd do it: who to call now, how the last ones went, then clients, contracts and the team. The whole list is a sheet.
function Needs({ today, book, w, leader }) {
  const { call, result, rx } = today, [all, setAll] = useState(false), page = useTeamPage(), inside = useInAgency(), carriers = useCarriers()
  const groups = [
    ['call', 'Call now', call.map(r => (r.kind === 'hot'
      ? <Row key={r.key} name={r.name} tone="hot" line={r.line} when={agoText(r.at)} onOpen={() => w.read(r.hot)} open={`Read ${r.name}’s text`} data-kind="hot"><CallBtn {...callOf(r, rx)} name={r.name} icon /></Row>
      : <Row key={r.key} to={`/leads/${r.id}`} name={r.name} tone={r.kind} when={r.kind === 'due' ? timeLabel(r.at) : null} line={[r.kind === 'due' ? (r.lead.followAt === r.at ? 'Follow-up call' : 'Booked') : r.line, r.kind !== 'asked' && r.place].filter(Boolean).join(', ')} data-kind={r.kind}>{r.kind === 'ringing' ? <Ringing /> : <CallBtn {...callOf(r, rx)} name={r.name} icon />}</Row>))],
    ['result', 'How did it go?', result.map(r => <Asking key={r.key} r={r} w={w} line={`${r.line}. How did it go?`} />)],
    ['clients', 'Clients', [
      ...book.needs.map(r => <Row key={r.id} to={r.to} name={r.name} tone="needs" line={r.why} when={r.next.late && r.next.on ? short(r.next.on) : null} data-kind="client">{chev}</Row>),
      ...(book.checks.length ? [<Thing key="checks" to="/clients?show=needs" icon={CircleHelp} title={`Did ${book.checks.length === 1 ? 'this payment' : 'these payments'} go through?`} line={`${book.checks.slice(0, 2).map(c => c.who).join(', ')}${book.checks.length > 2 ? ` and ${book.checks.length - 2} more` : ''}`} />] : []),
    ]],
    ['carriers', 'Contracts', inside ? carriers.you.map(c => <Thing key={c.name} to={CARRIERS} icon={FileSignature} title={c.name} line={c.line} />) : []],
  ]
  return leader && page.data ? <LeaderNeeds page={page} groups={groups} all={all} setAll={setAll} /> : <NeedsCard groups={groups} all={all} setAll={setAll} />
}
function LeaderNeeds({ page, groups, ...rest }) {
  const t = useTeamNow(page, 'week'), n = t.house ? t.rec.badge || 0 : 0
  return <NeedsCard {...rest} groups={[...groups, ['team', 'Your team', [
    ...(n ? [<Thing key="rec" to="/team?tab=recruit" icon={UserPlus} title={`${n} new ${n === 1 ? 'person' : 'people'} applied`} line="Say yes or no on Recruiting" data-recruits="" />] : []),
    ...t.off.map(p => <Row key={p.id} to={`/team?person=${encodeURIComponent(p.id)}`} name={p.name} tone="off" line={p.reason} data-off={p.id}>{chev}</Row>),
  ]]]} />
}
function NeedsCard({ groups, all, setAll }) {
  const full = groups.filter(g => g[2].length), rows = full.flatMap(g => g[2]), n = rows.length
  // Two kinds at least on the page: never five calls in a row with a client's missed payment out of sight.
  const top = n <= MOST || full.length < 2 ? rows.slice(0, MOST) : [...full[0][2].slice(0, MOST - Math.min(full.length - 1, 2)), ...full.slice(1).map(g => g[2][0]), ...full[0][2].slice(MOST - Math.min(full.length - 1, 2)), ...full.slice(1).flatMap(g => g[2].slice(1))].slice(0, MOST)
  const shown = rows.filter(r => top.includes(r))
  return (
    <Card title="Needs you" aside={n > 0 && <span className="nw-mini">{n}</span>} className="nw-needs" data-group="needs">
      {!n ? <div className="nw-clear"><AllClear title="Nobody’s waiting on you" line="People to call and calls to mark show here." /><Btn icon={PhoneCall} to={CALL} onClick={askToCall}>Call your leads</Btn></div> : <ul className="nw-rows">{shown}</ul>}
      {n > shown.length && <button type="button" className="nw-more nw-foot" aria-haspopup="dialog" onClick={() => setAll(true)} data-needs-all>See all {n}</button>}
      <Drawer open={all} onClose={() => setAll(false)} title="Needs you" sub={`${n} ${n === 1 ? 'thing' : 'things'}, in the order to do them`}><div className="nw-stack">{full.map(([k, t, list]) => <Group key={k} title={t} n={list.length} data-group={k}>{list}</Group>)}</div></Drawer>
    </Card>
  )
}
const Thing = ({ to, icon: Icon, title, line, ...rest }) => <li className="nw-row is-ask" {...rest}><Link to={to} className="nw-cover" aria-label={title} /><span className="tp-av" aria-hidden="true"><Icon size={18} /></span><span className="nw-row-t"><b>{title}</b><small>{line}</small></span><span className="nw-row-e">{chev}</span></li>

// What they sold, by month: the last seven, this one in blue.
function Sold({ book }) {
  const months = useMemo(() => {
    const [y, m] = book.today.split('-').map(Number)
    return Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.UTC(y, m - 7 + i, 1)), key = d.toISOString().slice(0, 7), l = book.rows.filter(r => !r.mine && r.sold?.startsWith(key)); return { key, name: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }), n: l.length, v: l.reduce((t, r) => t + (Number(r.ap) || 0), 0) } })
  }, [book.rows, book.today]), sum = months.reduce((t, x) => t + x.v, 0)
  return (
    <Card title="What you sold" aside={<span className="nw-mini">Last 7 months</span>} className="nw-sold">
      <span className="nw-fig"><Count k="year" value={sum} format={ap} /></span>
      <Bars rows={months} say={x => `${ap(x.v)}, ${x.n} ${x.n === 1 ? 'deal' : 'deals'}`} label="What you sold by month" />
    </Card>
  )
}

// One tap deeper, each a sheet over the page or the page that has it all.
function More({ today, book, leader }) {
  const [open, setOpen] = useState(new URLSearchParams(useLocation().search).get('open')), deals = useDeals(), place = useTeamPlace(), mine = useMySales(), { has } = useProducts(), { mode } = useCampaign(), page = useTeamPage(), shut = () => setOpen(null)
  const rows = useMemo(() => (place.board ? boardOf(withMine(place.board.rows, mine), place.board.period) : []), [place.board, mine]), { later } = today, wait = book.waiting.length, appr = deals.waiting.length, me = rows.find(r => r.you), leads = today.leads.length > 0 || has('leads') || mode === 'dialer' || mode === 'both'
  return <>
    <Deep label="More on today" rows={[
      { k: 'later', icon: CalendarClock, label: 'Later today', line: later.length ? `${timeLabel(later[0].at)}, ${later[0].name}` : 'Nothing else today', onClick: () => setOpen('later') },
      { k: 'waiting', icon: FileSignature, label: 'Not in force yet', line: `${wait} ${wait === 1 ? 'client' : 'clients'}${appr ? `, ${appr} to be approved` : ''}`, to: '/clients?show=waiting' },
      leads && { k: 'leads', icon: TrendingUp, label: 'How your leads go', line: 'Worked, came in, calls and texts', onClick: () => setOpen('leads') },
      leader ? page.data && { k: 'team', icon: UsersRound, label: 'Your team', line: 'Who’s ahead, off track, on a call', onClick: () => setOpen('team') } : place.board && { k: 'board', icon: Trophy, label: 'Leaderboard', line: me ? `You’re number ${me.rank}` : 'Who’s ahead', onClick: () => setOpen('board') },
    ]} />
    <Drawer open={open === 'later'} onClose={shut} title="Later today" footer={<Btn to="/calendar">Open your calendar</Btn>}>
      {later.length ? <ul className="nw-rows" data-group="later">{later.map(r => <Row key={r.key} to={r.old ? oldCallTo(r.old) : r.client ? `/clients/${r.id}` : `/leads/${r.id}`} name={r.name} tone={r.client ? 'blue' : r.lead?.followAt === r.at ? 'follow' : 'booked'} line={[r.line, r.place].filter(Boolean).join(', ')} when={timeLabel(r.at)} />)}</ul> : <p className="nw-quiet">Nothing else today.</p>}
    </Drawer>
    <Drawer open={open === 'leads'} onClose={shut} title="How your leads go"><Leads today={today} /></Drawer>
    <Drawer open={open === 'board'} onClose={shut} title="Leaderboard" sub={placeWords(rows, place.board?.period)} footer={<Btn to={`/team?period=${place.board?.period || 'week'}`}>See everybody</Btn>}><BoardRows rows={rows} few /></Drawer>
    {leader && page.data && <TeamSheet page={page} open={open === 'team'} onClose={shut} />}
  </>
}
// A Team Leader: who's ahead, who's off track, who's on a call. Every line opens that person.
function TeamSheet({ page, open, onClose }) {
  const t = useTeamNow(page, 'week'), on = t.onCall, rows = boardOf(t.everyone, 'week')
  return (
    <Drawer open={open} onClose={onClose} title="Your team" sub="This week" footer={<Btn to="/team">Open Team</Btn>}>
      <div className="nw-stack">
        {on.length > 0 && <Group title="On a call now" n={on.length}>{on.map(a => <Row key={a.agent_id} to={`/team?person=${encodeURIComponent(a.agent_id)}`} name={a.name} tone="live" line="On a call">{chev}</Row>)}</Group>}
        <Group title="Off track" n={t.off.length} data-team-card>{t.off.length ? t.off.map(p => <Row key={p.id} to={`/team?person=${encodeURIComponent(p.id)}`} name={p.name} tone="off" line={p.reason} data-off={p.id}>{chev}</Row>) : <li className="nw-quiet">Nobody’s off track.</li>}</Group>
        <section><h3 className="nw-kick">Leaderboard</h3><BoardRows rows={rows} few /><Link to="/team?tab=board&period=week" className="nw-more">See everybody</Link></section>
      </div>
    </Drawer>
  )
}

// How the leads are going: worked by month, what came in for what they spend, and calls and texts.
const WEEKS = [4, 8, 12], words = n => `Last ${n} weeks`, LINE = [{ key: 'v', label: 'Came in', color: 'var(--nl-blue)' }]
function Leads({ today }) {
  const { mode, weeks, days, now } = useCampaign(), { wk, dl, chart, last } = useDeliveredPace(), { has } = useProducts(), [pick, setPick] = useState('worked'), [span, setSpan] = useState(8), by = leadGroups(today), m = monthsOf(by)
  const past = (chart.past || []).slice(-span), byDay = (chart.past || []).length < 2, data = byDay ? (chart.days || []).map(([d, v, ahead]) => ({ name: d, full: d, v: ahead ? 0 : v })) : past.map(([d, v]) => ({ name: d, full: `Week of ${d}`, v }))
  const ways = [today.leads.length > 0 && { key: 'worked', label: 'Worked' }, has('leads') && { key: 'fresh', label: 'Came in' }, (mode === 'dialer' || mode === 'both') && { key: 'dialer', label: 'Calls and texts' }].filter(Boolean), view = ways.some(x => x.key === pick) ? pick : ways[0]?.key
  if (!view) return null
  return (
    <div className="nw-leadcard">
      {ways.length > 1 && <Seg role="radiogroup" label="Show" className="nw-seg" value={view} onChange={setPick} options={ways} />}
      {view === 'worked' && <><span className="nw-fig">{m.total}</span><p className="nw-quiet"><span className={m.more >= 0 ? 'nw-up' : 'nw-down'}>{Math.abs(m.more)} {m.more >= 0 ? 'more' : 'fewer'}</span> than the 8 months before</p>
        <Worked m={m} /><ul className="nw-leg" aria-label="Where your leads stand">{KINDS.map(([k, l, c]) => <li key={k}><Link to={`/leads?tab=${k}`} data-mix={k}><Dot color={c} />{l} <b className="tp-num">{by[k]}</b></Link></li>)}<li><Link to="/leads?tab=not_interested" data-mix="not_interested"><Dot color="gray" />Not interested <b className="tp-num">{by.not_interested}</b></Link></li></ul></>}
      {view === 'fresh' && <><span className="nw-fig" aria-label={`${dl.total} came in this week`}>{dl.total}</span><p className="nw-quiet">this week: {dl.booked} booked, {dl.live} live</p><div className="nw-chart">
        {!byDay && <Select label="Weeks shown" className="nw-sel" search={false} value={words(span)} onChange={v => setSpan(Number(v.match(/\d+/)[0]))} options={WEEKS.map(words)} />}
        <Chart kind="area" data={data} series={LINE} legend={false} height={230} className="nw-area" band={byDay ? null : { lo: wk.low, hi: wk.high }} label={`Leads that came in, by ${byDay ? 'day' : 'week'}: ${data.map(r => `${r.name} ${r.v}`).join(', ')}.`} />
        <p className="nw-hint">About {rangeWords(wk)} a week at your spend.{last ? ` Last week: ${last.replace(' · ', ', ')}.` : ''} <Link to="/leads?spend=1">Change your spend</Link></p>
      </div></>}
      {view === 'dialer' && <CampaignBody weeks={weeks} days={days} now={now} />}
    </div>
  )
}
