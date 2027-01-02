import { useMemo, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowRight, CircleHelp, FilePenLine, FileSignature, Footprints, LifeBuoy, ListPlus, Phone, PhoneCall, PhoneIncoming, Trophy, UserPlus, WalletCards } from 'lucide-react'
import { oldCallTo } from '../../lib/oldCall1281.js'
import { fixWords } from '../../lib/packet1301.js'
import { apOf, policies, splitMine } from '../../lib/saving1240.js'
import { DEFAULT_TIMEZONE } from '../../lib/timezones.js'
import { NextStep } from '../Own1245'
import EternaFix from '../Packet1301'
import { useWay } from '../useWay1300'
import { useMyStep } from '../useMyStep1245'
import { useMySaving } from '../useSaving1240'
import { TeamNews, useNews } from '../Announce1242'
import { isContest, isOver } from '../../lib/announce1242.js'
import { AddLeadsCard } from '../Products955'
import { AllClear } from '../AllClear'
import { StartCard } from '../Campaign1166'
import { clockParts, useTick } from '../clockTime'
import { useCampaign } from '../useCampaign1166'
import { useDeliveredPace } from '../useDeliveredPace'
import { useLiveSwitch } from '../liveSwitch'
import { usePayOn } from '../usePay1243'
import { useProducts } from '../useProducts'
import { useFreshOpen } from '../useFreshOpen'
import { Drawer, useAccount } from '../kit'
import { useSampleSettings } from '../data'
import { useTeamPage, useTeamTab } from '../useTeamPage'
import { useDeals, useTeamPlace } from '../useDeals1282'
import { agoText, transfersToday } from '../hotList1181'
import { ap, periodWord } from '../../lib/team1120'
import { timeLabel } from '../leadLifecycle'
import { usePhone } from '../m/phone'
import { CALLS, CONTEST } from './agency.js'
import { BoardRows } from './Board'
import Bars from './Bars'
import { day, dollars } from './book.js'
import { ClientDo } from './ClientDo'
import { callOf } from './callOf'
import { askToCall } from './callNow'
import FirstSale from './FirstSale'
import NewsLine from './NewsLine'
import { useStarting } from './useStarting'
import { Asking, CallBtn, Group, Opens, Row, Thing } from './people'
import { placeWords } from './place'
import { soonOf } from './today'
import { Btn, Card, Count, Page, Stat } from './ui'
import { useCarriers, useInAgency } from './useAgency'
import { useBook } from './useBook'
import { boardOf, monday, useMySales, useTeamNow, withMine } from './useTeamNow'
import { useToday } from './useToday'
import { useWork } from './useWork'
import { CALL, CALLS_LOG, CARRIERS } from './where'

// P1302 — Overview, the same way down as every page: who and when (the date, the clock, the newest thing to know), three numbers, then what to do first next
// to what they sold, then later today next to the team. Everything that asks for something is a row in Do these first, with one button that says what it
// does. Who isn't in force yet is on Clients, and how the leads go is on Leads. Somebody who hasn't sold yet sees their way to the first sale instead
// (FirstSale.jsx).
const MOST = 5
const greet = h => (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening')
const GONE = { leads: '/leads?open=go', team: '/team?tab=board&period=week', board: '/team' }   // what was one tap deeper here

export default function Overview() {
  const phone = usePhone(), me = useAccount(), today = useToday(), book = useBook(), w = useWork(today), team = useTeamTab(), { mode } = useCampaign(), { data: s } = useSampleSettings(), tz = s?.timeZone || DEFAULT_TIMEZONE, deep = new URLSearchParams(useLocation().search).get('open')
  const starting = useStarting(book), start = !starting && mode === 'none' && today.leads.length === 0, first = me.name.split(' ')[0], date = new Date(`${book.today}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }), hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }))
  if (GONE[deep]) return <Navigate to={GONE[deep]} replace />
  return (
    <Page title={starting ? `Welcome, ${first}` : `${greet(hour)}, ${first}`} className="nw-over"
      under={<><div className="nw-now"><span>{date}</span><Clock tz={tz} /></div><TeamNews phone={phone} Top={NewsLine} /></>}>
      {starting ? <FirstSale /> : <>
        <Numbers book={book} today={today} team={team} />
        <div className="nw-grid is-over" data-pieces=""><Needs today={today} book={book} w={w} leader={team.show} start={start} /><Sold book={book} /></div>
        <div className="nw-grid is-half" data-pieces=""><Later today={today} /><Team leader={team.show} /></div>
      </>}
      {w.ui}
    </Page>
  )
}
function Clock({ tz }) {
  const c = clockParts(useTick(1000), tz)
  return <time className="nw-clock" title={c.zone} aria-label={`${c.hm} ${c.ampm}`}><span aria-hidden="true">{c.hm}<small>{c.ampm}</small></span></time>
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
        ? <Stat one icon={Phone} title="Next call" fig={soon ? soonOf(soon.at).replace(/^Today, /, '') : 'Nobody booked'} small={soon ? soon.name : 'Booked calls show here'} go={soon ? 'See who it is' : 'Call your leads'} to={soon ? soon.to : CALL} onClick={soon ? undefined : askToCall} data-week="next" />
        : <Stat one icon={WalletCards} title="Next pay day" fig={next ? <Count k="pay" value={next.n} format={dollars} /> : 'Nothing yet'} small={next ? `Expected ${day(next.on)}, for ${names[0]}${names.length > 1 ? ` and ${names.length - 1} more` : ''}` : 'A deal with a first payment date shows here'} go="See your pay" to="/pay?view=pay" data-week="pay" />}
      <Stat icon={Trophy} title="Sold this week" fig={<Count k="sold" value={week.ap} format={ap} />} small={`${deals}${place || than}`} {...(deal.on ? { go: 'Submit a deal', onGo: () => deal.store.open(), act: 'deal' } : { go: alone ? 'See your clients' : 'Leaderboard', to: alone ? '/clients' : team.show ? '/team?tab=board&period=week' : `/team?period=${board?.period || 'week'}` })} data-week="sold" />
      {inside ? <Stat icon={PhoneIncoming} title="Live calls today" fig={<><Count k="live" value={CALLS.taken} /> of {CALLS.cap}</>} small={sw.on ? 'Live transfers are on' : 'Live transfers are off'} go="See who called" to={CALLS_LOG} data-week="calls" />
        : has('leads') && alone ? <Stat icon={UserPlus} title="New leads this week" fig={<Count k="new" value={dl.total} />} small={`${dl.booked} booked, ${dl.live} live`} go="See your leads" to="/leads" data-week="new" />
        : has('leads') ? <Stat icon={PhoneIncoming} title="Live calls today" fig={<><Count k="live" value={live.answered} /> of {live.total}</>} small={sw.on ? 'answered. Live transfers are on' : 'answered. Live transfers are off'} go="See who called" to="/leads?live=1" data-week="calls" />
        : <Stat icon={PhoneCall} title="Booked this week" fig={<Count k="booked" value={booked.length} />} small={booked.filter(l => at(l) === book.today).length ? `${booked.filter(l => at(l) === book.today).length} today` : 'None today'} go="See your calendar" to="/calendar" data-week="booked" />}
    </div>
  )
}
// The next thing on their calendar, today or after.
function useNextCall({ later, leads }) {
  if (later[0]) return { ...later[0], to: later[0].client ? `/clients/${later[0].id}` : `/leads/${later[0].id}` }
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }), l = leads.filter(x => (x.apptAt || '') > `${day}T24`).sort((a, b) => a.apptAt.localeCompare(b.apptAt))[0]
  return l ? { at: l.apptAt, name: `${l.first_name} ${l.last_name}`, to: `/leads/${l.id}` } : null
}

// One list, in the order they'd do it: what's asked of them, who to call now, how the last ones went, then clients, contracts and the team. At most five
// here; the whole list is a sheet. Only the first one's button is blue.
function Needs({ today, book, w, leader, start }) {
  const { call, result, rx } = today, [all, setAll] = useState(false), [begin, setBegin] = useState(false), page = useTeamPage(), inside = useInAgency(), carriers = useCarriers(), phone = usePhone(), way = useWay(), step = useMyStep(), save = useSaving(), { suggest, picked } = useProducts(), fresh = useFreshOpen(), asked = new URLSearchParams(useLocation().search).get('step') === '1'
  const fix = way.data?.fix, f = fix && fixWords(fix.me, fix.rules)
  const groups = [
    ['you', 'You', [
      ...(f ? [b => <Opens key="fix" icon={FilePenLine} tone={f.said ? 'gray' : 'red'} title={f.title} line={f.said ? 'They’re checking it' : 'See what to change, then say you fixed it'} go={f.said ? 'See it' : 'Fix it'} blue={b} data-kind="fix"><EternaFix w={way} phone={phone} /></Opens>] : []),
      ...(step.card || step.said ? [b => <Opens key="step" start={asked} icon={Footprints} tone="yellow" title={step.card?.text || step.card?.title || 'Your answer is in'} line={step.card?.kind === 'ask' ? 'A quick question, one tap' : 'Your next step'} go={step.card?.kind === 'ask' ? 'Answer' : 'See it'} blue={b} data-kind="step"><NextStep phone={phone} /></Opens>] : []),
      ...(start ? [b => <Thing key="start" icon={ListPlus} title="Get your first leads talking" line="Three steps. It starts with a list of people" go="See how" blue={b} onClick={() => setBegin(true)} data-kind="start" />] : []),
    ]],
    ['call', 'Call now', call.map(r => b => (r.kind === 'hot'
      ? <Row key={r.key} name={r.name} tone="hot" line={`“${r.line}”`} when={agoText(r.at)} onOpen={() => w.read(r.hot)} open={`Read ${r.name}’s text`} data-kind="hot"><CallBtn {...callOf(r, rx)} name={r.name} blue={b} /></Row>
      : <Row key={r.key} to={`/leads/${r.id}`} name={r.name} tone={r.kind} line={[r.kind === 'ringing' ? 'Is calling you right now. Answer on your phone' : r.kind === 'due' ? `${r.lead.followAt === r.at ? 'Follow-up call' : 'Booked'} at ${timeLabel(r.at)}` : r.line, !['asked', 'ringing'].includes(r.kind) && r.place].filter(Boolean).join(', ')} data-kind={r.kind}>{r.kind === 'ringing' ? <Btn blue={b} to={`/leads/${r.id}`}>See who it is</Btn> : <CallBtn {...callOf(r, rx)} name={r.name} blue={b} />}</Row>))],
    ['result', 'How did it go?', result.map(r => b => <Asking key={r.key} r={r} w={w} blue={b} line={`${r.line}. How did it go?`} />)],
    ['clients', 'Clients', [
      ...(save ? [b => <Thing key="save" to="/clients?saving=1" icon={LifeBuoy} tone="red" {...save} blue={b} data-saving="line" />] : []),
      ...book.needs.map(r => b => <Row key={r.id} to={r.to} name={r.name} tone={r.color} line={r.why} data-kind="client"><ClientDo r={r} blue={b} /></Row>),
      ...(book.checks.length ? [b => <Thing key="checks" to="/clients?show=needs" icon={CircleHelp} tone="yellow" title={`Did ${book.checks.length === 1 ? 'this payment' : 'these payments'} go through?`} line={`${book.checks.slice(0, 2).map(c => c.who).join(', ')}${book.checks.length > 2 ? ` and ${book.checks.length - 2} more` : ''}`} go="Tell us" blue={b} />] : []),
    ]],
    ['carriers', 'Contracts', inside ? carriers.you.map(c => b => <Thing key={c.name} to={CARRIERS} icon={FileSignature} tone="yellow" title={c.name} line={c.line} go="Open it" blue={b} />) : []],
  ], last = ['more', 'More', fresh && suggest === 'leads' && picked.length > 0 ? [() => <Opens key="add" icon={UserPlus} title="Want new people too?" line="We can find them for you" go="See how" data-kind="add"><AddLeadsCard /></Opens>] : []]
  return <>
    {leader && page.data ? <LeaderNeeds page={page} groups={groups} last={last} all={all} setAll={setAll} /> : <NeedsCard groups={[...groups, last]} all={all} setAll={setAll} />}
    <Drawer open={begin} onClose={() => setBegin(false)} title="Your first leads"><div className="nw-bare"><StartCard phone={phone} /></div></Drawer>
  </>
}
// What's slipping, or a client their leader offers them: one row, and Clients has each of them.
function useSaving() {
  const { data: d } = useMySaving()
  if (!d) return null
  const { now } = splitMine(d), n = now.length
  return n ? { title: `${policies(n)} ${n === 1 ? 'needs' : 'need'} saving`, line: `${dollars(apOf(now)).replace('.00', '')} AP`, go: n === 1 ? 'Save it' : 'Save them' } : d.offers?.length ? { title: 'Your leader is offering you a client', line: 'Take it or pass', go: 'See who' } : null
}
function LeaderNeeds({ page, groups, last, ...rest }) {
  const t = useTeamNow(page, 'week'), n = t.house ? t.rec.badge || 0 : 0
  return <NeedsCard {...rest} groups={[...groups, ['team', 'Your team', [
    ...(n ? [b => <Thing key="rec" to="/team?tab=recruit" icon={UserPlus} tone="yellow" title={`${n} new ${n === 1 ? 'person' : 'people'} applied`} line="Say yes or no" go="See who" blue={b} data-recruits="" />] : []),
    ...t.off.map(p => b => <Row key={p.id} to={`/team?person=${encodeURIComponent(p.id)}`} name={p.name} tone="off" line={`On your team. ${p.reason}`} data-off={p.id}><Btn to={`/team?person=${encodeURIComponent(p.id)}`} blue={b}>Help them</Btn></Row>),
  ]], last]} />
}
function NeedsCard({ groups, all, setAll }) {
  const full = groups.filter(g => g[2].length), rows = full.flatMap(g => g[2]), n = rows.length
  // Two kinds at least on the page: never five calls in a row with a client's missed payment out of sight.
  const top = n <= MOST || full.length < 2 ? rows.slice(0, MOST) : [...full[0][2].slice(0, MOST - Math.min(full.length - 1, 2)), ...full.slice(1).map(g => g[2][0]), ...full[0][2].slice(MOST - Math.min(full.length - 1, 2)), ...full.slice(1).flatMap(g => g[2].slice(1))].slice(0, MOST)
  const shown = rows.filter(r => top.includes(r))
  return (
    <Card title="Do these first" aside={n > shown.length ? <button type="button" className="nw-more" aria-haspopup="dialog" onClick={() => setAll(true)} data-needs-all>See all {n}</button> : n > 0 && <span className="nw-mini">{n} {n === 1 ? 'thing' : 'things'}</span>} className="nw-needs" data-group="needs">
      {!n ? <div className="nw-clear"><AllClear title="Nobody’s waiting on you" line="People to call and calls to mark show here." /><Btn icon={PhoneCall} to={CALL} onClick={askToCall}>Call your leads</Btn></div> : <ul className="nw-rows">{shown.map((r, i) => r(i === 0))}</ul>}
      <Drawer open={all} onClose={() => setAll(false)} title="Do these first" sub={`${n} ${n === 1 ? 'thing' : 'things'}, in the order to do them`}><div className="nw-stack nw-needs">{full.map(([k, t, list]) => <Group key={k} title={t} n={list.length} data-group={k}>{list.map(r => r(false))}</Group>)}</div></Drawer>
    </Card>
  )
}

// What they sold, by month: the last seven, this one in blue with its number on it.
function Sold({ book }) {
  const months = useMemo(() => {
    const [y, m] = book.today.split('-').map(Number)
    return Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.UTC(y, m - 7 + i, 1)), key = d.toISOString().slice(0, 7), l = book.rows.filter(r => !r.mine && r.sold?.startsWith(key)); return { key, name: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }), n: l.length, v: l.reduce((t, r) => t + (Number(r.ap) || 0), 0) } })
  }, [book.rows, book.today]), sum = months.reduce((t, x) => t + x.v, 0)
  return (
    <Card title="What you sold" sub="In the last 7 months" className="nw-sold">
      <span className="nw-fig"><Count k="year" value={sum} format={ap} /></span>
      <Bars rows={months} tip={x => ap(x.v)} say={x => `${ap(x.v)}, ${x.n} ${x.n === 1 ? 'deal' : 'deals'}`} label="What you sold by month" />
    </Card>
  )
}

// What's still coming today, in order.
function Later({ today: { later } }) {
  const few = later.slice(0, 4)
  return (
    <Card title="Later today" aside={<Link to="/calendar" className="nw-more">{later.length > few.length ? `See all ${later.length}` : 'Calendar'}</Link>} data-group="later">
      {few.length ? <ul className="nw-rows">{few.map(r => <Row key={r.key} to={r.old ? oldCallTo(r.old) : r.client ? `/clients/${r.id}` : `/leads/${r.id}`} name={r.name} tone={r.client ? 'blue' : r.lead?.followAt === r.at ? 'follow' : 'booked'} line={[r.line, r.place].filter(Boolean).join(', ')} when={timeLabel(r.at)} />)}</ul> : <p className="nw-quiet nw-nothing">Nothing else today</p>}
    </Card>
  )
}
// Who's ahead this week, with the contest as one line. A Team Leader's has everybody on the team.
function Team({ leader }) {
  const page = useTeamPage(), place = useTeamPlace(), mine = useMySales()
  const rows = useMemo(() => (place.board ? boardOf(withMine(place.board.rows, mine), place.board.period) : []), [place.board, mine])
  if (leader) return page.data ? <LeaderTeam page={page} /> : null
  return place.board ? <TeamCard rows={rows} period={place.board.period || 'week'} to={`/team?period=${place.board.period || 'week'}`} /> : null
}
const LeaderTeam = ({ page }) => <TeamCard rows={boardOf(useTeamNow(page, 'week').everyone, 'week')} period="week" to="/team?tab=board&period=week" />
function TeamCard({ rows, period, to }) {
  const inside = useInAgency(), news = useNews(false), ours = news.on ? news.rows.find(a => isContest(a) && !isOver(a, news.now)) : null
  const contest = ours ? [`${ours.title}${ours.prize ? `: ${ours.prize}` : ''}`, `/?announcement=${ours.id}`] : inside ? [`${CONTEST.title}: you’re ${CONTEST.place} of ${CONTEST.of}. ${CONTEST.prize}`, to] : null
  return (
    <Card title={`Your team ${periodWord(period).toLowerCase()}`} sub={placeWords(rows, period) || null} aside={<Link to={to} className="nw-more">Everybody</Link>} data-team-card>
      <BoardRows rows={rows} few />
      {contest && <Link to={contest[1]} className="nw-contest" data-contests><Trophy size={17} aria-hidden="true" /><span>{contest[0]}</span><ArrowRight size={16} aria-hidden="true" /></Link>}
    </Card>
  )
}
